package handler

// Evaluation-set HTTP surface (Phase E · P1). Read/write of suites, cases,
// points, constraints, runs; the two execution endpoints (validate a case,
// run a training round) require a configured executor + judge and answer 409
// with the exact missing setting when they are absent — a half-configured
// deployment must say what is missing, not pretend the endpoint does not exist.

import (
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/Sinkear/workloop/internal/service"
)

func (h *Handlers) requireEval() (*service.EvalService, error) {
	if h.Eval == nil {
		return nil, fmt.Errorf("evaluation sets are not enabled on this daemon")
	}
	return h.Eval, nil
}

func (h *Handlers) requireEvalRuntime() (*service.EvalService, service.CaseExecutor, service.CaseJudge, error) {
	es, err := h.requireEval()
	if err != nil {
		return nil, nil, nil, err
	}
	if h.EvalExec == nil || h.EvalExec.Executor == nil {
		return nil, nil, nil, errEvalNotConfigured("an executor")
	}
	if h.EvalExec.Judge == nil {
		return nil, nil, nil, errEvalNotConfigured("a judge")
	}
	return es, h.EvalExec.Executor, h.EvalExec.Judge, nil
}

// requireEvalJudge is the narrower gate for re-judging: it replays stored
// artifacts, so a live executor is not part of the dependency.
func (h *Handlers) requireEvalJudge() (*service.EvalService, service.CaseJudge, error) {
	es, err := h.requireEval()
	if err != nil {
		return nil, nil, err
	}
	if h.EvalExec == nil || h.EvalExec.Judge == nil {
		return nil, nil, errEvalNotConfigured("a judge")
	}
	return es, h.EvalExec.Judge, nil
}

type evalNotConfigured struct{ what string }

func (e evalNotConfigured) Error() string {
	return fmt.Sprintf("evaluation runs need %s configured (rsi.training_assignee_id / a judge provider); this daemon has none", e.what)
}

func errEvalNotConfigured(what string) error { return evalNotConfigured{what: what} }

func (h *Handlers) listEvalSuites(w http.ResponseWriter, r *http.Request) {
	es, err := h.requireEval()
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	suites, err := es.ListSuites(r.Context(), r.URL.Query().Get("domain_id"))
	writeJSON(w, suites, err)
}

func (h *Handlers) createEvalSuite(w http.ResponseWriter, r *http.Request) {
	es, err := h.requireEval()
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	var body service.EvalSuite
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid suite payload: %w", err))
		return
	}
	su, err := es.CreateSuite(r.Context(), body)
	writeJSON(w, su, err)
}

func (h *Handlers) getEvalSuite(w http.ResponseWriter, r *http.Request) {
	es, err := h.requireEval()
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	ctx := r.Context()
	su, err := es.GetSuite(ctx, r.PathValue("id"))
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	cases, err := es.ListCases(ctx, su.ID)
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	writeJSON(w, map[string]any{"suite": su, "cases": cases}, nil)
}

func (h *Handlers) addEvalCase(w http.ResponseWriter, r *http.Request) {
	es, err := h.requireEval()
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	var body service.EvalCase
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid case payload: %w", err))
		return
	}
	c, err := es.AddCase(r.Context(), r.PathValue("id"), body)
	writeJSON(w, c, err)
}

func (h *Handlers) validateEvalCase(w http.ResponseWriter, r *http.Request) {
	es, ex, judge, err := h.requireEvalRuntime()
	if err != nil {
		writeErr(w, http.StatusConflict, err)
		return
	}
	c, failures, err := es.ValidateCase(r.Context(), r.PathValue("id"), ex, judge)
	writeJSON(w, map[string]any{"case": c, "failures": failures}, err)
}

func (h *Handlers) freezeEvalSuite(w http.ResponseWriter, r *http.Request) {
	es, err := h.requireEval()
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	su, err := es.FreezeSuite(r.Context(), r.PathValue("id"))
	writeJSON(w, su, err)
}

func (h *Handlers) listEvalRuns(w http.ResponseWriter, r *http.Request) {
	es, err := h.requireEval()
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	limit := 200
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if n, perr := parseInt(raw); perr == nil {
			limit = n
		}
	}
	runs, err := es.ListRuns(r.Context(), r.PathValue("id"), limit)
	writeJSON(w, runs, err)
}

