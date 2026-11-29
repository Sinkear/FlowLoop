package daemon

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"

	"github.com/Sinkear/flowloop/internal/link"
	"github.com/Sinkear/flowloop/internal/logging"
	"github.com/Sinkear/flowloop/internal/service"
)

// modelResolution is the outcome of resolving agent.model against the
// runtime's probe-reported model catalog.
type modelResolution struct {
	// ID is the value dispatched to the executor.
	ID string
	// Ambiguous lists the distinct provider-qualified siblings when a bare
	// id matched more than one provider. Non-empty means ID was left bare
	// and the agent CLI's default resolution applies.
	Ambiguous []string
	// Unmatched marks a bare id that matched nothing in a NON-EMPTY
	// catalog. The probe may be stale; the CLI may still resolve the bare
	// name natively, so this is only a diagnostic.
	Unmatched bool
}

// resolveModel maps the agent's configured model id (agent.model, often a
// BARE name like "glm-5.3-flash") onto the QUALIFIED id its CLI actually
// advertises at ACP session time ("OpenGW/glm-5.3-flash",
// "custom:opengw:glm-5.3", ...). The executor passes the value verbatim to
// session/set_config_option / session/set_model, and agent CLIs that key
// their model tables by provider-qualified ids reject bare names ("model
// not found") — the run then silently continues on the agent DEFAULT,
// which is only correct when the default happens to equal the configured
// model.
//
// Resolution against the runtime's probe-reported model list:
//   - "" → "" (no selection; the agent default applies)
//   - already qualified (contains "/" or ":") → passed through untouched;
//     the agent owner asked for a specific provider entry
//   - exact advertised id → passed through (nothing to do)
//   - bare name with a UNIQUE qualified sibling (id ends "/<name>" or
//     ":<name>") → that qualified id. This is the fix for opencode-style
//     catalogs where every model id carries the provider prefix.
//   - bare name with MULTIPLE qualified siblings → left bare + reported as
//     ambiguous. The candidates point at DIFFERENT providers (distinct
//     gateways/keys); guessing one would silently reroute the run to
//     another endpoint. The CLI's own default resolution keeps today's
//     behavior, and the caller surfaces the fallback to the user.
//   - bare name with no sibling → left bare, reported as unmatched (the
//     probe may be stale; the CLI may still resolve the name natively).
//
// The exact-id scan runs before the sibling scan: an advertised bare id is
// authoritative even when provider-qualified variants also exist.
func resolveModel(agentModel string, models []link.ModelInfo) modelResolution {
	agentModel = strings.TrimSpace(agentModel)
	if agentModel == "" {
		return modelResolution{ID: ""}
	}
	if strings.ContainsAny(agentModel, "/:") {
		return modelResolution{ID: agentModel}
	}

	usable := 0
	for _, m := range models {
		id := strings.TrimSpace(m.ID)
		if id == "" {
			continue
		}
		usable++
		if id == agentModel {
			return modelResolution{ID: agentModel}
		}
	}
	if usable == 0 {
		return modelResolution{ID: agentModel}
	}

	var matches []string
	seen := make(map[string]struct{})
	for _, m := range models {
		id := strings.TrimSpace(m.ID)
		if id == "" {
			continue
		}
		if strings.HasSuffix(id, "/"+agentModel) || strings.HasSuffix(id, ":"+agentModel) {
			if _, ok := seen[id]; ok {
				continue
			}
			seen[id] = struct{}{}
			matches = append(matches, id)
		}
	}

	switch len(matches) {
	case 0:
		return modelResolution{ID: agentModel, Unmatched: true}
	case 1:
		return modelResolution{ID: matches[0]}
	default:
		return modelResolution{ID: agentModel, Ambiguous: matches}
	}
}

// reportModelResolution logs a resolution failure and, for the ambiguous
// case, posts a user-visible system comment on the goal feed. The ambiguous
// fallback is otherwise invisible outside the daemon log (the executor only
// logs it), which is exactly how the issue #41 misconfiguration stayed
// hidden while the agent default happened to match.
func (d *Daemon) reportModelResolution(ctx context.Context, goalID, runID, agentID, configured string, res modelResolution) {
	configured = strings.TrimSpace(configured)
	if len(res.Ambiguous) > 0 {
		logging.Warnf("dispatch: agent model %q is ambiguous among the runtime's reported models (%s) — keeping the bare id; the agent CLI's default resolution applies",
			configured, strings.Join(res.Ambiguous, ", "))
		d.postModelAmbiguityComment(ctx, goalID, runID, agentID, configured, res.Ambiguous)
		return
	}
	if res.Unmatched {
		logging.Warnf("dispatch: agent model %q has no match in the runtime's reported models — keeping the bare id; the agent CLI's default resolution applies", configured)
	}
}

// postModelAmbiguityComment tells the human why the selected model is not
// being honored. One comment per (goal, agent, configured model) per daemon
// lifetime: the fallback is a configuration problem, not a per-run event, so
// repeats within a goal are spam — but every affected goal sees it once.
func (d *Daemon) postModelAmbiguityComment(ctx context.Context, goalID, runID, agentID, configured string, candidates []string) {
	if goalID == "" || d.commentSvc == nil {
		return
	}
	key := goalID + "\x00" + agentID + "\x00" + configured
	if _, loaded := d.modelWarned.LoadOrStore(key, struct{}{}); loaded {
		return
	}
	content := fmt.Sprintf("模型 %q 在运行时探测清单里匹配到多个 provider 变体（%s），平台无法自动选择；本次及后续运行会回落到 agent 默认模型。请在 Agent 设置中选择带 provider 前缀的模型 ID。",
		configured, strings.Join(candidates, "、"))
	if _, err := d.commentSvc.CreateNoDispatch(ctx, service.Comment{
		GoalID:     goalID,
		AuthorType: "system",
		Content:    content,
		RunID:      runID,
	}); err != nil {
		d.modelWarned.Delete(key)
		logging.Warnf("dispatch: post model-ambiguity comment for run %s: %v", runID, err)
	}
}

// warnedMalformedModels dedupes malformed-catalog warnings: the payload is
// a runtime row, so persistent corruption would otherwise warn on every
// dispatch.
var warnedMalformedModels sync.Map

// parseRuntimeModels decodes a runtime row's persisted models JSON (probe
// time). Nil on empty/malformed input — resolveModel treats nil as "no
// catalog" and leaves the configured id untouched. Malformed JSON is logged
// once per distinct payload so corruption is distinguishable from "never
// probed" without spamming the log.
func parseRuntimeModels(rtModelsJSON string) []link.ModelInfo {
	s := strings.TrimSpace(rtModelsJSON)
	if s == "" {
		return nil
	}
	var models []link.ModelInfo
	if err := json.Unmarshal([]byte(s), &models); err != nil {
		if _, seen := warnedMalformedModels.LoadOrStore(s, struct{}{}); !seen {
			logging.Warnf("dispatch: runtime models JSON is malformed (%v) — treating it as an empty catalog", err)
		}
		return nil
	}
	return models
}
