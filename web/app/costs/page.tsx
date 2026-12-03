"use client";

// Loop 工作台 · 成本分页：按任务回答两个问题——「这个任务花了我多少钱」
// 和「上下文用满没有」。金额来自 runtime 的 usage_update（会话累计值按
// 任务去重汇总），上下文取该任务最满的一次会话。没有上报显示「未采集」，
// 不把缺数据伪装成 $0。图表是手写 CSS 条，不引入图表库。
import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowUpRight, Coins, Gauge } from "lucide-react";
import { LoopTabs } from "@/components/loop-tabs";
import { fmtMs, fmtUsd } from "@/components/training/format";
import {
  Badge,
  Empty,
  PageBody,
  PageHeader,
  SectionCard,
  Segmented,
  StatStrip,
  Toolbar,
} from "@/components/ui";
import { useDomains, useTaskUsage } from "@/lib/queries";
import { cn, relTime } from "@/lib/utils";
import type { TaskUsage } from "@/lib/types";

function compact(n: number) {
  if (!n) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function pct(v: number) {
  return `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%`;
}

function pctTone(v: number) {
  if (v >= 1) return "text-err";
  if (v >= 0.8) return "text-warn";
  return "text-accent";
}

export default function CostsPage() {
  const [days, setDays] = useState("30");
  const usage = useTaskUsage(Number(days));
  const domains = useDomains();
  const tasks = useMemo(() => usage.data?.tasks ?? [], [usage.data]);
  const domainName = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of domains.data ?? []) m.set(d.id, d.name);
    return m;
  }, [domains.data]);

  const measured = tasks.filter((t) => t.has_usage);
  const totalCost = measured.reduce((n, t) => n + t.cost_usd, 0);
  const maxCost = measured.reduce((n, t) => Math.max(n, t.cost_usd), 0);
  const mostExpensive = measured.find((t) => t.cost_usd === maxCost);
  const maxCtx = measured.filter((t) => t.context_size > 0).reduce((n, t) => Math.max(n, t.context_pct), 0);
  const fullest = measured.find((t) => t.context_size > 0 && t.context_pct === maxCtx);
  const avgCost = measured.length ? totalCost / measured.length : 0;

  return (
    <PageBody className="space-y-5">
      <PageHeader
        title="Loop 工作台"
        desc="成本：按任务看金额与上下文占用。金额是模型调用花费，上下文 used/size 是你离模型窗口还有多远。"
      />
      <LoopTabs />

      <StatStrip
        items={[
          { label: "总花费", value: fmtUsd(totalCost), hint: `${measured.length}/${tasks.length} 个任务有 usage 数据` },
          { label: "最贵任务", value: maxCost ? fmtUsd(maxCost) : "—", hint: mostExpensive?.goal_title || "还没有金额数据" },
          {
            label: "上下文最满",
            value: maxCtx ? pct(maxCtx) : "—",
            tone: maxCtx >= 1 ? "warn" : maxCtx ? "info" : "muted",
            hint: fullest ? `${fullest.goal_title} · ${compact(fullest.context_used)}/${compact(fullest.context_size)}` : "还没有上下文数据",
          },
          { label: "平均每任务", value: avgCost ? fmtUsd(avgCost) : "—", hint: measured.length ? `按 ${measured.length} 个有数据的任务` : "未采集，不是 $0" },
        ]}
      />

      <Toolbar>
        <Segmented
          value={days}
          onChange={setDays}
          options={[
            { value: "7", label: "7 天" },
            { value: "30", label: "30 天" },
            { value: "90", label: "90 天" },
            { value: "365", label: "1 年" },
          ]}
        />
        <span className="text-[11px] text-ink-3">按任务创建时间统计；会话累计成本已按任务去重。</span>
      </Toolbar>

      {usage.isLoading && !tasks.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1].map((i) => <div key={i} className="h-64 animate-pulse rounded-lg border border-line bg-surface-1" />)}
        </div>
      ) : usage.isError ? (
        <SectionCard title="成本">
          <div className="text-xs text-err">成本接口暂时不可用：{String(usage.error)}</div>
        </SectionCard>
      ) : (
        <>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <CostChart tasks={measured} />
            <ContextChart tasks={measured.filter((t) => t.context_size > 0)} />
          </div>

          <SectionCard title="按任务" count={tasks.length} bodyClassName="p-0" desc="金额为会话累计成本的去重汇总；上下文取最满的一次会话。">
            {!tasks.length ? (
              <div className="p-4">
                <Empty icon={<Coins className="h-5 w-5" />}>
                  最近 {days} 天还没有任务。跑一条任务后，这里会自动出现它的金额与上下文占用。
                </Empty>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-xs">
                  <thead className="border-b border-line text-[10px] uppercase tracking-wider text-ink-3">
                    <tr>
                      <th className="px-4 py-2 font-medium">任务</th>
                      <th className="px-2 py-2 font-medium">项目</th>
                      <th className="px-2 py-2 text-right font-medium">金额</th>
                      <th className="px-2 py-2 font-medium">上下文 used / size</th>
                      <th className="px-2 py-2 text-right font-medium">填充</th>
                      <th className="px-2 py-2 text-right font-medium">会话 / run</th>
                      <th className="px-2 py-2 text-right font-medium">耗时</th>
                      <th className="px-4 py-2 text-right font-medium">创建</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {tasks.map((t) => <UsageRow key={t.goal_id} t={t} domain={domainName.get(t.domain_id) || ""} />)}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          <p className="px-1 text-[11px] leading-relaxed text-ink-3">
            金额来自 runtime 上报的 usage_update：同一会话里 cost 是累计值，所以先按会话取最大再按任务求和，避免重复计费。
            「未采集」表示 runtime 没有上报 usage，不代表任务免费；上下文占用取该任务所有会话中最满的一次。
          </p>
        </>
      )}
    </PageBody>
  );
}