// runEvalRound starts one training round: baseline vs candidate, paired on the
// suite's frozen cases. The bytes are a patch list? No — a round needs versions,
// so the body carries baseline/candidate version ids.
func (h *Handlers) runEvalRound(w http.ResponseWriter, r *http.Request) {
	es, ex, judge, err := h.requireEvalRuntime()
	if err != nil {
		writeErr(w, http.StatusConflict, err)
		return
	}
	// Decode into a plain wire shape: RoundInput carries interfaces, and
	// decoding JSON straight into it would either fail or let a client inject
	// an executor. Executors always come from the daemon's configuration.
	var wire struct {
		BaselineVersionID  string              `json:"baseline_version_id"`
		CandidateVersionID string              `json:"candidate_version_id"`
		RoundNo            int                 `json:"round_no"`
		Config             service.RoundConfig `json:"config"`
	}
	if err := json.NewDecoder(r.Body).Decode(&wire); err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid round payload: %w", err))
		return
	}
	body := service.RoundInput{
		SuiteID: r.PathValue("id"), BaselineVersionID: wire.BaselineVersionID,
		CandidateVersionID: wire.CandidateVersionID, RoundNo: wire.RoundNo,
		Config: wire.Config, Executor: ex, Judge: judge,
	}
	round, admission, err := es.RunRound(r.Context(), body)
	writeJSON(w, map[string]any{"round": round, "admission": admission}, err)
}

func (h *Handlers) rejudgeEvalSuite(w http.ResponseWriter, r *http.Request) {
	es, judge, err := h.requireEvalJudge()
	if err != nil {
		writeErr(w, http.StatusConflict, err)
		return
	}
	var body struct {
		VersionID string `json:"version_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid rejudge payload: %w", err))
		return
	}
	drift, checked, err := es.RejudgeSuite(r.Context(), r.PathValue("id"), body.VersionID, judge)
	writeJSON(w, map[string]any{"drift": drift, "checked": checked}, err)
}

func (h *Handlers) listEvalConstraints(w http.ResponseWriter, r *http.Request) {
	es, err := h.requireEval()
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	cs, err := es.ListConstraints(r.Context(), r.URL.Query().Get("domain_id"))
	writeJSON(w, cs, err)
}

func (h *Handlers) addEvalConstraint(w http.ResponseWriter, r *http.Request) {
	es, err := h.requireEval()
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	var body service.Constraint
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid constraint payload: %w", err))
		return
	}
	c, err := es.AddConstraint(r.Context(), body)
	writeJSON(w, c, err)
}

// proposeEvalPatch asks the configured proposer for ONE patch and stages it as
// a draft version. The proposer's reply is data; the platform validates it
// (V1–V6, V7) and a human still publishes.
func (h *Handlers) proposeEvalPatch(w http.ResponseWriter, r *http.Request) {
	es, err := h.requireEval()
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	if h.EvalExec == nil || h.EvalExec.Proposer == nil {
		writeErr(w, http.StatusConflict, errEvalNotConfigured("a proposer"))
		return
	}
	var body struct {
		BaseVersionID string `json:"base_version_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid propose payload: %w", err))
		return
	}
	if body.BaseVersionID == "" {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("base_version_id is required"))
		return
	}
	staged, err := es.ProposeAndStage(r.Context(), r.PathValue("id"), body.BaseVersionID, h.EvalExec.Proposer)
	writeJSON(w, staged, err)
}

func (h *Handlers) trainingStatus(w http.ResponseWriter, r *http.Request) {
	out := map[string]any{}
	if h.Training == nil {
		out["executor"] = map[string]any{"configured": false, "reason": "training config is not loaded"}
	} else {
		out["executor"] = map[string]any{
			"configured":    h.Training.Configured(),
			"reason":        h.Training.MissingReason(),
			"budget_usd":    h.Training.CaseBudget,
			"assignee_type": h.Training.AssigneeType,
		}
	}
	if h.Judge == nil {
		out["judge"] = map[string]any{"configured": false, "reason": "judge config is not loaded"}
	} else {
		out["judge"] = map[string]any{
			"configured": h.Judge.Configured(), "reason": h.Judge.MissingReason(),
			"budget_usd": h.Judge.BudgetUSD, "timeout_seconds": h.Judge.Timeout.Seconds(),
		}
	}
	if h.Proposer == nil {
		out["proposer"] = map[string]any{"configured": false, "reason": "proposer config is not loaded"}
	} else {
		out["proposer"] = map[string]any{
			"configured": h.Proposer.Configured(), "reason": h.Proposer.MissingReason(),
			"budget_usd": h.Proposer.BudgetUSD, "timeout_seconds": h.Proposer.Timeout.Seconds(),
		}
	}
	writeJSON(w, out, nil)
}

// parseInt avoids importing strconv twice in this file's callers.
func parseInt(s string) (int, error) {
	var n int
	if _, err := fmt.Sscanf(s, "%d", &n); err != nil {
		return 0, err
	}
	return n, nil
}
