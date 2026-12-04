// One Loop round optimises one direction. Labels/hints are UI copy; the
// backend stores the stable enum values and appends its own agent guidance.
export const ITERATION_FOCUS_OPTIONS = [
  {
    value: "balanced",
    label: "均衡",
    hint: "通过率不降，成本、速度、工具与效果一起看",
  },
  {
    value: "token",
    label: "省 Token",
    hint: "优先复用上下文、裁剪无关输出",
  },
  {
    value: "tool",
    label: "省工具",
    hint: "合并重复读写，减少无效探测",
  },
  {
    value: "speed",
    label: "提速度",
    hint: "缩短关键路径，能并行的并行",
  },
  {
    value: "pass_rate",
    label: "提通过率",
    hint: "先满足 mandatory 功能点",
  },
  {
    value: "quality",
    label: "执行效果",
    hint: "边界条件与用户可见结果优先",
  },
] as const;

export type IterationFocus = (typeof ITERATION_FOCUS_OPTIONS)[number]["value"];

export function iterationFocusLabel(value?: string) {
  const normalized = value?.trim();
  return (
    ITERATION_FOCUS_OPTIONS.find((o) => o.value === normalized)?.label ??
    normalized ??
    "均衡"
  ) || "均衡";
}

export function iterationFocusHint(value?: string) {
  return (
    ITERATION_FOCUS_OPTIONS.find((o) => o.value === value?.trim())?.hint ??
    "通过率不降，成本、速度、工具与效果一起看"
  );
}
