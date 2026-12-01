"use client";

// AI 工作台（2026-12 重构：原「新建」页 + 原「对话」页合并到此）。
//
// 版面照着 LoopForge 的 /collaboration 首页做：
//   品牌区 → 输入卡片 → 创建步骤 → 起步卡片 → 说明 → 层级树
// 发出去之后，同一页变成会话（CreateThread），输入框钉在底部。
//
// 「对话」（多智能体 ChatWorkbench）不在这里渲染：它是全局保活层
// （components/chat-layer.tsx）里的常驻组件，切页不卸载才不会杀掉 ACP 会话。
// 本页只负责把 view 拨到 chat，保活层订阅 lib/workbench-view 后覆盖上来。
//
// 数据：输入框里的一句话交给管家，连接/记录/建对象轮询住在
// web/lib/new-goal-chat.ts（切页不中断、刷新能接回）。

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Sparkles } from "lucide-react";
import { WorkbenchCreateScreen, WorkbenchHero } from "@/components/workbench/workbench-home";
import { SquadPickerDialog } from "@/components/workbench/squad-picker-dialog";
import { CreateThread, useNewGoalStore } from "@/components/workbench/create-thread";
import { WorkbenchSwitch } from "@/components/workbench/workbench-tabs";
import { KIND_META, type CreateStep } from "@/components/create/create-kinds";
import { CreateManualForm } from "@/components/create/create-manual-form";
import { StewardInlineNotice } from "@/components/workbench/steward-gate";
import { Button } from "@/components/ui";
import {
  ask,
  reset,
  resumeIfNeeded,
} from "@/lib/new-goal-chat";
import { setWorkbenchView, useWorkbenchView, viewFromQuery } from "@/lib/workbench-view";
import { useAgents, useBlueprints, useDomains, useGoals, useMachines, useRuntimes, useSquads } from "@/lib/queries";
import { appendCreateTemplate, CREATE_TEMPLATES, type CreateKind } from "@/lib/task-template";

