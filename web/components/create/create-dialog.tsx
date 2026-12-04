"use client";

// 全局「新建」入口。
//
// 两个入口、两种形态（2026-12 用户要求）：
// - openMenu()（侧栏「新建」按钮）：去新建页 /goals/new——那里是完整的 AI 工作台
//   （推荐顺序 + 页内 新建/对话 两档）。
// - open(kind, context)（列表页 / 详情页的「AI 创建」）：在当前页弹一个对话框，
//   不打断用户所在的位置。对话框与新建页共用 new-goal-chat store 与 CreateThread。

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AiCreateDialog } from "@/components/workbench/ai-create-dialog";

import type { CreateKind as WbCreateKind } from "@/lib/task-template";

export type CreateKind = "task" | "project" | "squad" | "agent" | "schedule" | "workflow";

export type CreateOptions = {
  squadId?: string;
  projectId?: string;
  blueprintVersionId?: string;
  /** Loop 入口：表单必须先确认该小队+工作流已有冻结评测集。 */
  loop?: boolean;
  templateKey?: string;
};

type CreateContextValue = {
  /** 打开空白新建页（侧栏「新建」）。 */
  openMenu: () => void;
  /** 在当前页弹 AI 创建对话框（带项目/版本/小队上下文时先给表单）。 */
  open: (kind: CreateKind, options?: CreateOptions) => void;
};

const CreateContext = createContext<CreateContextValue | null>(null);

/** 列表页用的类型名 → 新建页/管家用的类型名。 */
const WB_KIND: Record<CreateKind, WbCreateKind> = {
  task: "goal",
  project: "project",
  squad: "squad",
  agent: "agent",
  schedule: "schedule",
  workflow: "workflow",
};

export function useCreateDialog() {
  const context = useContext(CreateContext);
  if (!context) throw new Error("useCreateDialog must be used inside CreateDialogProvider");
  return context;
}

export function CreateDialogProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<{ kind: CreateKind; options: CreateOptions } | null>(null);

  // 所有「新建」入口都先拨到 create 视图：上一次可能停在对话视图，
  // 只 push URL 不会让已挂载的页面重跑挂载副作用。
  const openMenu = useCallback(() => {
    router.push("/goals/new");
  }, [router]);

  const open = useCallback((kind: CreateKind, options: CreateOptions = {}) => {
    setDialog({ kind, options });
  }, []);

  const value = useMemo(() => ({ openMenu, open }), [openMenu, open]);
  return (
    <CreateContext.Provider value={value}>
      {children}
      {dialog && (
        <AiCreateDialog
          kind={WB_KIND[dialog.kind]}
          context={{
            projectId: dialog.options.projectId,
            squadId: dialog.options.squadId,
            blueprintVersionId: dialog.options.blueprintVersionId,
            loop: dialog.options.loop,
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </CreateContext.Provider>
  );
}
