"use client";

import { Button, Dialog, StopButton } from "@/components/ui";
import { cn } from "@/lib/utils";
import {
  batchOutcomeDetail,
  batchOutcomeLabel,
  outcomeTone,
  type SkillBatchSyncProgress,
  type SkillBatchSyncResult,
} from "@/lib/skill-batch-sync";

export type SkillBatchSyncDialogStatus = "running" | "done" | "stopped";

export interface SkillBatchSyncDialogState {
  status: SkillBatchSyncDialogStatus;
  total: number;
  completed: number;
  current: SkillBatchSyncProgress["current"];
  results: SkillBatchSyncResult[];
  fatalError?: string;
}

export function BatchOutcomeBadge({
  result,
  className,
}: {
  result: SkillBatchSyncResult;
  className?: string;
}) {
  const detail = batchOutcomeDetail(result);
  return (
    <span
      className={cn(
        "inline-flex max-w-full shrink-0 items-center truncate rounded border px-1.5 py-0.5 text-[10px] font-medium",
        outcomeTone(result.status),
        className
      )}
      title={detail ? `${batchOutcomeLabel(result)}：${detail}` : undefined}
    >
      {batchOutcomeLabel(result)}
    </span>
  );
}

function ResultNotice({ state }: { state: SkillBatchSyncDialogState }) {
  if (state.status === "running") return null;

  const pulled = state.results.filter((result) => result.status === "pulled").length;
  const inSync = state.results.filter((result) => result.status === "in_sync").length;
  const skipped = state.results.filter((result) => result.status === "skipped").length;
  const failed = state.results.filter((result) => result.status === "failed").length;
  const attempted = pulled + inSync + failed;

  if (state.fatalError) {
    return (
      <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
        批量同步未能完成：{state.fatalError}
      </div>
    );
  }

  if (state.status === "stopped") {
    return (
      <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
        已停止：完成 {state.completed} / {state.total}。已完成的同步结果已保留，不会再处理后续技能。
      </div>
    );
  }

  if (attempted === 0) {
    return (
      <div className="rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-ink-2">
        没有可同步的技能：{skipped > 0 ? "全部是内置技能或未绑定远端仓库，已跳过。" : "当前技能库为空。"}
      </div>
    );
  }

  if (failed === 0 && pulled === 0) {
    return (
      <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
        检查完成：{inSync} 个已绑定仓库的技能都已是最新。
        {skipped > 0 ? ` 另有 ${skipped} 个技能已跳过。` : ""}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "rounded-md border px-3 py-2 text-xs",
        failed > 0
          ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
          : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
      )}
    >
      同步完成：已拉取 {pulled} 个，已是最新 {inSync} 个
      {skipped > 0 ? `，跳过 ${skipped} 个` : ""}
      {failed > 0 ? `，失败 ${failed} 个` : ""}。
    </div>
  );
}

export function SkillBatchSyncDialog({
  state,
  onStop,
  onClose,
}: {
  state: SkillBatchSyncDialogState;
  onStop: () => void;
  onClose: () => void;
}) {
  const running = state.status === "running";
  const percent = state.total
    ? Math.min(100, Math.round((state.completed / state.total) * 100))
    : 0;

  return (
    <Dialog
      title="一键同步 · 技能库"
      onClose={onClose}
      size="wide"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            {running ? "关闭并停止" : "关闭"}
          </Button>
          {running && <StopButton type="button" onClick={onStop} label="停止" />}
        </>
      }
    >
      <div className="space-y-4" aria-live="polite">
        {running && (
          <div className="space-y-2 rounded-md border border-line bg-surface-2/50 px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
              <span className="font-medium text-ink">
                同步中 · 已完成 {state.completed} / {state.total}
              </span>
              <span
                className="min-w-0 truncate text-ink-3"
                title={state.current?.skillName}
              >
                {state.current ? `当前：${state.current.skillName}` : "准备中…"}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="一键同步进度"
              aria-valuemin={0}
              aria-valuemax={state.total}
              aria-valuenow={state.completed}
              className="h-1.5 overflow-hidden rounded-full bg-surface-3"
            >
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-150"
                style={{ width: `${percent}%` }}
              />
            </div>
            <p className="text-[11px] leading-relaxed text-ink-3">
              逐个检查已绑定仓库的技能，只在远端有更新时拉取；单条失败会记录原因并继续。
              关闭对话框或点停止会中止后续处理。
            </p>
          </div>
        )}

        <ResultNotice state={state} />

        {state.results.length > 0 ? (
          <ul className="divide-y divide-line overflow-hidden rounded-md border border-line">
            {state.results.map((result) => {
              const detail = batchOutcomeDetail(result);
              return (
                <li
                  key={result.skillId}
                  className="flex items-start gap-3 bg-surface-1 px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-ink" title={result.skillName}>
                      {result.skillName}
                    </p>
                    {detail && (
                      <p
                        className="mt-0.5 line-clamp-2 break-words text-[11px] leading-relaxed text-ink-3"
                        title={detail}
                      >
                        {detail}
                      </p>
                    )}
                  </div>
                  <BatchOutcomeBadge result={result} />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-md border border-line px-3 py-6 text-center text-xs text-ink-3">
            {running ? "正在逐个检查技能…" : "没有产生同步结果。"}
          </p>
        )}

        {!running && state.results.length > 0 && (
          <p className="text-[11px] text-ink-3">
            同步结果只保留在当前页面，刷新后会消失。
          </p>
        )}
      </div>
    </Dialog>
  );
}
