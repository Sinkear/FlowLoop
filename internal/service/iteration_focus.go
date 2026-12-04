package service

import (
	"sort"
	"strings"
)

// Iteration-focus is the one knob a Loop round carries beyond the workflow:
// what the human wants this round to move. It is stored on the goal (not the
// workflow) because the same workflow can be trained for different outcomes.
const (
	IterationFocusBalanced = "balanced"
	IterationFocusToken    = "token"
	IterationFocusTool     = "tool"
	IterationFocusSpeed    = "speed"
	IterationFocusPassRate = "pass_rate"
	IterationFocusQuality  = "quality"
)

var iterationFocusLabels = map[string]string{
	IterationFocusBalanced: "均衡",
	IterationFocusToken:    "省 Token",
	IterationFocusTool:     "省工具",
	IterationFocusSpeed:    "提速度",
	IterationFocusPassRate: "提通过率",
	IterationFocusQuality:  "执行效果",
}

var iterationFocusGuidance = map[string]string{
	IterationFocusBalanced: "在通过率不降的前提下，平衡成本、速度、工具调用与执行效果。",
	IterationFocusToken:    "优先减少 Token 消耗：复用已有上下文、裁剪无关输出，同时不降低通过率。",
	IterationFocusTool:     "优先减少工具调用：合并重复读写、避免无效探测，同时不降低通过率。",
	IterationFocusSpeed:    "优先缩短关键路径：能并行的工作并行、减少等待，同时不降低通过率。",
	IterationFocusPassRate: "优先提高评测通过率：先满足 mandatory 功能点，再优化成本与速度。",
	IterationFocusQuality:  "优先提升执行效果：覆盖边界条件与用户可见结果，不靠减少工作量换指标。",
}

// iterationFocusFindings lists the RSI finding categories that most directly
// move a focus. It only changes analysis/proposal ordering: the score, the
// mandatory points, the judge and the admission gate stay untouched.
var iterationFocusFindings = map[string][]string{
	IterationFocusToken: {
		"retry_amplification",
		"brief_quality",
		"consult_repeat",
		"ping_pong",
	},
	IterationFocusTool: {
		"retry_amplification",
		"consult_repeat",
		"ping_pong",
		"merge_candidate",
	},
	IterationFocusSpeed: {
		"serial_chain",
		"lost_parallelism",
		"human_wait",
		"dispatch_wait",
		"merge_candidate",
		"split_candidate",
	},
	IterationFocusPassRate: {
		"brief_quality",
		"retry_amplification",
		"plan_deviation",
		"wrong_assignee",
		"consult_repeat",
	},
	IterationFocusQuality: {
		"brief_quality",
		"plan_deviation",
		"wrong_assignee",
		"consult_repeat",
		"split_candidate",
	},
}

// NormalizeIterationFocus validates the closed set. Empty is allowed at the
// API boundary and resolved to balanced for train goals.
func NormalizeIterationFocus(focus string) (string, error) {
	focus = strings.TrimSpace(focus)
	if focus == "" {
		return "", nil
	}
	if _, ok := iterationFocusLabels[focus]; !ok {
		return "", NewValidationError("iteration_focus must be balanced, token, tool, speed, pass_rate, or quality")
	}
	return focus, nil
}

// IterationFocusLabel is for UI/docs only; an unknown value falls back to the
// raw string so old rows never disappear from the page.
func IterationFocusLabel(focus string) string {
	if label, ok := iterationFocusLabels[focus]; ok {
		return label
	}
	return focus
}

// IterationFocusGuidance is appended to the agent-visible task instruction.
func IterationFocusGuidance(focus string) string {
	if guidance, ok := iterationFocusGuidance[focus]; ok {
		return guidance
	}
	return iterationFocusGuidance[IterationFocusBalanced]
}

func iterationFocusCategoryRank(focus, category string) int {
	if focus == "" || focus == IterationFocusBalanced {
		return 0
	}
	for i, candidate := range iterationFocusFindings[focus] {
		if candidate == category {
			return i
		}
	}
	return len(iterationFocusFindings[focus]) + 1
}

// sortFindingsByIterationFocus puts the categories that can move this round's
// focus ahead of the rest, while preserving score order within each band. The
// result is what /training/lifecycle shows as the round's top finding and what
// the deterministic translator walks first when drafting proposals.
func sortFindingsByIterationFocus(findings []RsiFinding, focus string) {
	if focus == "" || focus == IterationFocusBalanced {
		return
	}
	sort.SliceStable(findings, func(i, j int) bool {
		ri := iterationFocusCategoryRank(focus, findings[i].Category)
		rj := iterationFocusCategoryRank(focus, findings[j].Category)
		if ri != rj {
			return ri < rj
		}
		return findings[i].Score > findings[j].Score
	})
}

func iterationFocusSummary(focus string) string {
	if focus == "" || focus == IterationFocusBalanced {
		return ""
	}
	return "本轮侧重：" + IterationFocusLabel(focus) + "。"
}
