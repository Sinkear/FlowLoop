"use client";

// 创建对话（AI 工作台里"发出去之后"的那一屏）。
//
// LoopForge 的 collaboration 是「首页欢迎 → 同一列变成会话」：输入框永远在
// 底部、消息在上方滚动、状态在这条会话的标题行。这里沿用同一骨架，但会话的
// 数据源是 new-goal-chat 的模块级 store（切页/刷新都能接回），不是 ACP 多智能体。
//
// 为什么单独成组件：新建页（/goals/new）与各列表页的「AI 创建」弹窗共用这
// 一屏；文案里的「项目/小队/…」由 kind 决定，不复制第二份渲染逻辑。

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, Loader2, RotateCcw, Send, Sparkles } from "lucide-react";
import { Button, StopButton } from "@/components/ui";
import { KIND_META } from "@/components/create/create-kinds";
import {
  ask,
  clearPerm,
  getNewGoalServerVersion,
  getNewGoalState,
  getNewGoalVersion,
  reset,
  retry,
  stop,
  subscribeNewGoal,
} from "@/lib/new-goal-chat";
import type { CreateKind } from "@/lib/task-template";
import { cn } from "@/lib/utils";

export function useNewGoalStore() {
  useSyncExternalStore(subscribeNewGoal, getNewGoalVersion, getNewGoalServerVersion);
  return getNewGoalState();
}

