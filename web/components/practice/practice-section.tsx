"use client";

// 实践区（2026-12 起替代独立的「实践库」页）。
//
// 用户要求：项目 / 小队 / 工作流 页各分两段——上半是自己建的列表，下半是
// 实践列表；点一条实践就把它应用进来，出现的副本排在**上方列表**里。
// 所以这里只做「来源 → 卡片 → 应用」这一段，应用成功后由 mutation 自己
// invalidate domains / squads / goals，列表自然刷新，不需要本组件回写状态。
//
// 为什么工作流没有缓存卡片：后端的模板仓只认 squad/project/agent 三种
// kind（internal/service/template.go 的校验），工作流实践只能走「导入
// JSON 包」（PracticeImportDialog 的 fixedKind=workflow，导入时选归属小队）。
// 与其把小队包硬塞进工作流栏造成误解，这里用导入入口顶上。

import { useState } from "react";
import { Boxes, FolderGit2, Package, RefreshCw, Settings2, Users, Workflow } from "lucide-react";
import { Button, Empty, SectionCard } from "@/components/ui";
import { PracticePackageCard } from "@/components/practice/practice-package-card";
import { PracticeImportDialog } from "@/components/practice/practice-import-dialog";
import { ProjectTemplateDialog } from "@/components/project-template-dialog";
import { SquadTemplateDialog } from "@/components/squad-template-dialog";
import { WorkflowTemplateDialog } from "@/components/practice/workflow-template-dialog";
import { PracticeSourceDialog } from "@/components/practice/practice-source-dialog";
import { useRefreshTemplates, useTemplateRepo, useTemplates } from "@/lib/queries";
import type { PracticeImportKind } from "@/components/practice/practice-import";

export type PracticeTarget = "project" | "squad" | "workflow";

const COPY: Record<
  PracticeTarget,
  { title: string; desc: string; empty: string; noun: string; importKind: PracticeImportKind }
> = {
  project: {
    title: "项目实践",
    desc: "套用一条实践就多一个项目：仓库、小队、预置任务和定时任务一起建好，副本排在上面的项目列表里。",
    empty:
      "还没有可用的项目实践。配置实践源（设置 → 平台模板仓库）后点刷新，或直接把实践包 JSON 导入进来。",
    noun: "项目",
    importKind: "project",
  },
  squad: {
    title: "小队实践",
    desc: "套用一条实践就多一支小队：Agent、技能和队内分工一起建好，副本排在上面的小队列表里。",
    empty:
      "还没有可用的小队实践。配置实践源（设置 → 平台模板仓库）后点刷新，或直接把实践包 JSON 导入进来。",
    noun: "小队",
    importKind: "squad",
  },
  workflow: {
    title: "工作流实践",
    desc: "套用一条工作流实践：选归属小队，把成员名占位换成真实 Agent，默认发布 v1，副本排在上面的工作流列表里。",
    empty:
      "还没有可用的工作流实践。先配置实践源并刷新，或把实践包 JSON 导入进来。",
    noun: "工作流",
    importKind: "workflow",
  },
};

const ICON: Record<PracticeTarget, typeof Boxes> = {
  project: FolderGit2,
  squad: Users,
  workflow: Workflow,
};

export function PracticeSection({ target, className }: { target: PracticeTarget; className?: string }) {
  const copy = COPY[target];
  // 后端的类型过滤对未知值会退化成「不过滤」，所以工作流不能靠 type 查询
  // 拿空集：拉一次全量再在客户端按 kind 过（模板仓里本来没有 workflow-template）。
  const { data: templates, isLoading } = useTemplates(target);
  const list = (templates ?? []).filter((t) =>
    target === "workflow" ? t.kind === "workflow-template" : t.kind === `${target}-template`
  );
  const refresh = useRefreshTemplates();
  const repo = useTemplateRepo();
  const [applying, setApplying] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const sourceUnset = !repo.isLoading && !repo.data?.git_url;

  const Icon = ICON[target];

  return (
    <SectionCard
      title={copy.title}
      count={isLoading ? undefined : list.length}
      desc={copy.desc}
      descInBody
      className={className}
      titleExtra={
        <span className="inline-flex items-center gap-1 rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-ink-3">
          <Package className="h-3 w-3" /> 实践
        </span>
      }
      action={
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            className="h-7 gap-1 px-2 text-xs"
            onClick={() => setSourceOpen(true)}
            title="配置实践库源（模板仓库）"
          >
            <Settings2 className="h-3.5 w-3.5" />
            实践源
          </Button>
          <Button
            variant="ghost"
            className="h-7 gap-1 px-2 text-xs"
            disabled={refresh.isPending}
            onClick={() => refresh.mutate(undefined)}
            title="从配置的实践源重新拉一次列表"
          >
            <RefreshCw className={refresh.isPending ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
            刷新
          </Button>
          <Button variant="outline" className="h-7 gap-1 px-2 text-xs" onClick={() => setImporting(true)}>
            <Package className="h-3.5 w-3.5" />
            导入实践包
          </Button>
        </div>
      }
    >
      {refresh.isError && (
        <p className="border-b border-line bg-warn/[0.06] px-3 py-2 text-[11px] text-ink-2">
          刷新失败：实践源暂不可用（没配模板仓时也会这样）。下面的列表是上一次的缓存。
        </p>
      )}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-3 p-3 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[168px] animate-pulse rounded-xl border border-line bg-surface-2/40" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <Empty icon={<Icon className="h-5 w-5" />}>
          <span className="block max-w-[560px]">{copy.empty}</span>
          <Button
            variant="outline"
            className="mt-3 h-7 gap-1 px-2 text-xs"
            onClick={() => (sourceUnset ? setSourceOpen(true) : refresh.mutate(undefined))}
          >
            {sourceUnset ? <Settings2 className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {sourceUnset ? "配置实践源" : "刷新列表"}
          </Button>
          <Button variant="ghost" className="mt-3 ml-2 h-7 gap-1 px-2 text-xs" onClick={() => setImporting(true)}>
            <Package className="h-3.5 w-3.5" />
            导入实践包
          </Button>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-3 p-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((tpl) => (
            <PracticePackageCard
              key={tpl.id}
              template={tpl}
              ctaLabel={`加入到${copy.noun}列表`}
              onApply={() => setApplying(tpl.id)}
            />
          ))}
        </div>
      )}

      {applying && target === "project" && (
        <ProjectTemplateDialog initialId={applying} onClose={() => setApplying(null)} />
      )}
      {applying && target === "squad" && (
        <SquadTemplateDialog initialId={applying} onClose={() => setApplying(null)} />
      )}
      {applying && target === "workflow" && (
        <WorkflowTemplateDialog initialId={applying} onClose={() => setApplying(null)} />
      )}
      {sourceOpen && (
        <PracticeSourceDialog initial={repo.data} onClose={() => setSourceOpen(false)} />
      )}
      {importing && (
        <PracticeImportDialog
          onClose={() => setImporting(false)}
          fixedKind={copy.importKind}
          onImported={() => refresh.mutate(undefined)}
        />
      )}
    </SectionCard>
  );
}