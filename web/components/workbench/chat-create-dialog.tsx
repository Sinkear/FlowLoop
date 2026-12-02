"use client";

// 对话里的「秒建」通道（2026-12 用户反馈：跟管家对话建任务又慢又弹不出
// 选择框）。新建页发过来的消息首行带 【新建X】 意图，这类消息不再交给
// 模型去多轮问字段，而是直接弹这张表单：字段一次填完，提交走既有接口，
// 毫秒级建好。
//
// 2026-12 第二轮用户反馈：建完就跳详情页 → 用户要先去功能页确认建成了没，
// 再回新建页建下一个，来回割裂。所以建好后**不跳页**，原地换成一张回执：
// 「已创建 X」+ 打开 / 继续下一步（项目 → 任务，小队 → 工作流）/ 就到这里。
// 对话里同样留一条记录，回执即确认，不用再跑一趟列表页。

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check } from "lucide-react";
import { Dialog } from "@/components/ui";
import { CreateManualForm } from "@/components/create/create-manual-form";
import { KIND_META } from "@/components/create/create-kinds";
import type { CreateKind } from "@/lib/task-template";

/** 一步创建：kind + 已确定的上下文（项目 / 小队的外键）。 */
type Step = {
  kind: CreateKind;
  projectId?: string;
  blueprintVersionId?: string;
  squadId?: string;
};

function idFromDest(dest: string): string {
  return dest.split("/").filter(Boolean).pop() ?? "";
}

/** 建完这一步之后，最自然的下一步是什么：没有就只给「打开」。 */
function nextStep(step: Step, id: string): { step: Step; label: string } | null {
  if (step.kind === "project") {
    return { step: { kind: "goal", projectId: id }, label: "派个任务" };
  }
  if (step.kind === "squad") {
    return { step: { kind: "workflow", squadId: id }, label: "建个流程" };
  }
  return null;
}

export function ChatCreateDialog({
  kind,
  onClose,
  onDone,
}: {
  kind: CreateKind;
  onClose: () => void;
  /** 每建好一步都回调一次（含「继续下一步」链式建出来的那几步）。 */
  onDone: (dest: string, kind: CreateKind) => void;
}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind });
  const [receipt, setReceipt] = useState<{ dest: string; id: string; kind: CreateKind } | null>(null);
  // 表单建完自己会调 onClose（ProjectForm 的 onCreated 之后紧跟 onClose）。
  // 那一下要吞掉，否则回执还没渲染弹窗就被关了。
  const builtRef = useRef(false);

  const meta = KIND_META[step.kind];
  const next = receipt ? nextStep({ kind: receipt.kind }, receipt.id) : null;

  const openDest = (dest: string) => {
    onClose();
    router.push(dest);
  };

  if (receipt) {
    return (
      <Dialog
        title={`已建好${KIND_META[receipt.kind].label}`}
        onClose={onClose}
        size="narrow"
        footer={
          <div className="flex w-full items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 items-center rounded-lg px-2.5 text-[13px] text-ink-3 transition-colors hover:text-ink"
            >
              就到这里
            </button>
            <div className="flex items-center gap-2">
              {next && (
                <button
                  type="button"
                  onClick={() => {
                    builtRef.current = false;
                    setStep(next.step);
                    setReceipt(null);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface-1 px-3 text-[13px] text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
                >
                  继续{next.label}
                  <ArrowRight className="size-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => openDest(receipt.dest)}
                className="inline-flex h-9 items-center rounded-lg bg-accent px-3.5 text-[13px] font-medium text-accent-ink transition-colors hover:bg-accent-dim"
              >
                打开{meta.label}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-ok/15 text-ok">
              <Check className="size-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] text-ink">
                {KIND_META[receipt.kind].label}已创建，直接可用了。
              </p>
              <p className="mt-1 break-all font-mono text-[11px] text-ink-3">{receipt.dest}</p>
            </div>
          </div>
          <p className="text-[11.5px] leading-relaxed text-ink-3">
            {next
              ? `不用离开对话——顺手${next.label}的话，点右下角；想先看看就点「打开」。`
              : "对话里已经留了记录，需要的话随时从侧栏回到这里继续。"}
          </p>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      title={`新建${meta.label}`}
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
        // key 让「继续下一步」换类型时表单真的重挂载，不会带着上一步的值。
        key={step.kind}
        kind={step.kind}
        projectId={step.projectId}
        blueprintVersionId={step.blueprintVersionId}
        squadId={step.squadId}
        // 对话里建项目基本是工作区型：预选「无仓库工作区」，填个名字就能建。
        defaultProjectType="scratch"
        onClose={() => {
          if (!builtRef.current) onClose();
        }}
        onDone={(dest) => {
          builtRef.current = true;
          setReceipt({ dest, id: idFromDest(dest), kind: step.kind });
          onDone(dest, step.kind);
        }}
      />
    </Dialog>
  );
}