export function CreateThread({
  kind,
  onReset,
  className,
  compact,
}: {
  kind: CreateKind;
  /** 回首页/重来：清 store + 清输入。 */
  onReset: () => void;
  className?: string;
  /** 弹窗里用：消息区高度交给外层，不顶满视口。 */
  compact?: boolean;
}) {
  const st = useNewGoalStore();
  const meta = KIND_META[kind];
  const busy = st.busy;
  const [followUp, setFollowUp] = useState("");
  const [slow, setSlow] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastActivityRef = useRef(st.lastActivityAt);
  lastActivityRef.current = st.lastActivityAt;

  useEffect(() => {
    scrollRef.current?.scrollTo(0, scrollRef.current.scrollHeight);
  }, [st.lines, busy]);

  // 「60 秒没有进展」只看最近一次活动时间，而不是 phase：一个回合里 phase
  // 会一直保持 running，只按 phase 计时会把持续输出的正常连接误报成半死。
  useEffect(() => {
    if (st.phase !== "running" && st.phase !== "connecting") {
      setSlow(false);
      return;
    }
    const tick = () => {
      const last = lastActivityRef.current || Date.now();
      setSlow(Date.now() - last > 60_000);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [st.phase]);

  const send = () => {
    if (!followUp.trim()) return;
    void ask(followUp, false);
    setFollowUp("");
  };

  const status =
    st.phase === "connecting"
      ? "正在连接管家…"
      : st.phase === "running"
        ? `管家正在建${meta.label}…（切走也不会中断）`
        : st.phase === "created"
          ? "已创建，正在打开…"
          : st.phase === "failed"
            ? "没建成"
            : "可以继续补充要求";

  return (
    <div className={cn("flex min-h-0 flex-col", compact ? "h-full" : "", className)}>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-accent/12 text-accent">
            {meta.icon}
          </span>
          <span className="truncate text-[13px] font-medium text-ink">新建{meta.label}</span>
        </span>
        <span className="min-w-0 truncate text-[11px] text-ink-3">{status}</span>
        <span className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setFollowUp("");
              setSlow(false);
              onReset();
            }}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
          >
            <RotateCcw className="h-3 w-3" /> 重来
          </button>
        </span>
      </div>

      <div
        ref={scrollRef}
        className={cn(
          "min-h-0 overflow-y-auto px-4 py-4",
          compact ? "max-h-[46vh] min-h-[180px]" : "flex-1",
        )}
      >
        <div className="space-y-3">
          {st.lines.map((l) => {
            if (l.role === "system") {
              return (
                <p key={l.id} className="text-[11px] leading-relaxed text-ink-3">
                  {l.text}
                </p>
              );
            }
            if (l.role === "tool") {
              return (
                <div
                  key={l.id}
                  className="rounded-lg border border-line bg-surface-0 px-2.5 py-1.5 font-mono text-[11px] text-ink-2"
                >
                  <span className="text-ink-3">$ </span>
                  {l.toolName}
                  {l.pending ? (
                    <Loader2 className="ml-1 inline h-3 w-3 animate-spin text-ink-3" />
                  ) : l.text ? (
                    <span className="mt-1 block whitespace-pre-wrap break-words text-ink-3">{l.text}</span>
                  ) : null}
                </div>
              );
            }
            return (
              <div key={l.id} className={cn("flex", l.role === "user" ? "justify-end" : "justify-start")}>
                <div
                  className={cn(
                    "max-w-[86%] whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-[13px] leading-relaxed",
                    l.role === "user"
                      ? "bg-accent text-accent-ink"
                      : "border border-line bg-surface-1 text-ink",
                  )}
                >
                  {l.text}
                </div>
              </div>
            );
          })}

          {busy && (
            <div className="flex items-center gap-2 text-[12px] text-ink-3">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {st.phase === "connecting" ? "连接管家…" : `管家正在建${meta.label}…`}
            </div>
          )}

          {st.phase === "created" && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-300">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>已创建「{st.createdGoal?.title || meta.label}」，正在打开…</span>
            </div>
          )}

          {slow && st.phase !== "failed" && st.phase !== "created" && (
            <div className="space-y-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-[12px] text-ink-2">
              <p>已经 60 秒没有收到新的进展了——如果智能体还在执行长命令，可以再等等；也可以直接断开重试。</p>
              {st.lastAsk && (
                <button
                  type="button"
                  onClick={retry}
                  className="font-medium underline decoration-dotted underline-offset-2 hover:text-ink"
                >
                  断开重试
                </button>
              )}
            </div>
          )}

          {st.error && (
            <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-300">
              {st.error.split("\n").map((line, i) => (
                <p key={i}>{line}</p>
              ))}
              {st.lastAsk && (
                <button
                  type="button"
                  onClick={retry}
                  className="font-medium underline decoration-dotted underline-offset-2 hover:text-amber-200"
                >
                  重试（重新连接并再提交一次）
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {st.phase !== "created" && (
        <div className="border-t border-line px-3 py-2.5">
          <div className="composer-card flex items-center gap-2 rounded-xl px-2 py-1.5 shadow-none">
            <input
              ref={inputRef}
              value={followUp}
              onChange={(e) => setFollowUp(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder={
                st.phase === "failed" ? "管家没连上，可以补充后再试…" : "补充一句：用哪个负责人、挂哪个项目…"
              }
              disabled={busy || st.phase === "failed"}
              className="min-w-0 flex-1 border-0 bg-transparent px-2 py-1.5 text-[13px] text-ink outline-none placeholder:text-ink-3"
            />
            {busy ? (
              <StopButton onClick={stop} title="中断当前这轮（连接保留，可以继续补充）" />
            ) : (
              <Button
                onClick={send}
                disabled={st.phase === "failed" || !followUp.trim()}
                className="h-8 gap-1.5 px-3"
              >
                <Send className="h-3.5 w-3.5" /> 发送
              </Button>
            )}
          </div>
        </div>
      )}

      {st.perm && <PermDialog />}
    </div>
  );
}

// 管家要执行命令时的确认框（与旧新建页同一套逻辑，抽出来两边共用）。
function PermDialog() {
  const st = useNewGoalStore();
  const perm = st.perm;
  if (!perm) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-ink/25 p-4 backdrop-blur-[2px]">
      <div className="w-[440px] rounded-2xl border border-line bg-surface-1 p-4 shadow-xl">
        <p className="flex items-center gap-1.5 text-sm font-medium text-ink">
          <Sparkles className="h-4 w-4 text-accent" /> 管家想执行一个命令
        </p>
        <p className="mt-1 text-xs text-ink-3">
          {perm.req.toolCall?.title || "tool"}（{perm.req.toolCall?.kind || "unknown"}）
        </p>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          {(perm.req.options ?? [])
            .filter((o) => o.kind?.startsWith("allow"))
            .map((o) => (
              <Button
                key={o.optionId}
                onClick={() => {
                  perm.respond({ optionId: o.optionId });
                  clearPerm();
                }}
              >
                {o.name || "允许"}
              </Button>
            ))}
          {(perm.req.options ?? [])
            .filter((o) => o.kind?.startsWith("reject"))
            .map((o) => (
              <Button
                key={o.optionId}
                variant="outline"
                onClick={() => {
                  perm.respond({ optionId: o.optionId });
                  clearPerm();
                }}
              >
                {o.name || "拒绝"}
              </Button>
            ))}
          <Button
            variant="outline"
            onClick={() => {
              perm.respond({ cancelled: true });
              clearPerm();
            }}
          >
            取消
          </Button>
        </div>
      </div>
    </div>
  );
}
