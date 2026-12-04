package daemon

import (
	"context"
	"slices"
	"strings"
	"testing"

	"github.com/Sinkear/workloop/internal/link"
)

func TestResolveModel(t *testing.T) {
	t.Parallel()
	mk := func(ids ...string) []link.ModelInfo {
		out := make([]link.ModelInfo, 0, len(ids))
		for _, id := range ids {
			out = append(out, link.ModelInfo{ID: id})
		}
		return out
	}
	emptyIDs := []link.ModelInfo{{ID: ""}, {ID: "   "}}
	tests := []struct {
		name      string
		model     string
		models    []link.ModelInfo
		want      string
		wantAmb   []string
		unmatched bool
	}{
		{"empty model is a no-op", "", mk("OpenGW/glm-5.3"), "", nil, false},
		{"qualified id passes through untouched", "OpenGW/glm-5.3", mk("OpenGW/glm-5.2"), "OpenGW/glm-5.3", nil, false},
		{"colon-qualified id passes through", "custom:opengw:glm-5.3", nil, "custom:opengw:glm-5.3", nil, false},
		{
			// Pass 1 must beat the sibling scan: an advertised bare id is
			// authoritative even when qualified variants exist.
			"exact advertised id is kept",
			"deepseek-v4-pro",
			mk("OpenGW/deepseek-v4-pro", "custom:opengw:deepseek-v4-pro", "deepseek-v4-pro"),
			"deepseek-v4-pro", nil, false,
		},
		{
			// Live case (opencode catalog): bare name, unique provider sibling.
			"unique slash sibling is qualified",
			"deepseek-v4.1-flash-1017",
			mk("OpenGW/deepseek-v4-flash-0731", "OpenGW/deepseek-v4.1-flash-1017", "OpenGW/glm-5.3"),
			"OpenGW/deepseek-v4.1-flash-1017", nil, false,
		},
		{
			"unique colon sibling is qualified",
			"glm-5.3",
			mk("custom:hwdevspace:glm-5.2", "custom:opengw:glm-5.3"),
			"custom:opengw:glm-5.3", nil, false,
		},
		{
			// Live case (hermes catalog): the same bare name sits under
			// several providers — picking one would reroute the run to
			// another gateway, so the bare id must survive.
			"ambiguous siblings keep the bare id",
			"deepseek-v4.1-flash-1017",
			mk("custom:deepseek-v4.1-flash-1017", "custom:hwdevspace:deepseek-v4.1-flash-1017", "custom:opengw:deepseek-v4.1-flash-1017"),
			"deepseek-v4.1-flash-1017",
			[]string{
				"custom:deepseek-v4.1-flash-1017",
				"custom:hwdevspace:deepseek-v4.1-flash-1017",
				"custom:opengw:deepseek-v4.1-flash-1017",
			},
			false,
		},
		{
			// Duplicate catalog rows are one provider, not two candidates.
			"duplicate siblings are deduped",
			"glm-5.3",
			mk("custom:opengw:glm-5.3", "custom:opengw:glm-5.3"),
			"custom:opengw:glm-5.3", nil, false,
		},
		{
			// Two sibling-like entries appear BEFORE the exact id in the
			// catalog: the old single-pass resolver warned "ambiguous" and
			// returned the bare id; the two-pass resolver scans for the
			// exact advertised id first.
			"exact id after two siblings is not ambiguous",
			"glm-5.3",
			mk("custom:a:glm-5.3", "custom:b:glm-5.3", "glm-5.3"),
			"glm-5.3", nil, false,
		},
		{
			"no sibling keeps the bare id (stale probe)",
			"glm-99.9-turbo",
			mk("OpenGW/glm-5.3"),
			"glm-99.9-turbo", nil, true,
		},
		{"nil catalog keeps the bare id", "glm-5.3-flash", nil, "glm-5.3-flash", nil, false},
		{"catalog with only empty ids counts as no catalog", "glm-5.3-flash", emptyIDs, "glm-5.3-flash", nil, false},
		{"whitespace is trimmed", "  glm-5.3  ", mk("OpenGW/glm-5.3"), "OpenGW/glm-5.3", nil, false},
		{
			// A qualified id must not ALSO be suffix-matched: "OpenGW/x"
			// contains "/", so it is passthrough before any sibling scan
			// can fire.
			"qualified is never re-resolved against siblings",
			"OpenGW/deepseek-v4.1-flash-1017",
			mk("hwdevspace/OpenGW/deepseek-v4.1-flash-1017"),
			"OpenGW/deepseek-v4.1-flash-1017", nil, false,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got := resolveModel(tt.model, tt.models)
			if got.ID != tt.want {
				t.Fatalf("resolveModel(%q, %v).ID = %q, want %q", tt.model, tt.models, got.ID, tt.want)
			}
			if !slices.Equal(got.Ambiguous, tt.wantAmb) {
				t.Fatalf("resolveModel(%q, %v).Ambiguous = %v, want %v", tt.model, tt.models, got.Ambiguous, tt.wantAmb)
			}
			if got.Unmatched != tt.unmatched {
				t.Fatalf("resolveModel(%q, %v).Unmatched = %v, want %v", tt.model, tt.models, got.Unmatched, tt.unmatched)
			}
		})
	}
}

