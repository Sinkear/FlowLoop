package service

// Mention intents (issue #44): a mention that could not start its own turn.
//
// The mention dispatch dedupes a request for an agent that already has a
// queued/running run on the goal — enqueueing a second turn would run the same
// agent twice ("double run"), and the claim gate serializes it anyway. But
// dropping the ask silently loses the instruction: the in-flight run's prompt
// was frozen at claim, so it will never read the new comment. The intent parks
// the comment here; when the in-flight run finishes (RunService.Finish), ALL
// pending intents of that (goal, agent) are delivered as ONE follow-up run
// whose prompt carries the comments (assemblePrompt reads this table). One
// run per turn, no lost instruction, no parallel duplicate.

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/Sinkear/flowloop/internal/logging"
)

// QueueMentionIntent parks a mention behind an existing live run. It records
// the dedupe decision (activity_log.dedupe_consult, the audit the old code
// already wrote), then attempts an immediate delivery: the live run may have
// finished between the comment service's check and this insert, and a Finish
// that already happened will never call back for us.
func (s *RunService) QueueMentionIntent(ctx context.Context, goalID, agentID, commentID, existingRunID, authorType, authorID string) error {
	if goalID == "" || agentID == "" || commentID == "" {
		return NewFieldRequiredError("goal_id/agent_id/comment_id")
	}
	if authorType == "" {
		authorType = "system"
	}
	if _, err := s.st.DB().ExecContext(ctx,
		`INSERT INTO mention_intent (id,goal_id,agent_id,comment_id,status,created_at)
		 VALUES (?,?,?,?, 'pending', ?)
		 ON CONFLICT(comment_id, agent_id) DO NOTHING`,
		newID(), goalID, agentID, commentID, now()); err != nil {
		return fmt.Errorf("queue mention intent: %w", err)
	}
	detail, _ := json.Marshal(map[string]string{
		"agent_id":        agentID,
		"existing_run_id": existingRunID,
		"comment_id":      commentID,
	})
	if _, err := s.st.DB().ExecContext(ctx,
		`INSERT INTO activity_log (id,goal_id,actor_type,actor_id,action,detail,created_at)
		 VALUES (?,?,?,?,'dedupe_consult',?,?)`,
		newID(), goalID, authorType, authorID, string(detail), now()); err != nil {
		logging.Errorf("run: record dedupe_consult goal=%s agent=%s: %v", goalID, agentID, err)
	}
	logging.Debugf("run: mention intent queued goal=%s agent=%s comment=%s (live run %s)", goalID, agentID, commentID, existingRunID)
	return s.DeliverMentionIntents(ctx, goalID, agentID)
}

// mentionIntentRow is one parked comment as delivery sees it.
type mentionIntentRow struct {
	id, commentID, authorType, authorID, authorRunID string
}

