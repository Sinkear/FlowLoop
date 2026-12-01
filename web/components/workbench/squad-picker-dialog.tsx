"use client";

// 工作流必须归属一支小队（任务只能钉住本队已发布的版本）。收集这个信息
// 用一张小表单，而不是在输入卡里塞一行下拉——2026-12 用户要求：
// 「需要什么信息的时候都以对话框输出表单的形式确认和选择」。

import { useState } from "react";
import { Dialog } from "@/components/ui";

export function SquadPickerDialog({
  squads,
  onPick,
  onClose,
}: {
  squads: { id: string; name: string }[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState(squads[0]?.id ?? "");

  return (
    <Dialog
      title="这个工作流归哪支小队？"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-lg border border-line bg-surface-1 px-3 text-[13px] text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
          >
            先不建
          </button>
          <button
            type="button"
            onClick={() => picked && onPick(picked)}
            disabled={!picked}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink px-3.5 text-[13px] font-medium text-surface-0 transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            继续创建
          </button>
        </>
      }
    >
      <p className="text-[13px] leading-relaxed text-ink-2">
        工作流属于小队：任务只能钉住本队已发布的版本，跨队复用要复制一份。确认后就把刚才那段话交给管家。
      </p>
      <label className="mt-4 block">
        <span className="text-[11px] text-ink-3">归属小队</span>
        <select
          value={picked}
          onChange={(e) => setPicked(e.target.value)}
          className="mt-1 block w-full rounded-lg border border-line-strong bg-surface-1 px-3 py-2 text-[13px] text-ink outline-none focus:border-accent"
        >
          {squads.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {squads.length === 0 && (
        <p className="mt-3 rounded-md border border-line bg-surface-2/50 px-3 py-2 text-[11px] text-ink-3">
          还没有小队。先建一支小队，工作流才有归属。
        </p>
      )}
    </Dialog>
  );
}
