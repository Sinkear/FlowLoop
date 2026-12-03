"use client";

// Loop 工作台 · 训练分页：把「评测集 → 发起任务 → 执行进度 → 迭代发现 →
// 采纳 → 下一轮」六个阶段压进一张任务卡。数据来自 /training/lifecycle，
// 阶段值全部由后端 join 好，前端只负责呈现与跳转。
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Dumbbell,
  FlaskConical,
  Plus,
  Search,
} from "lucide-react";
import { LoopTabs } from "@/components/loop-tabs";
import { useCreateDialog } from "@/components/create/create-dialog";
import { fmtMs, fmtSpeedup } from "@/components/training/format";
import {
  Badge,
  Empty,
  PageBody,
  PageHeader,
  SectionCard,
  StatStrip,
  STATUS_LABEL,
  Toolbar,
  inputCls,
} from "@/components/ui";
import { useDomains, useTrainingLifecycle } from "@/lib/queries";
import { cn, relTime } from "@/lib/utils";
import type { TrainingLoop } from "@/lib/types";
import { EvalSuitesPanel } from "./eval/page";

const STEPS = ["评测集", "发起任务", "执行进度", "迭代发现", "采纳", "下一轮"];

const PROPOSAL_LABEL: Record<string, string> = {
  pending: "待拍板",
  approved: "已采纳",
  rejected: "已驳回",
};
const PATCH_LABEL: Record<string, string> = {
  none: "未评估",
  smoke: "冒烟评估",
  full: "全量评估",
  admitted: "已准入",
  rejected: "未准入",
};

type Tone = "default" | "muted" | "accent" | "warn" | "err";
type Stage = { label: string; value: string; hint: string; tone?: Tone };

const TONE_CLS: Record<Tone, string> = {
  default: "text-ink",
  muted: "text-ink-3",
  accent: "text-accent",
  warn: "text-warn",
  err: "text-err",
};

function shortId(id: string) {
  return id ? id.slice(0, 8) : "";
}

function sessionStage(loop: TrainingLoop): Stage {
  const s = loop.session;
  if (!s) {
    return loop.goal_status === "active"
      ? { label: "执行进度", value: "执行中", hint: "任务结束后自动进入分析" }
      : { label: "执行进度", value: STATUS_LABEL[loop.goal_status] ?? loop.goal_status, hint: "激活任务后开始采集" };
  }
  if (s.status === "waiting") return { label: "执行进度", value: "等待执行", hint: "任务终态后自动分析工作流" };
  if (s.status === "analyzing") return { label: "执行进度", value: "分析中", hint: "正在抽取图谱与瓶颈", tone: "accent" };
  if (s.status === "failed") return { label: "执行进度", value: "分析失败", hint: s.error || "打开详情重跑", tone: "err" };
  if (s.status === "skipped") return { label: "执行进度", value: "已跳过", hint: "未采集到足够轨迹", tone: "muted" };
  return {
    label: "执行进度",
    value: s.node_count ? `${s.node_count} 节点` : "已分析",
    hint: `${s.critical_path_ms ? fmtMs(s.critical_path_ms) : "—"} 关键路径 · ${s.parallel_speedup > 1 ? fmtSpeedup(s.parallel_speedup) : "无并行"}`,
    tone: "accent",
  };
}

function findingsStage(loop: TrainingLoop): Stage {
  const s = loop.session;
  if (!s) return { label: "迭代发现", value: "—", hint: "等待任务执行", tone: "muted" };
  if (s.status === "analyzing") return { label: "迭代发现", value: "分析中", hint: "发现随分析产出", tone: "accent" };
  if (!s.finding_count) return { label: "迭代发现", value: "—", hint: s.status === "ready" ? "本轮没有发现" : "尚未分析", tone: "muted" };
  return {
    label: "迭代发现",
    value: `${s.finding_count} 条`,
    hint: s.top_title || s.top_category || "打开详情看全部发现",
  };
}

function adoptionStage(loop: TrainingLoop): Stage {
  const p = loop.proposal;
  if (p) {
    if (p.status === "pending") return { label: "采纳", value: "待拍板", hint: p.title || "提案等你决定", tone: "warn" };
    if (p.status === "approved") {
      return { label: "采纳", value: "已采纳", hint: p.applied_version_id ? `应用 ${shortId(p.applied_version_id)}` : "已发布新版本", tone: "accent" };
    }
    return { label: "采纳", value: "已驳回", hint: p.title || "本轮不改工作流", tone: "muted" };
  }
  const ev = loop.eval_round;
  if (ev && ev.patch_status !== "none") {
    const tone: Tone = ev.patch_status === "admitted" ? "accent" : ev.patch_status === "rejected" ? "err" : "default";
    return { label: "采纳", value: PATCH_LABEL[ev.patch_status] ?? ev.patch_status, hint: `${ev.smoke_passed}/${ev.smoke_cases} 冒烟 · 配对 +${ev.pairs_wins}/-${ev.pairs_losses}`, tone };
  }
  return { label: "采纳", value: "暂无提案", hint: "看完发现可生成提案", tone: "muted" };
}

