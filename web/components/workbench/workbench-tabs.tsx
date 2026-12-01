"use client";

// AI 工作台的「新建 / 对话」切换器。
//
// 两态共用一条路由 /goals/new（?view=chat 表示对话），但真正的显隐由
// lib/workbench-view 的 store 决定：点击时先拨 store（让保活层当场响应），
// 再 push 对应的 URL（刷新/分享能还原同一个视图）。

import { useRouter } from "next/navigation";
import { MessageSquare, Sparkles } from "lucide-react";
import {
  setWorkbenchView,
  type WorkbenchView,
} from "@/lib/workbench-view";
import { cn } from "@/lib/utils";

const TABS: { key: WorkbenchView; label: string; icon: typeof Sparkles }[] = [
  { key: "create", label: "新建", icon: Sparkles },
  { key: "chat", label: "对话", icon: MessageSquare },
];

export function WorkbenchSwitch({ view, className }: { view: WorkbenchView; className?: string }) {
  const router = useRouter();
  return (
    <div
      role="tablist"
      aria-label="AI 工作台视图"
      className={cn("inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-line bg-surface-1 p-0.5", className)}
    >
      {TABS.map((tab) => {
        const active = view === tab.key;
        const Icon = tab.icon;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => {
              setWorkbenchView(tab.key);
              router.push(tab.key === "chat" ? "/goals/new?view=chat" : "/goals/new");
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 text-[12px] transition-colors",
              active
                ? "bg-accent/12 font-medium text-accent"
                : "text-ink-3 hover:bg-surface-2 hover:text-ink",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}