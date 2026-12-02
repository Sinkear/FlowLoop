"use client";

// 对话里的「秒建」通道（2026-12 用户反馈：跟管家对话建任务又慢又弹不出
// 选择框）。新建页发过来的消息首行带 【新建X】 意图，这类消息不再交给
// 模型去多轮问字段，而是直接弹这张表单：字段一次填完，提交走既有接口，
// 毫秒级建好，然后回到对话里留一条结果记录。

import { Dialog } from "@/components/ui";
import { CreateManualForm } from "@/components/create/create-manual-form";
import { KIND_META } from "@/components/create/create-kinds";
import type { CreateKind } from "@/lib/task-template";

export function ChatCreateDialog({
  kind,
  onClose,
  onDone,
}: {
  kind: CreateKind;
  onClose: () => void;
  onDone: (dest: string) => void;
}) {
  return (
    <Dialog
      title={`新建${KIND_META[kind].label}`}
      onClose={onClose}
      size="wide"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-9 items-center rounded-lg border border-line bg-surface-1 px-3 text-[13px] text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
        >
          取消
        </button>
      }
    >
      <CreateManualForm
        kind={kind}
        // 对话里建项目基本是工作区型：预选「无仓库工作区」，填个名字就能建。
        defaultProjectType="scratch"
        onClose={onClose}
        onDone={onDone}
      />
    </Dialog>
  );
}
