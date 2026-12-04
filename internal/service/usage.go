package service

import (
	"context"
	"fmt"
	"time"
)

// TaskUsage is one task (goal) rolled up from its runs' ACP usage snapshots.
// It answers the two questions the Loop 工作台 cost page asks: "how much did
// this task cost me" (CostUSD) and "did the context fill up" (ContextUsed /
// ContextSize).
//
// Semantics:
//   - CostUSD is the sum over the goal's DISTINCT sessions of the latest
//     cumulative cost reported on that session. usage_update cost is a
//     session running total, not a delta, so summing raw run rows would
//     multiply-count; MAX per (goal, session) then SUM is the honest rollup.
//   - ContextUsed/ContextSize come from the session with the highest fill
//     ratio — "how close did this task get to the window", not the sum.
//   - HasUsage=false means no runtime ever reported usage (0 cost is NOT
//     the same as "free"); the page must label it 未采集 rather than $0.
type TaskUsage struct {
	GoalID        string  `json:"goal_id"`
	GoalTitle     string  `json:"goal_title"`
	Status        string  `json:"status"`
	ExecutionMode string  `json:"execution_mode"`
	DomainID      string  `json:"domain_id"`
	RunCount      int     `json:"run_count"`
	Sessions      int     `json:"sessions"`
	CostUSD       float64 `json:"cost_usd"`
	CostCurrency  string  `json:"cost_currency"`
	ContextUsed   int     `json:"context_used"`
	ContextSize   int     `json:"context_size"`
	ContextPct    float64 `json:"context_pct"` // 0..1, highest fill ratio seen
	DurationMS    int64   `json:"duration_ms"`
	HasUsage      bool    `json:"has_usage"`
	CreatedAt     string  `json:"created_at"`
}

// TaskUsage aggregates run usage by goal over the last days. Tasks with no
// usage are returned too (HasUsage=false): "no data" is information, and the
// duration column still works for them.
func (s *RunService) TaskUsage(ctx context.Context, days int) ([]TaskUsage, error) {
	if days <= 0 {
		days = 30
	}
	if days > 365 {
		days = 365
	}
	since := time.Now().UTC().AddDate(0, 0, -days).Format(time.RFC3339)
	const q = `
WITH sess AS (
  SELECT goal_id, session_id,
         MAX(cost_usd) AS cost,
         MAX(cost_currency) AS cur,
         MAX(context_used) AS ctx_used,
         MAX(context_size) AS ctx_size,
         MAX(CASE WHEN context_size > 0 THEN CAST(context_used AS REAL) / context_size ELSE 0 END) AS ctx_ratio
    FROM run
   WHERE session_id != '' AND (cost_usd > 0 OR context_size > 0)
   GROUP BY goal_id, session_id
), ranked AS (
  SELECT *,
         ROW_NUMBER() OVER (PARTITION BY goal_id ORDER BY ctx_ratio DESC, ctx_used DESC) AS rn
    FROM sess
), agg AS (
  SELECT goal_id,
         SUM(cost) AS cost,
         MAX(cur) AS cur,
         MAX(ctx_ratio) AS ctx_ratio,
         MAX(CASE WHEN rn = 1 THEN ctx_used ELSE 0 END) AS ctx_used,
         MAX(CASE WHEN rn = 1 THEN ctx_size ELSE 0 END) AS ctx_size,
         COUNT(*) AS sessions
    FROM ranked GROUP BY goal_id
)
SELECT g.id, g.title, g.status, g.execution_mode, g.domain_id, g.created_at,
       COALESCE(a.cost, 0), COALESCE(a.cur, ''), COALESCE(a.ctx_used, 0),
       COALESCE(a.ctx_size, 0), COALESCE(a.ctx_ratio, 0), COALESCE(a.sessions, 0),
       (SELECT COUNT(*) FROM run r WHERE r.goal_id = g.id),
       (SELECT CAST(ROUND(COALESCE(SUM((julianday(NULLIF(r.finished_at, '')) - julianday(NULLIF(r.started_at, ''))) * 86400000), 0)) AS INTEGER)
          FROM run r WHERE r.goal_id = g.id)
  FROM goal g LEFT JOIN agg a ON a.goal_id = g.id
 WHERE julianday(g.created_at) >= julianday(?)
   AND g.status NOT IN ('backlog', 'cancelled')
 ORDER BY COALESCE(a.cost, 0) DESC, g.created_at DESC
 LIMIT 200`
	rows, err := s.st.DB().QueryContext(ctx, q, since)
	if err != nil {
		return nil, fmt.Errorf("query task usage: %w", err)
	}
	defer rows.Close()
	out := []TaskUsage{}
	for rows.Next() {
		var t TaskUsage
		if err := rows.Scan(&t.GoalID, &t.GoalTitle, &t.Status, &t.ExecutionMode, &t.DomainID,
			&t.CreatedAt, &t.CostUSD, &t.CostCurrency, &t.ContextUsed, &t.ContextSize,
			&t.ContextPct, &t.Sessions, &t.RunCount, &t.DurationMS); err != nil {
			return nil, err
		}
		t.HasUsage = t.ContextSize > 0 || t.CostUSD > 0
		out = append(out, t)
	}
	return out, rows.Err()
}
