"use client";

// Loop 工作台的三个分页：消息中心 / Loop / 成本。
// 它们是同一件事的三个观察面（要我拍板什么 → 闭环跑到哪 → 花了多少），
// 所以用页内分页而不是三个平级导航项。导航里的下拉列表与这里指向同一组
// 路由，高亮口径也一致：/training 下的详情页仍算「训练」。
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Coins, Dumbbell, Inbox } from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/dashboard", label: "消息中心", icon: Inbox },
  { href: "/training", label: "Loop", icon: Dumbbell },
  { href: "/costs", label: "成本", icon: Coins },
] as const;

export function LoopTabs({ className }: { className?: string }) {
  const pathname = usePathname();
  return (
    <div className={cn("flex items-center gap-0.5 border-b border-line", className)}>
      {TABS.map((tab) => {
        const active = tab.href === "/dashboard"
          ? pathname === "/dashboard"
          : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        const Icon = tab.icon;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-[13px] transition-colors",
              active
                ? "border-accent font-medium text-ink"
                : "border-transparent text-ink-3 hover:border-line-strong hover:text-ink-2",
            )}
          >
            <Icon className={cn("h-3.5 w-3.5", active ? "text-accent" : "text-ink-3")} />
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
