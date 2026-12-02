"use client";

// 「新建页输入框 → 对话页」的一跳：新建页把这句话连同意图塞进这里，然后
// 跳到 /chat；ChatWorkbench 取走它，新建一段对话并把消息发出去。这样对话
// 记录仍然落在正常的会话列表里（刷新/换设备都还在），而不是新建页里那段
// 一次性的创建线程。
//
// 放在 module 级而不是 query string：消息可能很长（还有换行），塞 URL 既不
// 安全也不好看；同一次跳转只消费一次，消费后立即清空，避免回退时重发。

export type ChatSeed = {
  id: number;
  /** 已经带上「【新建任务】」意图行的正文。 */
  say: string;
  /** 会话标题：取用户原话前一小段，列表里好认。 */
  title: string;
};

let current: ChatSeed | null = null;
let seq = 0;
const listeners = new Set<() => void>();

export function seedChat(say: string, title: string) {
  current = { id: ++seq, say, title };
  listeners.forEach((fn) => fn());
}

/** 取走待发送的内容（只有一次）。 */
export function takeChatSeed(): ChatSeed | null {
  const seed = current;
  current = null;
  return seed;
}

export function getChatSeed(): ChatSeed | null {
  return current;
}

export function subscribeChatSeed(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
