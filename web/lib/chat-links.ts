// 对话里的「已创建」跳转链接。
//
// 为什么要专门解析：管家建完东西只会在文字里说「已创建，去 /projects/xxx 看」，
// 用户在对话里得自己复制路径再粘到地址栏。这里把两种写法都认出来，渲染成
// 一张可点的卡片：
//   1) 技能约定的显式标记 [[workloop:open /projects/<id>|打开项目]]
//   2) 回复正文里裸写的实体路径（/goals/<id>、/projects/<id>…）
// 显式标记优先；同一路径只出一张卡。标记本身不展示给用户（stripChatLinks）。

export type EntityLink = {
  href: string;
  label: string;
};

const MARKER = /\[\[workloop:open\s+(\S+?)(?:\|([^\]]+))?\]\]/g;

// 只认平台自己的实体路由；带 query 的后面再截断，避免把 ?tab= 也吃进来。
const HREF = /(?:^|[\s(（「"'`])(\/(?:goals|projects|squads|workflows|agents|schedules|skills|hooks)\/[0-9a-zA-Z_-]+)/g;

const KIND_LABEL: { prefix: string; label: string }[] = [
  { prefix: "/goals/", label: "任务" },
  { prefix: "/projects/", label: "项目" },
  { prefix: "/squads/", label: "小队" },
  { prefix: "/workflows/", label: "工作流" },
  { prefix: "/agents", label: "智能体" },
  { prefix: "/schedules", label: "定时任务" },
  { prefix: "/skills", label: "技能" },
  { prefix: "/hooks", label: "Hooks" },
];

function labelFor(href: string): string {
  const hit = KIND_LABEL.find((k) => href.startsWith(k.prefix));
  return hit ? hit.label : "详情";
}

/** 从一段回复里抽出可跳转的实体入口（去重，保持出现顺序）。 */
export function extractChatLinks(text: string): EntityLink[] {
  const out: EntityLink[] = [];
  const seen = new Set<string>();
  const push = (href: string, label?: string) => {
    if (!href.startsWith("/") || seen.has(href)) return;
    seen.add(href);
    out.push({ href, label: (label || "").trim() || `打开${labelFor(href)}` });
  };
  for (const m of text.matchAll(MARKER)) push(m[1], m[2]);
  for (const m of text.matchAll(HREF)) push(m[1]);
  return out;
}

/** 展示用文本：把跳转标记去掉，免得用户在正文里看到 [[workloop:open …]]。 */
export function stripChatLinks(text: string): string {
  return text.replace(MARKER, "").replace(/[ \t]+\n/g, "\n").trim();
}