// DeliverMentionIntents turns the pending mention intents of one (goal, agent)
// into a single follow-up consult run, atomically claiming the intents. It is
// called at run Finish (the normal trigger), right after QueueMentionIntent
// (the insert-vs-finish race), and by the startup sweep.
//
// It is intentionally a no-op when:
//   - a queued/running run still exists (another turn owns the next prompt);
//   - the goal is terminal (the ask can no longer be executed → dropped);
//   - there is nothing pending.
func (s *RunService) DeliverMentionIntents(ctx context.Context, goalID, agentID string) error {
	if goalID == "" || agentID == "" {
		return nil
	}
	status, err := s.goalStatus(ctx, goalID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil // goal vanished — the intents go with it
		}
		return fmt.Errorf("deliver mention intents: goal status: %w", err)
	}
	if status != "active" && status != "review" {
		return s.dropMentionIntents(ctx, goalID, agentID, status)
	}
	live, err := s.hasLiveRun(ctx, goalID, agentID)
	if err != nil {
		return err
	}
	if live {
		return nil // the in-flight run is still the owner of the next turn
	}

	tx, err := s.st.DB().BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// Re-check both gates INSIDE the tx: a finish may have completed between
	// the pool reads and here, and that finish is exactly the caller we are
	// racing. The transaction is the single claim point.
	var liveID string
	err = tx.QueryRowContext(ctx,
		`SELECT id FROM run WHERE goal_id=? AND agent_id=? AND status IN ('queued','running') LIMIT 1`,
		goalID, agentID).Scan(&liveID)
	if err == nil {
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return fmt.Errorf("deliver mention intents: live run: %w", err)
	}
	if err := tx.QueryRowContext(ctx, `SELECT status FROM goal WHERE id=?`, goalID).Scan(&status); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		return fmt.Errorf("deliver mention intents: goal status in tx: %w", err)
	}
	if status != "active" && status != "review" {
		if _, err := tx.ExecContext(ctx,
			`UPDATE mention_intent SET status='dropped', resolved_at=? WHERE goal_id=? AND agent_id=? AND status='pending'`,
			now(), goalID, agentID); err != nil {
			return fmt.Errorf("deliver mention intents: drop terminal: %w", err)
		}
		return tx.Commit()
	}

	rows, err := tx.QueryContext(ctx,
		`SELECT mi.id, mi.comment_id, c.author_type, c.author_id, c.run_id
		   FROM mention_intent mi JOIN comment c ON c.id = mi.comment_id
		  WHERE mi.goal_id=? AND mi.agent_id=? AND mi.status='pending'
		  ORDER BY mi.created_at, mi.id`, goalID, agentID)
	if err != nil {
		return fmt.Errorf("deliver mention intents: read pending: %w", err)
	}
	var intents []mentionIntentRow
	for rows.Next() {
		var it mentionIntentRow
		if err := rows.Scan(&it.id, &it.commentID, &it.authorType, &it.authorID, &it.authorRunID); err != nil {
			rows.Close()
			return fmt.Errorf("deliver mention intents: scan: %w", err)
		}
		intents = append(intents, it)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return fmt.Errorf("deliver mention intents: rows: %w", err)
	}
	rows.Close()
	if len(intents) == 0 {
		return nil
	}

	// ONE follow-up run carries the whole batch: the oldest comment is the
	// trigger (so its author decides the role and the wake line), the rest
	// ride the prompt as supplementary instructions.
	r, ev, err := s.enqueueTx(ctx, tx, goalID, agentID, 1, false, "", intents[0].commentID, "", "", "")
	if err != nil {
		return fmt.Errorf("deliver mention intents: enqueue: %w", err)
	}
	if ev != nil && ev.Topic == "run:coalesced" {
		// A same-role pending run appeared concurrently. Its prompt is built at
		// claim and cannot carry these comments, so leave the intents pending:
		// its finish delivers them. (No event was produced by enqueueTx to
		// publish here — run:coalesced is descriptive.)
		return nil
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE mention_intent SET status='delivered', run_id=?, resolved_at=?
		  WHERE goal_id=? AND agent_id=? AND status='pending'`,
		r.ID, now(), goalID, agentID); err != nil {
		return fmt.Errorf("deliver mention intents: claim: %w", err)
	}
	commentIDs := make([]string, 0, len(intents))
	for _, it := range intents {
		commentIDs = append(commentIDs, it.commentID)
		// Consult chain (决策 5-8): an agent author expected a guest answer and
		// should be resumed when the follow-up answers. The dedupe path used to
		// skip recordConsult entirely (no run id existed yet) — the follow-up
		// run is that answer now.
		if it.authorType != "agent" || it.authorID == "" {
			continue
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO consult_request (id,goal_id,requester_agent_id,requester_run_id,target_agent_id,trigger_comment_id,guest_run_id,response_comment_id,created_at)
			 SELECT ?,?,?,?,?,?,?,'',?
			  WHERE NOT EXISTS (SELECT 1 FROM consult_request WHERE guest_run_id=? AND trigger_comment_id=?)`,
			newID(), goalID, it.authorID, it.authorRunID, agentID, it.commentID, r.ID, now(),
			r.ID, it.commentID); err != nil {
			return fmt.Errorf("deliver mention intents: consult chain: %w", err)
		}
	}
	detail, _ := json.Marshal(map[string]any{
		"agent_id":    agentID,
		"run_id":      r.ID,
		"comment_ids": commentIDs,
	})
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO activity_log (id,goal_id,actor_type,actor_id,action,detail,created_at)
		 VALUES (?,?,'system','','mention_intent_delivered',?,?)`,
		newID(), goalID, string(detail), now()); err != nil {
		return fmt.Errorf("deliver mention intents: audit: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	if ev != nil {
		s.bus.Publish(ctx, *ev)
	}
	logging.Infof("run: mention intents delivered goal=%s agent=%s → follow-up run %s (%d comment(s))",
		goalID, agentID, r.ID, len(commentIDs))
	return nil
}

// dropMentionIntents marks the parked comments of a terminal goal as dropped.
func (s *RunService) dropMentionIntents(ctx context.Context, goalID, agentID, goalStatus string) error {
	res, err := s.st.DB().ExecContext(ctx,
		`UPDATE mention_intent SET status='dropped', resolved_at=? WHERE goal_id=? AND agent_id=? AND status='pending'`,
		now(), goalID, agentID)
	if err != nil {
		return fmt.Errorf("drop mention intents: %w", err)
	}
	if n, _ := res.RowsAffected(); n > 0 {
		logging.Infof("run: mention intents dropped goal=%s agent=%s (%d comment(s), goal is %s)",
			goalID, agentID, n, goalStatus)
	}
	return nil
}

// DeliverAllPendingMentionIntents settles every pending intent group at daemon
// startup: a crash between a run's terminal stamp and the delivery, or a goal
// that went terminal while an intent waited, would otherwise strand rows
// forever. Returns the number of groups visited.
func (s *RunService) DeliverAllPendingMentionIntents(ctx context.Context) (int, error) {
	rows, err := s.st.DB().QueryContext(ctx,
		`SELECT DISTINCT goal_id, agent_id FROM mention_intent WHERE status='pending'`)
	if err != nil {
		return 0, fmt.Errorf("sweep mention intents: %w", err)
	}
	type pair struct{ goalID, agentID string }
	var pairs []pair
	for rows.Next() {
		var p pair
		if err := rows.Scan(&p.goalID, &p.agentID); err != nil {
			rows.Close()
			return 0, err
		}
		pairs = append(pairs, p)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return 0, err
	}
	rows.Close()
	for _, p := range pairs {
		if err := s.DeliverMentionIntents(ctx, p.goalID, p.agentID); err != nil {
			logging.Errorf("run: sweep mention intents goal=%s agent=%s: %v", p.goalID, p.agentID, err)
		}
	}
	return len(pairs), nil
}

// SupplementalMentionContents returns the parked comments a delivered
// follow-up run carries BESIDES its trigger comment — the prompt builder
// injects them so one follow-up run answers every ask that piled up.
func (s *RunService) SupplementalMentionContents(ctx context.Context, runID, excludeCommentID string) ([]string, error) {
	if runID == "" {
		return nil, nil
	}
	rows, err := s.st.DB().QueryContext(ctx,
		`SELECT c.content FROM mention_intent mi JOIN comment c ON c.id = mi.comment_id
		  WHERE mi.run_id=? AND mi.status='delivered' AND mi.comment_id<>?
		  ORDER BY mi.created_at, mi.id`, runID, excludeCommentID)
	if err != nil {
		return nil, fmt.Errorf("read supplemental mentions: %w", err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var content string
		if err := rows.Scan(&content); err != nil {
			return nil, err
		}
		out = append(out, content)
	}
	return out, rows.Err()
}

// goalStatus reads a goal's status (shared by the intent gates).
func (s *RunService) goalStatus(ctx context.Context, goalID string) (string, error) {
	var status string
	err := s.st.DB().QueryRowContext(ctx, `SELECT status FROM goal WHERE id=?`, goalID).Scan(&status)
	return status, err
}

// hasLiveRun reports whether the (goal, agent) pair already has a queued or
// running run — the coarse check the mention dedupe itself uses.
func (s *RunService) hasLiveRun(ctx context.Context, goalID, agentID string) (bool, error) {
	var n int
	if err := s.st.DB().QueryRowContext(ctx,
		`SELECT COUNT(*) FROM run WHERE goal_id=? AND agent_id=? AND status IN ('queued','running')`,
		goalID, agentID).Scan(&n); err != nil {
		return false, fmt.Errorf("check live run: %w", err)
	}
	return n > 0, nil
}
