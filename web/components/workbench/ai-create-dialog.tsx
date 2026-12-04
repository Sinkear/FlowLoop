"use client";

// 功能页内的「AI 创建」弹窗（2026-12 用户要求：不要再跳到新建页）。
//
// 两种入口：
// - 大多数列表页：弹窗里就是一个输入框 + Tab 补模板 + 会话，和新建页共用同一
//   份 new-goal-chat store 与 CreateThread 渲染，只是不带走整个页面。
// - 带上下文的目标（项目详情里建任务、工作流版本里建任务）：上下文是确定性的
//   外键，不适合让管家从自然语言里猜，所以先给手动表单，并留一个「改用对话」。

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Dialog } from "@/components/ui";
import { KIND_META } from "@/components/create/create-kinds";
import type { CreateKind } from "@/lib/task-template";
import { CreateThread, useNewGoalStore } from "@/components/workbench/create-thread";
import { StewardGate, useStewardState } from "@/components/workbench/steward-gate";
import { CreateComposer } from "@/components/workbench/workbench-home";
import { SquadPickerDialog } from "@/components/workbench/squad-picker-dialog";
import { CreateManualForm } from "@/components/create/create-manual-form";
import { CREATE_TEMPLATES } from "@/lib/task-template";
import { ask, reset } from "@/lib/new-goal-chat";
import { useSquads } from "@/lib/queries";

export type AiCreateContext = {
  projectId?: string;
  squadId?: string;
  blueprintVersionId?: string;
  loop?: boolean;
};

export function AiCreateDialog({
  kind: initialKind,
  context,
  onClose,
}: {
  kind: CreateKind;
  context?: AiCreateContext;
  onClose: () => void;
}) {
  const router = useRouter();
  const st = useNewGoalStore();
  const { data: squads } = useSquads();
  const steward = useStewardState();
  const [kind, setKind] = useState<CreateKind>(initialKind);
  // 带项目/版本上下文时先给表单：这两个外键不该让管家猜。
  const [manual, setManual] = useState(
    Boolean(context?.projectId || context?.blueprintVersionId || context?.loop),
  );
  const [squadId, setSquadId] = useState(context?.squadId ?? "");
  const [squadPickerOpen, setSquadPickerOpen] = useState(false);
  const [text, setText] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const meta = KIND_META[kind];

  // 建好后跳到详情（和新建页同一套落点），然后收起弹窗。
  useEffect(() => {
    if (st.phase !== "created" || !st.createdGoal) return;
    const id = st.createdGoal.id;
    const dest =
      st.createdKind === "goal"
        ? `/goals/${id}`
        : st.createdKind === "project"
          ? `/projects/${id}`
          : st.createdKind === "squad"
            ? `/squads/${id}`
            : st.createdKind === "workflow"
              ? `/workflows/${id}`
              : KIND_META[st.createdKind].backHref;
    const timer = window.setTimeout(() => {
      reset();
      onClose();
      router.push(dest);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [st.phase, st.createdGoal, st.createdKind, onClose, router]);

  const close = () => {
    // 关掉弹窗时别留一个看不见的 CLI 在跑，下次打开从空白开始。
    if (st.phase === "running" || st.phase === "connecting") {
      void import("@/lib/new-goal-chat").then((m) => m.stop());
    }
    if (st.phase !== "created") reset();
    onClose();
  };

  const send = () => {
    const say = text.trim();
    if (!say || st.busy) return;
    if (kind === "workflow" && !squadId) {
      setSquadPickerOpen(true);
      return;
    }
    void ask(say, true, kind, { squadId: kind === "workflow" ? squadId : undefined });
  };

  return (
    <Dialog
      title={
        context?.loop
          ? "新建 Loop 任务"
          : manual
            ? `手动新建${meta.label}`
            : `新建${meta.label}`
      }
      size="wide"
      onClose={close}
      footer={
        manual ? null : (
          <div className="flex items-center justify-end">
            <Link
              href={`/goals/new?kind=${kind}`}
              onClick={close}
              className="text-[11px] text-ink-3 transition-colors hover:text-ink"
            >
              打开完整新建页 →
            </Link>
          </div>
        )
      }
    >
      {manual ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/40 px-3 py-2">
            <span className="text-[11px] text-ink-3">
              {context?.loop
                ? "Loop 任务要先确认小队、工作流和冻结评测集，所以先用手动表单填。"
                : context?.projectId || context?.blueprintVersionId
                  ? "这条要挂在确定的项目 / 版本上，所以先用手动表单填。"
                  : "逐项填字段建；建好同样直接进详情页。"}
            </span>
            {context?.loop ? null : (
              <button
                type="button"
                onClick={() => setManual(false)}
                className="shrink-0 rounded-md px-2 py-1 text-[11px] font-medium text-accent transition-colors hover:bg-accent/10"
              >
                改用对话创建
              </button>
            )}
          </div>
          <CreateManualForm
            kind={kind}
            projectId={context?.projectId}
            blueprintVersionId={context?.blueprintVersionId}
            squadId={context?.squadId}
            loopMode={context?.loop}
            onClose={() => setManual(false)}
            onDone={(dest) => {
              onClose();
              router.push(dest);
            }}
          />
        </div>
      ) : st.phase === "idle" && !steward.ready ? (
        // 管家不在线时，这个弹窗里不给输入框：先说清缺哪一环，并把人送到运行环境。
        <StewardGate />
      ) : st.phase === "idle" ? (
        <div className="space-y-3">
          <CreateComposer
            kind={kind}
            onKindChange={(k) => {
              setKind(k);
              // 框里还是上一个类型的骨架时，跟着换掉。
              setText((prev) =>
                Object.values(CREATE_TEMPLATES).includes(prev.trim()) ? CREATE_TEMPLATES[k] : prev
              );
            }}
            text={text}
            onTextChange={setText}
            onSubmit={send}
            onManual={() => setManual(true)}
            textareaRef={textareaRef}
            busy={st.busy}
            autoFocus
            showKinds={false}
            onCompleteTemplate={() => {
              setText((prev) => {
                const base = prev.trim();
                if (Object.values(CREATE_TEMPLATES).includes(base)) return prev;
                return base ? `${base}\n${CREATE_TEMPLATES[kind]}` : CREATE_TEMPLATES[kind];
              });
              window.setTimeout(() => textareaRef.current?.focus(), 0);
            }}
          />
          <p className="text-center text-[11px] text-ink-3">
            管家会补齐字段并直接落地；想边聊边改，发出去之后继续追问。
          </p>
        </div>
      ) : (
        <CreateThread kind={kind} onReset={() => setText("")} compact className="h-[440px]" />
      )}
      {squadPickerOpen && (
        <SquadPickerDialog
          squads={(squads ?? []).map((s) => ({ id: s.id, name: s.name }))}
          onClose={() => setSquadPickerOpen(false)}
          onPick={(id) => {
            setSquadPickerOpen(false);
            setSquadId(id);
            if (text.trim()) void ask(text.trim(), true, "workflow", { squadId: id });
          }}
        />
      )}
    </Dialog>
  );
}