function nextStage(loop: TrainingLoop): Stage {
  if (loop.next_goal) {
    return {
      label: "下一轮",
      value: `第 ${loop.round_no + 1} 轮`,
      hint: `已生成 · ${STATUS_LABEL[loop.next_goal.status] ?? loop.next_goal.status}`,
      tone: "accent",
    };
  }
  if (loop.proposal?.status === "approved") {
    return { label: "下一轮", value: "待发起", hint: "从提案页启动下一轮", tone: "warn" };
  }
  return { label: "下一轮", value: "—", hint: "采纳后自动带出版本", tone: "muted" };
}

function loopStages(loop: TrainingLoop): Stage[] {
  const suiteStage: Stage = !loop.suite
    ? { label: "评测集", value: "未创建", hint: loop.blueprint_id ? "为这个工作流建评测集" : "任务没有固定工作流", tone: "muted" }
    : loop.suite.status === "frozen"
      ? { label: "评测集", value: `v${loop.suite.version} 已冻结`, hint: `${loop.suite.case_count} 个用例`, tone: "accent" }
      : { label: "评测集", value: `v${loop.suite.version} 草稿`, hint: `${loop.suite.case_count} 个用例 · 待冻结`, tone: "warn" };
  return [
    suiteStage,
    {
      label: "发起任务",
      value: `第 ${loop.round_no} 轮`,
      hint: loop.blueprint_id ? `${loop.blueprint_name || "工作流"} v${loop.blueprint_version}` : "自动拆解",
    },
    sessionStage(loop),
    findingsStage(loop),
    adoptionStage(loop),
    nextStage(loop),
  ];
}

