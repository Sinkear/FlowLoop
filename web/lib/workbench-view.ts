"use client";

// AI 工作台的两种视图（2026-12 合并「新建」页与「对话」页）。
//
//   create = 欢迎页 + 输入框 + 创建步骤 + 起步卡片；发给管家创建对象。
//   chat   = 多智能体讨论（原 /chat 的 ChatWorkbench，全局保活层承载）。
//
// 为什么是模块级 store：ChatWorkbench 挂在 layout 的保活层里，页面组件决定
// 不了它的显隐；路由（/goals/new?view=chat）只负责把 store 拨到 chat，保活层
// 订阅同一个 store 即可显示/隐藏，而不会卸载它（卸载会杀掉 ACP 会话）。
// 服务端快照固定 create，避免 SSR 与 URL 参数不一致导致 hydration 抖动。

import { useSyncExternalStore } from "react";

export type WorkbenchView = "create" | "chat";

let view: WorkbenchView = "create";
const listeners = new Set<() => void>();

export function getWorkbenchView(): WorkbenchView {
  return view;
}

export function getWorkbenchServerView(): WorkbenchView {
  return "create";
}

export function setWorkbenchView(next: WorkbenchView): void {
  if (next === view) return;
  view = next;
  for (const l of listeners) l();
}

export function subscribeWorkbenchView(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useWorkbenchView(): WorkbenchView {
  return useSyncExternalStore(subscribeWorkbenchView, getWorkbenchView, getWorkbenchServerView);
}

// URL ⇄ store 的换算：?view=chat 才是对话，其余（含 ?kind=… 深链）都是 create。
export function viewFromQuery(raw: string | null): WorkbenchView {
  return raw === "chat" ? "chat" : "create";
}