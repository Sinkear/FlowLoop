"use client";

// 「手动填写」分支共用的表单集合：新建页和列表页的 AI 弹窗都用它。
//
// 为什么不各写一份：项目表单、小队表单、工作流表单各自的 onCreated 落点
// （详情页 / 列表页 / 带 tab）是业务知识，复制两份迟早会漂。这里只负责
// 「按 kind 选表单 + 把落点交回调用方」。

import { NewGoalForm } from "@/components/new-goal-form";
import { ProjectForm } from "@/components/project-form";
import { NewSquadForm } from "@/components/squad-form";
import { AgentForm } from "@/components/agent-form";
import { WorkflowCreateForm } from "@/components/workflow-create-form";
import { ScheduleCreateForm } from "@/components/schedule-create-form";
import { useAgents } from "@/lib/queries";
import type { CreateKind } from "@/lib/task-template";

export function CreateManualForm({
  kind,
  projectId,
  blueprintVersionId,
  squadId,
  defaultProjectType,
  onClose,
  onDone,
}: {
  kind: CreateKind;
  /** 从项目详情 / 工作流版本进来时的上下文（确定性外键，不让管家猜）。 */
  projectId?: string;
  blueprintVersionId?: string;
  squadId?: string;
  /** 项目表单的预选类型：对话里秒建时默认「无仓库工作区」，一次就建得完。 */
  defaultProjectType?: "repo" | "scratch";
  onClose?: () => void;
  /** 创建成功：调用方决定是跳详情还是收起弹窗。 */
  onDone?: (dest: string) => void;
}) {
  const { data: agents } = useAgents();
  const done = (dest: string) => onDone?.(dest);
  // 表单的 onClose 是必填的：没有外部关闭行为时给一个空操作。
  const close = onClose ?? (() => {});

  if (kind === "goal") {
    return (
      <NewGoalForm
        embedded
        initialProjectId={projectId}
        initialBlueprintVersionId={blueprintVersionId}
        initialSquadId={squadId}
        onClose={close}
        onCreated={(goal) => done(`/goals/${goal.id}`)}
      />
    );
  }
  if (kind === "project") {
    return (
      <ProjectForm
        embedded
        defaultType={defaultProjectType}
        onClose={close}
        onCreated={(p) => done(`/projects/${p.id}`)}
      />
    );
  }
  if (kind === "squad") {
    return (
      <NewSquadForm
        embedded
        agents={agents}
        onClose={close}
        onCreated={(s) => done(`/squads/${s.id}?tab=workflows`)}
      />
    );
  }
  if (kind === "agent") {
    return <AgentForm embedded onClose={close} onCreated={() => done("/agents")} />;
  }
  if (kind === "workflow") {
    return (
      <WorkflowCreateForm
        embedded
        squadId={squadId}
        onClose={close}
        onCreated={(w) => done(`/workflows/${w.id}`)}
      />
    );
  }
  return <ScheduleCreateForm embedded onClose={close} onCreated={() => done("/schedules")} />;
}