export default function TrainingPage() {
  const { open } = useCreateDialog();
  const domains = useDomains();
  const [domainId, setDomainId] = useState("");
  const [days, setDays] = useState(90);
  const [view, setView] = useState<"loop" | "eval">("loop");
  const [q, setQ] = useState("");
  const lifecycle = useTrainingLifecycle(domainId, days);

  const loops = useMemo(() => lifecycle.data?.loops ?? [], [lifecycle.data]);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return loops;
    return loops.filter((l) =>
      `${l.goal_title} ${l.blueprint_name}`.toLowerCase().includes(needle),
    );
  }, [loops, q]);

  const active = loops.filter((l) => l.goal_status === "active" || l.session?.status === "waiting" || l.session?.status === "analyzing").length;
  const pending = loops.filter((l) => l.proposal?.status === "pending").length;
  const advanced = loops.filter((l) => !!l.next_goal).length;
  const maxRound = loops.reduce((n, l) => Math.max(n, l.round_no), 0);

  const openEval = () => {
    setView("eval");
    if (!domainId) setDomainId(domains.data?.[0]?.id ?? "");
  };

  return (
    <PageBody className="space-y-5">
      <PageHeader
        title="Loop 工作台"
        desc="训练：一条任务从评测集到下一轮的全程。看每轮卡在哪一步，再决定继续、采纳还是换工作流。"
        action={
          <button
            type="button"
            onClick={() => open("task")}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-medium text-accent-ink hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" />
            新建训练任务
          </button>
        }
      />
      <LoopTabs />

      <StatStrip
        items={[
          { label: "训练任务", value: loops.length, hint: `最近 ${days} 天 · 最多第 ${maxRound || 0} 轮` },
          { label: "执行中", value: active, tone: active ? "info" : "muted", hint: active ? "含等待分析与分析中" : "没有在跑的任务" },
          { label: "待拍板", value: pending, tone: pending ? "warn" : "muted", hint: pending ? "提案等你采纳或驳回" : "没有待决提案" },
          { label: "已进下一轮", value: advanced, tone: advanced ? "ok" : "muted", hint: "采纳后带出新版本 + 新任务" },
        ]}
      />

      <Toolbar>
        <select
          className={cn(inputCls, "h-8 w-48 cursor-pointer text-xs")}
          value={domainId}
          onChange={(e) => setDomainId(e.target.value)}
        >
          <option value="">全部项目</option>
          {(domains.data ?? []).map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
        {view === "loop" ? (
          <select
            className={cn(inputCls, "h-8 w-28 cursor-pointer text-xs")}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value={7}>最近 7 天</option>
            <option value={30}>最近 30 天</option>
            <option value={90}>最近 90 天</option>
            <option value={365}>最近 1 年</option>
          </select>
        ) : null}
        {view === "loop" ? (
          <label className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
            <input
              className={cn(inputCls, "h-8 w-56 pl-7 text-xs")}
              placeholder="搜任务或工作流…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
        ) : null}
        <span className="ml-auto text-[11px] text-ink-3">
          {view === "loop" ? `${filtered.length} 条任务` : "评测集属于项目，先选项目再建版本"}
        </span>
      </Toolbar>

      {view === "eval" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button
              type="button"
              onClick={() => setView("loop")}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[11px] text-ink-2 hover:border-accent/50 hover:text-accent"
            >
              <ArrowLeft className="h-3 w-3" />
              返回训练闭环
            </button>
            <span className="text-[11px] text-ink-3">
              评测集是训练闭环的第 1 步：先冻结判据，后面的轮次才有比较基准。
            </span>
          </div>
          <EvalSuitesPanel embedded domainId={domainId} onDomainChange={setDomainId} />
        </div>
      ) : (
        <SectionCard
          title="训练闭环"
          count={filtered.length}
          desc="每列就是一轮里的一步。点任务名或迭代详情进入下一步操作。"
          bodyClassName="p-0"
          action={
            <button type="button" onClick={openEval} className="inline-flex items-center gap-1 text-xs text-ink-3 hover:text-accent">
              <FlaskConical className="h-3.5 w-3.5" />
              评测集
            </button>
          }
        >
          <div className="flex flex-wrap items-center gap-x-1 gap-y-1 border-b border-line px-4 py-2.5 text-[11px] text-ink-3">
            {STEPS.map((step, i) => (
              <span key={step} className="inline-flex items-center gap-1">
                <span className={cn("font-mono", i === 0 ? "text-accent" : "")}>{i + 1}</span>
                {step}
                {i < STEPS.length - 1 ? <ArrowRight className="h-3 w-3 text-ink-3/60" /> : null}
              </span>
            ))}
          </div>

          {lifecycle.isLoading && !loops.length ? (
            <div className="space-y-3 p-4">
              {[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-md bg-surface-2" />)}
            </div>
          ) : lifecycle.isError ? (
            <div className="p-4 text-xs text-err">
              训练闭环暂时不可用：{String(lifecycle.error)}
            </div>
          ) : !filtered.length ? (
            <div className="p-4">
              <Empty icon={<Dumbbell className="h-5 w-5" />}>
                {q ? "没有匹配的任务，换个关键词。" : "还没有训练任务。先给工作流冻结一个评测集，再新建任务并打开「执行后迭代」。"}
              </Empty>
              {!q ? (
                <div className="mt-3 flex justify-center gap-2">
                  <button type="button" onClick={openEval} className="rounded-md border border-line px-3 py-1.5 text-xs text-ink-2 hover:border-accent/50 hover:text-accent">
                    打开评测集
                  </button>
                  <button type="button" onClick={() => open("task")} className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:brightness-110">
                    新建训练任务
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="divide-y divide-line">
              {filtered.map((loop) => <LoopRow key={loop.goal_id} loop={loop} />)}
            </div>
          )}
        </SectionCard>
      )}
    </PageBody>
  );
}

function LoopRow({ loop }: { loop: TrainingLoop }) {
  const stages = loopStages(loop);
  const detailHref = loop.session ? `/training/${loop.session.id}` : `/goals/${loop.goal_id}`;
  return (
    <div className="px-4 py-3.5 transition-colors hover:bg-surface-2/30">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-ink-3">R{loop.round_no}</span>
            <Badge status={loop.goal_status} />
            {loop.execution_mode === "train" ? (
              <span className="rounded border border-accent/25 bg-accent/[0.06] px-1.5 py-0.5 text-[10px] text-accent">迭代开</span>
            ) : null}
          </div>
          <Link href={detailHref} className="mt-1 block truncate text-sm font-medium text-ink hover:text-accent">
            {loop.goal_title}
          </Link>
          <p className="mt-0.5 truncate text-[11px] text-ink-3">
            {loop.blueprint_id ? `${loop.blueprint_name || "工作流"} · v${loop.blueprint_version}` : "自动拆解"}
            {" · "}
            {relTime(loop.created_at)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link
            href={`/goals/${loop.goal_id}`}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[11px] text-ink-2 hover:border-accent/50 hover:text-accent"
          >
            任务
            <ArrowUpRight className="h-3 w-3" />
          </Link>
          {loop.session ? (
            <Link
              href={`/training/${loop.session.id}`}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[11px] text-ink-2 hover:border-accent/50 hover:text-accent"
            >
              迭代详情
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          ) : null}
          {loop.proposal?.status === "pending" && loop.blueprint_id ? (
            <Link
              href={`/workflows/${loop.blueprint_id}`}
              className="inline-flex h-7 items-center rounded-md border border-line px-2 text-[11px] text-warn hover:border-warn/50"
            >
              去拍板
            </Link>
          ) : null}
          {loop.next_goal ? (
            <Link
              href={`/goals/${loop.next_goal.id}`}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-accent/30 bg-accent/[0.06] px-2 text-[11px] text-accent hover:bg-accent/[0.12]"
            >
              下一轮
              <ArrowRight className="h-3 w-3" />
            </Link>
          ) : null}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {stages.map((stage, i) => (
          <div key={stage.label} className="rounded-md border border-line bg-surface-2/30 px-2.5 py-2">
            <p className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-ink-3">
              <span className="font-mono text-ink-3/70">{i + 1}</span>
              {stage.label}
            </p>
            <p className={cn("mt-1 truncate font-mono text-[12px] font-medium tabular-nums", TONE_CLS[stage.tone ?? "default"])}>
              {stage.value}
            </p>
            <p className="mt-0.5 truncate text-[10px] text-ink-3" title={stage.hint}>{stage.hint}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