export default function NewGoalPage() {
  const router = useRouter();
  // 订阅 store：视图切换（新建/对话）与创建进度各自订阅。
  const st = useNewGoalStore();
  const view = useWorkbenchView();
  const busy = st.busy;

  const { data: squads } = useSquads();
  const { data: agents } = useAgents();
  const { data: domains } = useDomains();
  const { data: machines } = useMachines();
  const { data: runtimes } = useRuntimes();
  const { data: blueprints } = useBlueprints();
  const { data: goals } = useGoals();

  // 默认「项目」：第一次进来的人先建归属地，而不是先写一条任务（2026-12）。
  const [kind, setKind] = useState<CreateKind>("project");
  const [manual, setManual] = useState(false);
  const [initialProject, setInitialProject] = useState("");
  const [initialBlueprint, setInitialBlueprint] = useState("");
  const [squadId, setSquadId] = useState("");
  const [squadPickerOpen, setSquadPickerOpen] = useState(false);
  const [pendingSay, setPendingSay] = useState("");
  const [text, setText] = useState("");
  const [mounted, setMounted] = useState(false);
  const meta = KIND_META[kind];
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const machineUp = (machines ?? []).some((m) => m.status === "connected");
  const runtimeUp = (runtimes ?? []).some((r) => r.status === "active");
  const steps: CreateStep[] = useMemo(
    () => [
      {
        key: "project",
        label: "项目",
        desc: "任务的归属地，提供仓库与验收策略",
        done: (domains ?? []).length > 0,
        count: (domains ?? []).length,
        kind: "project",
        href: "/projects",
      },
      {
        key: "infra",
        label: "运行环境",
        desc: "机器在线 + 运行时可用，智能体才能跑",
        done: machineUp && runtimeUp,
        count: (runtimes ?? []).filter((r) => r.status === "active").length,
        href: "/infra",
      },
      {
        key: "agent",
        label: "智能体",
        desc: "公共执行者，绑定运行时和模型",
        done: (agents ?? []).length > 0,
        count: (agents ?? []).length,
        kind: "agent",
        href: "/agents",
      },
      {
        key: "squad",
        label: "小队",
        desc: "负责人 + 成员；工作流必须归一支小队",
        done: (squads ?? []).length > 0,
        count: (squads ?? []).length,
        kind: "squad",
        href: "/squads",
      },
      {
        key: "workflow",
        label: "工作流",
        desc: "把流程沉淀成可发布版本，再给任务用",
        done: (blueprints ?? []).length > 0,
        count: (blueprints ?? []).length,
        kind: "workflow",
        href: "/workflows",
      },
      {
        key: "goal",
        label: "任务",
        desc: "挂项目、选小队/工作流，开始干活",
        done: (goals ?? []).length > 0,
        count: (goals ?? []).length,
        kind: "goal",
        href: "/goals",
      },
    ],
    [domains, runtimes, agents, squads, blueprints, goals, machineUp, runtimeUp],
  );

  // 深链：?kind= 决定初始类型；?squad= 给工作流预选归属；?view=chat 直接进对话。
  // 这段只在挂载时跑一次——之后视图由 store 驱动（页面内切换不再改 URL）。
  useEffect(() => {
    setMounted(true);
    const q = new URLSearchParams(window.location.search);
    setWorkbenchView(viewFromQuery(q.get("view")));
    const raw = q.get("kind") ?? "";
    const normalized = raw === "domain" ? "project" : raw === "blueprint" ? "workflow" : raw;
    if (["goal", "project", "squad", "agent", "workflow", "schedule"].includes(normalized)) {
      setKind(normalized as CreateKind);
      if (normalized === "workflow") {
        const squad = q.get("squad") ?? "";
        if (squad) setSquadId(squad);
      }
    }
    // 从项目/工作流详情进来时，直接落到带上下文的手动表单：这两个上下文
    // 字段（项目、版本）在聊天里靠自然语言补齐不稳，表单是确定路径。
    const project = q.get("project") ?? "";
    const blueprint = q.get("blueprint") ?? "";
    if (project) setInitialProject(project);
    if (blueprint) setInitialBlueprint(blueprint);
    if (project || blueprint) {
      setKind("goal");
      setManual(true);
    }
    void resumeIfNeeded();
  }, []);

  // 建成功 → 切回对应视图：任务进详情，其它进详情或列表。
  useEffect(() => {
    if (st.phase !== "created" || !st.createdGoal) return;
    const target = st.createdGoal.id;
    const dest =
      st.createdKind === "goal"
        ? `/goals/${target}`
        : st.createdKind === "project"
          ? `/projects/${target}`
          : st.createdKind === "squad"
            ? `/squads/${target}`
            : st.createdKind === "workflow"
              ? `/workflows/${target}`
              : KIND_META[st.createdKind].backHref;
    const timer = window.setTimeout(() => {
      reset();
      router.push(dest);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [st.phase, st.createdGoal, st.createdKind, router]);

  const changeKind = (k: CreateKind) => {
    setKind(k);
    setText((prev) => {
      const trimmed = prev.trim();
      const untouched = Object.values(CREATE_TEMPLATES).includes(trimmed);
      return untouched ? CREATE_TEMPLATES[k] : prev;
    });
  };

  const insertTemplate = () => {
    setText((prev) => appendCreateTemplate(prev, kind));
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const send = (say: string) => {
    // 工作流缺小队：不静默失败，弹一张表单让用户选（2026-12 用户要求）。
    if (kind === "workflow" && !squadId) {
      setPendingSay(say);
      setSquadPickerOpen(true);
      return;
    }
    void ask(say, true, kind, { squadId: kind === "workflow" ? squadId : undefined });
  };

  const backHome = () => {
    reset();
    setText("");
  };

  // 对话视图由保活层覆盖，页面留空（不渲染首页，避免两层叠影）。
  if (mounted && view === "chat") return null;

  // 创建会话进行中：同一页变成会话，输入框钉底。
  if (!manual && st.phase !== "idle") {
    return (
      <div className="flex h-full min-h-0 flex-col bg-surface-0">
        <div className="mx-auto flex w-full max-w-[900px] min-h-0 flex-1 flex-col px-6 pb-6 pt-5">
          <div className="mb-3 flex items-center gap-2">
            <button
              type="button"
              onClick={backHome}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> 回到首页
            </button>
            <Link
              href={meta.backHref}
              className="text-[12px] text-ink-3 transition-colors hover:text-ink"
            >
              去{meta.backLabel}页 <ArrowRight className="ml-0.5 inline h-3 w-3" />
            </Link>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-line bg-surface-1 shadow-sm">
            <CreateThread kind={kind} onReset={backHome} className="h-full" />
          </div>
        </div>
      </div>
    );
  }

  // 手动表单：保留旧表单（项目/版本上下文需要确定路径），但套上工作台的壳。
  if (manual) {
    return (
      <div className="workbench-canvas min-h-full">
        <div className="mx-auto w-full max-w-[900px] px-6 pb-16 pt-8">
          <WorkbenchHero
            title={`手动新建${meta.label}`}
            subtitle="不走对话，直接填字段。"
            desc="创建成功后会带你到对应页面。下面只有表单，没有输入框。"
            aside={<WorkbenchSwitch view="create" className="mt-4" />}
          />
          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <Button variant="outline" onClick={() => setManual(false)} className="gap-1.5">
              <Sparkles className="h-3.5 w-3.5" /> 回到 AI 创建
            </Button>
            <span className="text-[11px] text-ink-3">
              用一句话描述，管家补齐字段并落地；不想逐项填就从这里回去。
            </span>
          </div>
          <div className="mt-5">
            <CreateManualForm
              kind={kind}
              projectId={initialProject || undefined}
              blueprintVersionId={initialBlueprint || undefined}
              squadId={squadId || undefined}
              onClose={() => setManual(false)}
              onDone={(dest) => router.push(dest)}
            />
          </div>
        </div>
      </div>
    );
  }

  if (!mounted) return null;

  return (
    <div className="relative">
      <WorkbenchCreateScreen
        steps={steps}
        kind={kind}
        onKindChange={changeKind}
        text={text}
        onTextChange={setText}
        onSubmit={() => send(text)}
        onManual={() => setManual(true)}
        textareaRef={textareaRef}
        busy={busy}
        onCompleteTemplate={insertTemplate}
        notice={<StewardInlineNotice />}
        toolbar={<WorkbenchSwitch view="create" />}
      />
      {squadPickerOpen && (
        <SquadPickerDialog
          squads={(squads ?? []).map((s) => ({ id: s.id, name: s.name }))}
          onClose={() => {
            setSquadPickerOpen(false);
            setPendingSay("");
          }}
          onPick={(id) => {
            setSquadPickerOpen(false);
            setSquadId(id);
            const say = pendingSay || text;
            setPendingSay("");
            if (say.trim()) void ask(say, true, "workflow", { squadId: id });
          }}
        />
      )}
    </div>
  );
}