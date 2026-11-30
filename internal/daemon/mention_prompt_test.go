package daemon

import (
	"context"
	"strings"
	"testing"

	"github.com/Sinkear/flowloop/internal/events"
	"github.com/Sinkear/flowloop/internal/service"
)

// TestPromptCarriesSupplementaryMentionIntents (issue #44): the follow-up run
// delivers one triggering comment, and the other parked asks must ride its
// prompt as supplementary instructions — otherwise the in-flight prompt was
// frozen at claim time and those asks would silently never be read again.
func TestPromptCarriesSupplementaryMentionIntents(t *testing.T) {
	d, st, goalID, agentID := seedCtx(t)
	ctx := context.Background()
	d.runSvc = service.NewRunService(st, events.NewBus())

	const trigger = "cmt-trigger"
	const extra = "cmt-extra"
	extraText := "also cover the re-entrancy case"
	for _, c := range []struct{ id, body string }{{trigger, "first ask"}, {extra, extraText}} {
		if _, err := st.DB().ExecContext(ctx,
			`INSERT INTO comment (id,goal_id,author_type,author_id,parent_id,content,created_at)
			 VALUES (?,?,'human','h1',NULL,?,?)`, c.id, goalID, c.body, "2026-08-17T10:00:00Z"); err != nil {
			t.Fatalf("insert comment %s: %v", c.id, err)
		}
	}
	// The follow-up run answered the oldest ask; the second was parked with it.
	if _, err := st.DB().ExecContext(ctx,
		`INSERT INTO mention_intent (id,goal_id,agent_id,comment_id,status,run_id,created_at,resolved_at)
		 VALUES ('mi1',?,?,?,'delivered','run-follow',?,?)`,
		goalID, agentID, extra, "2026-08-17T10:00:00Z", "2026-08-17T10:01:00Z"); err != nil {
		t.Fatalf("insert intent: %v", err)
	}

	q := &service.ClaimedRow{RunID: "run-follow", GoalID: goalID, AgentID: agentID, Attempt: 1}
	prompt := d.assemblePrompt(ctx, q, promptInputs{
		runRole:               "consult",
		goalTitle:             "g",
		triggerCommentID:      trigger,
		triggerAuthor:         "human",
		triggerAuthorName:     "你",
		triggerCommentContent: "first ask",
	})

	if !strings.Contains(prompt, "Supplementary instructions that arrived while you were working") {
		t.Fatalf("follow-up prompt must carry the supplementary section, got:\n%s", prompt)
	}
	if !strings.Contains(prompt, "> "+extraText) {
		t.Fatalf("supplementary ask must be quoted in the prompt, got:\n%s", prompt)
	}
	// The trigger comment is carried by the wake line, not duplicated in the
	// supplementary block.
	idx := strings.Index(prompt, "Supplementary instructions")
	if strings.Contains(prompt[idx:], "first ask") {
		t.Fatalf("trigger comment duplicated in supplementary block:\n%s", prompt)
	}
}