function CostChart({ tasks }: { tasks: TaskUsage[] }) {
  const rows = [...tasks].filter((t) => t.cost_usd > 0).sort((a, b) => b.cost_usd - a.cost_usd).slice(0, 9);
  const max = rows[0]?.cost_usd || 1;
  return (
    <SectionCard title="成本分布" desc="按任务金额排序，前 9 个。" bodyClassName="p-4">
      {!rows.length ? (
        <Empty icon={<Coins className="h-5 w-5" />}>
          还没有金额数据。等 runtime 上报 usage 后，这里会出现每一条任务的花费。
        </Empty>
      ) : (
        <div className="space-y-2.5">
          {rows.map((t) => (
            <div key={t.goal_id} className="grid grid-cols-[minmax(0,150px)_1fr_auto] items-center gap-2">
              <Link href={`/goals/${t.goal_id}`} className="truncate text-[11px] text-ink-2 hover:text-accent" title={t.goal_title}>
                {t.goal_title}
              </Link>
              <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full rounded-full bg-accent/80" style={{ width: `${Math.max(2, (t.cost_usd / max) * 100)}%` }} />
              </div>
              <span className="w-16 text-right font-mono text-[11px] tabular-nums text-ink">{fmtUsd(t.cost_usd)}</span>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

function ContextChart({ tasks }: { tasks: TaskUsage[] }) {
  const rows = [...tasks].sort((a, b) => b.context_pct - a.context_pct).slice(0, 9);
  return (
    <SectionCard title="上下文占用" desc="used / size，取每个任务最满的会话；≥80% 开始变黄。" bodyClassName="p-4">
      {!rows.length ? (
        <Empty icon={<Gauge className="h-5 w-5" />}>
          还没有上下文数据。任务跑出模型调用后，这里会显示窗口占用。
        </Empty>
      ) : (
        <div className="space-y-3">
          {rows.map((t) => (
            <div key={t.goal_id}>
              <div className="flex items-baseline justify-between gap-2">
                <Link href={`/goals/${t.goal_id}`} className="truncate text-[11px] text-ink-2 hover:text-accent" title={t.goal_title}>
                  {t.goal_title}
                </Link>
                <span className={cn("shrink-0 font-mono text-[11px] tabular-nums", pctTone(t.context_pct))}>
                  {pct(t.context_pct)}
                </span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2">
                <div
                  className={cn("h-full rounded-full", t.context_pct >= 1 ? "bg-err/80" : t.context_pct >= 0.8 ? "bg-warn/80" : "bg-accent/70")}
                  style={{ width: `${Math.max(2, Math.min(1, t.context_pct) * 100)}%` }}
                />
              </div>
              <p className="mt-0.5 font-mono text-[10px] tabular-nums text-ink-3">
                {compact(t.context_used)} / {compact(t.context_size)}
              </p>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

function UsageRow({ t, domain }: { t: TaskUsage; domain: string }) {
  return (
    <tr className="hover:bg-surface-2/30">
      <td className="max-w-[260px] px-4 py-2">
        <Link href={`/goals/${t.goal_id}`} className="block truncate font-medium text-ink hover:text-accent" title={t.goal_title}>
          {t.goal_title}
        </Link>
        <span className="mt-0.5 flex items-center gap-1 text-[10px] text-ink-3">
          <Badge status={t.status} />
          {t.execution_mode === "train" ? <span className="text-accent">迭代开</span> : null}
        </span>
      </td>
      <td className="px-2 py-2 text-ink-3">{domain || "—"}</td>
      <td className="px-2 py-2 text-right font-mono tabular-nums">
        {t.has_usage ? (
          <span className={t.cost_usd > 0 ? "text-ink" : "text-ink-3"}>{fmtUsd(t.cost_usd)}</span>
        ) : (
          <span className="text-ink-3" title="runtime 没有上报 usage，不代表免费">未采集</span>
        )}
      </td>
      <td className="px-2 py-2">
        {t.context_size > 0 ? (
          <span className="flex items-center gap-2">
            <span className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-2">
              <span
                className={cn("block h-full rounded-full", t.context_pct >= 1 ? "bg-err/80" : t.context_pct >= 0.8 ? "bg-warn/80" : "bg-accent/70")}
                style={{ width: `${Math.max(1, Math.min(1, t.context_pct) * 100)}%` }}
              />
            </span>
            <span className="font-mono text-[10px] tabular-nums text-ink-2">
              {compact(t.context_used)} / {compact(t.context_size)}
            </span>
          </span>
        ) : (
          <span className="text-ink-3">—</span>
        )}
      </td>
      <td className={cn("px-2 py-2 text-right font-mono tabular-nums", t.context_size > 0 ? pctTone(t.context_pct) : "text-ink-3")}>
        {t.context_size > 0 ? pct(t.context_pct) : "—"}
      </td>
      <td className="px-2 py-2 text-right font-mono tabular-nums text-ink-2">{t.sessions} / {t.run_count}</td>
      <td className="px-2 py-2 text-right font-mono tabular-nums text-ink-2">{t.duration_ms > 0 ? fmtMs(t.duration_ms) : "—"}</td>
      <td className="px-4 py-2 text-right text-ink-3">
        <span className="inline-flex items-center gap-1">
          {relTime(t.created_at)}
          <ArrowUpRight className="h-3 w-3" />
        </span>
      </td>
    </tr>
  );
}