func TestParseRuntimeModels(t *testing.T) {
	t.Parallel()
	if got := parseRuntimeModels("not json"); got != nil {
		t.Fatalf("malformed JSON must parse to nil, got %v", got)
	}
	if got := parseRuntimeModels(""); got != nil {
		t.Fatalf("empty JSON must parse to nil, got %v", got)
	}
	if got := parseRuntimeModels("   "); got != nil {
		t.Fatalf("whitespace-only JSON must parse to nil, got %v", got)
	}
	got := parseRuntimeModels(`[{"id":"OpenGW/glm-5.3","name":"GLM-5.3"}]`)
	if len(got) != 1 || got[0].ID != "OpenGW/glm-5.3" || got[0].Name != "GLM-5.3" {
		t.Fatalf("unexpected parse result: %+v", got)
	}
}

// TestReportModelResolutionPostsOneCommentOnAmbiguity: the ambiguous-model
// fallback must be visible to the human exactly once per (goal, agent, model) —
// not on every dispatch, and not at all when the catalog simply has no
// match (a stale probe is not a configuration error the user must fix).
func TestReportModelResolutionPostsOneCommentOnAmbiguity(t *testing.T) {
	d, st, goalID, agentID, runID := seedWatchdogCtx(t)
	ctx := context.Background()
	res := modelResolution{
		ID:        "glm-5.3",
		Ambiguous: []string{"custom:opengw:glm-5.3", "custom:hwdevspace:glm-5.3"},
	}

	d.reportModelResolution(ctx, goalID, runID, agentID, "glm-5.3", res)
	d.reportModelResolution(ctx, goalID, runID, agentID, "glm-5.3", res)

	comments := watchdogSystemComments(t, st, goalID, runID)
	if len(comments) != 1 {
		t.Fatalf("ambiguous resolution must post exactly one comment, got %d: %v", len(comments), comments)
	}
	if !strings.Contains(comments[0], "custom:opengw:glm-5.3") || !strings.Contains(comments[0], "custom:hwdevspace:glm-5.3") {
		t.Fatalf("comment must name the candidate providers, got %q", comments[0])
	}

	// A no-match warning is log-only: the CLI may still resolve the bare
	// name, so it must not add a user-facing comment.
	d.reportModelResolution(ctx, goalID, runID, agentID, "glm-99.9-turbo", modelResolution{
		ID:        "glm-99.9-turbo",
		Unmatched: true,
	})
	if comments := watchdogSystemComments(t, st, goalID, runID); len(comments) != 1 {
		t.Fatalf("unmatched resolution must not post a comment, got %d: %v", len(comments), comments)
	}
}
