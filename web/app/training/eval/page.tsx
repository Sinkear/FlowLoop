"use client";

// Phase E 评测集页：一个 suite 就是一个版本。冻结前可加用例/改评分点，
// 冻结后服务端拒绝一切写入（改内容 = 开 v+1）。执行类端点（校验用例、
// 跑一轮训练）在 daemon 未配置 executor/judge 时返回 409，本页把原因
// 原样显示，而不是把按钮藏起来假装功能不存在。
//
// 版面：左「版本列表」右「版本详情」的主从结构。评测集天然是多版本对象，
// 上下堆叠会让「我在看哪个版本」和「还有哪些版本」抢同一块注意力。

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  ListChecks,
  Play,
  Plus,
  Snowflake,
  Sparkles,
} from "lucide-react";
import {
  Button,
  Empty,
  Field,
  PageBody,
  PageHeader,
  SectionCard,
  Skeleton,
  StatStrip,
  inputCls,
} from "@/components/ui";
import {
  useAddEvalCase,
  useCreateEvalSuite,
  useDomains,
  useEvalRuns,
  useEvalSuite,
  useEvalSuites,
  useEvalTrainingStatus,
  useFreezeEvalSuite,
  useProposeEvalPatch,
} from "@/lib/queries";
import { cn, relTime } from "@/lib/utils";
import type { EvalCase, EvalRun, EvalSuite } from "@/lib/types";

const SUITE_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "草稿", tone: "neutral" },
  frozen: { label: "已冻结", tone: "info" },
  retired: { label: "已退役", tone: "muted" },
};

const CASE_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "未校验", tone: "neutral" },
  validated: { label: "已校验", tone: "ok" },
  rejected: { label: "校验未过", tone: "bad" },
};

const RUN_STATUS: Record<string, { label: string; tone: Tone }> = {
  pass: { label: "通过", tone: "ok" },
  fail: { label: "不通过", tone: "bad" },
  error: { label: "出错", tone: "warn" },
};

type Tone = "neutral" | "muted" | "ok" | "info" | "warn" | "bad" | "accent";

const TONE_CLS: Record<Tone, string> = {
  neutral: "border-line bg-surface-2 text-ink-2",
  muted: "border-line bg-surface-2 text-ink-3",
  ok: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  info: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  warn: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  bad: "border-red-500/30 bg-red-500/10 text-red-300",
  accent: "border-accent/40 bg-accent/10 text-accent",
};

// 一处定义、全页复用：状态都走「圆角小标签 + 描边」，不再用裸文字当状态。
function Pill({
  tone = "neutral",
  mono,
  children,
  className,
}: {
  tone?: Tone;
  mono?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-4",
        mono && "font-mono",
        TONE_CLS[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

function StatusPill({
  map,
  status,
}: {
  map: Record<string, { label: string; tone: Tone }>;
  status: string;
}) {
  const s = map[status] ?? { label: status, tone: "muted" as Tone };
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p className="flex items-start gap-1.5 text-sm text-red-300">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 break-words">{(error as Error).message}</span>
    </p>
  );
}

function Mono({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-ink-2">
      {children}
    </code>
  );
}

function shortId(id: string) {
  return id ? `${id.slice(0, 8)}…` : "—";
}

// ── 新建版本 ──
function NewSuiteForm({ domainId }: { domainId: string }) {
  const [open, setOpen] = useState(false);
  const [versionID, setVersionID] = useState("");
  const [source, setSource] = useState<"conversation" | "history">("conversation");
  const create = useCreateEvalSuite();

  if (!open) {
    return (
      <Button variant="ghost" className="w-full justify-start gap-1.5 text-xs" onClick={() => setOpen(true)}>
        <Plus className="h-3.5 w-3.5" />
        新建版本
      </Button>
    );
  }

  return (
    <div className="grid gap-2.5 border-t border-line p-3">
      <p className="text-xs leading-relaxed text-ink-3">
        一个评测集就是一个不可变版本：钉住一个工作流版本，之后加用例、冻结，内容再也改不了；要改就再开一个版本。
      </p>
      <Field label="钉住的工作流版本 id">
        <input
          className={inputCls}
          placeholder="blueprint version id"
          value={versionID}
          onChange={(e) => setVersionID(e.target.value)}
        />
      </Field>
      <Field label="来源">
        <select
          className={inputCls}
          value={source}
          onChange={(e) => setSource(e.target.value as "conversation" | "history")}
        >
          <option value="conversation">对话式生成</option>
          <option value="history">历史任务反向生成</option>
        </select>
      </Field>
      <ErrorNote error={create.error} />
      <div className="flex items-center gap-2">
        <Button
          disabled={!domainId || !versionID || create.isPending}
          onClick={() =>
            create.mutate(
              { domain_id: domainId, blueprint_version_id: versionID, source },
              {
                onSuccess: () => {
                  setVersionID("");
                  setOpen(false);
                },
              },
            )
          }
        >
          新建评测集
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          取消
        </Button>
      </div>
    </div>
  );
}

// ── 新增用例 ──
function NewCaseForm({ suite, onDone }: { suite: EvalSuite; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [pointText, setPointText] = useState("");
  const [ruleRef, setRuleRef] = useState("rule:nonempty");
  const add = useAddEvalCase();

  return (
    <div className="grid gap-3 p-4">
      <p className="text-xs leading-relaxed text-ink-3">
        用例 = 问题描述（执行者唯一能看到的东西）+ 评分点（执行者看不到）。评分点先由确定性规则判；规则判不了的部分才交给 judge。
      </p>
      <Field label="用例标题">
        <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="问题描述" hint="执行者只拿到这段文字 + 附件，拿不到评分点（A7）。">
        <textarea className={inputCls} rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-[1fr_260px]">
        <Field label="评分点（mandatory functional）">
          <input className={inputCls} value={pointText} onChange={(e) => setPointText(e.target.value)} />
        </Field>
        <Field label="规则" hint="闭集：rule:nonempty / contains= / absent= / regex=">
          <input className={inputCls} value={ruleRef} onChange={(e) => setRuleRef(e.target.value)} />
        </Field>
      </div>
      <ErrorNote error={add.error} />
      <div className="flex items-center gap-2">
        <Button
          disabled={!title || !prompt || !pointText || add.isPending || suite.status !== "draft"}
          onClick={() =>
            add.mutate(
              {
                suiteId: suite.id,
                body: {
                  title,
                  prompt,
                  points: [
                    {
                      kind: "functional",
                      text: pointText,
                      mandatory: true,
                      check_kind: "rule",
                      check_ref: ruleRef,
                      evidence_hint: "产物",
                    },
                  ],
                },
              },
              { onSuccess: () => onDone() },
            )
          }
        >
          加用例
        </Button>
        <Button variant="ghost" onClick={onDone}>
          收起
        </Button>
      </div>
    </div>
  );
}

// ── 用例列表 ──
function CaseRow({ c }: { c: EvalCase }) {
  return (
    <div className="px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-ink">{c.title}</span>
        <StatusPill map={CASE_STATUS} status={c.status} />
        {c.smoke && <Pill tone="accent">smoke</Pill>}
        {c.holdout && <Pill tone="warn">holdout</Pill>}
        <span className="ml-auto font-mono text-[10px] text-ink-3">{shortId(c.id)}</span>
      </div>
      <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-ink-2">{c.prompt}</p>
      <ul className="mt-2.5 space-y-1.5">
        {c.points.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2 text-sm">
            <Pill tone="muted" mono>
              {p.kind}
            </Pill>
            <span className="min-w-0 text-ink-2">{p.text}</span>
            {p.check_ref ? (
              <Mono>
                {p.check_kind}:{p.check_ref}
              </Mono>
            ) : (
              <Pill tone="muted" mono>
                {p.check_kind}
              </Pill>
            )}
            {p.mandatory && (
              <span className="text-[11px] font-medium text-red-300" title="mandatory 点任一不通过则整轮不采纳">
                mandatory
              </span>
            )}
          </li>
        ))}
      </ul>
      {c.status === "rejected" && c.validation_json ? (
        <details className="group mt-2.5">
          <summary className="cursor-pointer select-none text-xs text-amber-300 hover:text-amber-200">
            查看双向校验结果（参考实现未过，或劣化变体也没挂）
          </summary>
          <pre className="mt-2 max-h-40 overflow-auto rounded-lg border border-line bg-surface-2 p-2.5 font-mono text-[11px] leading-relaxed text-ink-2">
            {c.validation_json}
          </pre>
        </details>
      ) : null}
    </div>
  );
}

// ── 提案 ──
function ProposeForm({ suite }: { suite: EvalSuite }) {
  const [base, setBase] = useState(suite.blueprint_version_id);
  const propose = useProposeEvalPatch();

  return (
    <div className="grid gap-3 p-4">
      <p className="text-sm leading-relaxed text-ink-2">
        提案者只能交「闭枚举 op + 预期效果 + 重测计划」；平台做 V1–V6 与 V7 校验后落成草稿版本，发布仍归人。
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[280px] flex-1">
          <Field label="基线版本 id" hint="默认取套件所钉版本；换基线会被 400 拒绝，因为评测集只对钉住的那个版本负责。">
            <input className={inputCls} value={base} onChange={(e) => setBase(e.target.value)} />
          </Field>
        </div>
        <Button disabled={!base || propose.isPending} onClick={() => propose.mutate({ suiteId: suite.id, baseVersionId: base })}>
          <Sparkles className="h-3.5 w-3.5" />
          让 agent 提案
        </Button>
      </div>
      <ErrorNote error={propose.error} />
      {propose.data && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
          <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            已落成草稿版本 <span className="font-mono text-[11px]">{shortId(propose.data.version_id)}</span>
          </p>
          <p className="mt-1.5 text-sm text-ink-2">预期效果：{propose.data.expected_effect}</p>
          <p className="mt-1 text-sm text-ink-2">重测计划：{propose.data.retest_plan}</p>
        </div>
      )}
    </div>
  );
}

// ── 运行记录 ──
function RunsTable({ runs, cases }: { runs: EvalRun[]; cases: EvalCase[] }) {
  const titleOf = (id: string) => cases.find((c) => c.id === id)?.title ?? shortId(id);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left font-mono text-[10px] uppercase tracking-[0.12em] text-ink-3">
            <th className="px-4 py-2 font-normal">用例</th>
            <th className="px-4 py-2 font-normal">阶段</th>
            <th className="px-4 py-2 font-normal">版本</th>
            <th className="px-4 py-2 font-normal">结果</th>
            <th className="px-4 py-2 text-right font-normal">成本</th>
            <th className="px-4 py-2 text-right font-normal">时间</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {runs.map((r) => (
            <tr key={r.id} className="transition-colors hover:bg-surface-2/50">
              <td className="px-4 py-2.5 text-ink-2">{titleOf(r.case_id)}</td>
              <td className="px-4 py-2.5">
                <Pill tone={r.phase === "smoke" ? "warn" : "neutral"} mono>
                  {r.phase}
                </Pill>
              </td>
              <td className="px-4 py-2.5 font-mono text-[11px] text-ink-3">{shortId(r.blueprint_version_id)}</td>
              <td className="px-4 py-2.5">
                <StatusPill map={RUN_STATUS} status={r.status} />
              </td>
              <td className="px-4 py-2.5 text-right font-mono text-[11px] text-ink-3">${r.cost_usd.toFixed(2)}</td>
              <td className="px-4 py-2.5 text-right font-mono text-[11px] text-ink-3">
                {new Date(r.created_at).toLocaleTimeString("zh-CN", { hour12: false })}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── 版本详情 ──
function SuiteDetail({ suiteId }: { suiteId: string }) {
  const { data, isLoading } = useEvalSuite(suiteId);
  const runs = useEvalRuns(suiteId);
  const freeze = useFreezeEvalSuite();
  const [adding, setAdding] = useState(false);
  const frozen = data?.suite.status !== "draft";

  if (isLoading || !data) {
    return (
      <SectionCard title="版本详情">
        <div className="grid gap-3 p-4">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-3/4" />
        </div>
      </SectionCard>
    );
  }

  // 服务端契约是数组，但旧 daemon / 代理出错时会回一个对象；这里不信任形状。
  const { suite } = data;
  const cases = Array.isArray(data.cases) ? data.cases : [];
  const runList = Array.isArray(runs.data) ? runs.data : [];

  return (
    <div className="grid gap-5">
      <SectionCard
        title={`v${suite.version} · 评测集`}
        action={
          suite.status === "draft" ? (
            <Button disabled={freeze.isPending} onClick={() => freeze.mutate(suite.id)} className="gap-1.5">
              <Snowflake className="h-3.5 w-3.5" />
              冻结此版本
            </Button>
          ) : (
            <Pill tone="info">
              <Snowflake className="h-3 w-3" />
              已冻结 · 内容不可再改
            </Pill>
          )
        }
      >
        <div className="grid gap-4 p-4">
          <div className="grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2">
            <div className="flex items-center gap-2">
              <span className="w-20 shrink-0 text-xs text-ink-3">来源</span>
              <span className="text-ink-2">{suite.source === "history" ? "历史任务反向生成" : "对话式生成"}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-20 shrink-0 text-xs text-ink-3">钉住版本</span>
              <Mono>{suite.blueprint_version_id}</Mono>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-20 shrink-0 text-xs text-ink-3">内容指纹</span>
              {suite.content_hash ? <Mono>{suite.content_hash.slice(0, 12)}…</Mono> : <span className="text-ink-3">冻结时计算</span>}
            </div>
            <div className="flex items-center gap-2">
              <span className="w-20 shrink-0 text-xs text-ink-3">用例</span>
              <span className="text-ink-2">{suite.case_count} 条</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-20 shrink-0 text-xs text-ink-3">创建</span>
              <span className="text-ink-2">{relTime(suite.created_at)}</span>
            </div>
          </div>
          <p className="border-t border-line pt-3 text-xs leading-relaxed text-ink-3">
            冻结后跨版本分数不可比：每次改内容都开新的 v+1，历史运行记录留在旧版本上。
          </p>
          <ErrorNote error={freeze.error} />
        </div>
      </SectionCard>

      <SectionCard
        title="用例"
        count={cases.length}
        action={
          !frozen ? (
            <Button variant="outline" onClick={() => setAdding((v) => !v)} className="gap-1.5">
              <Plus className="h-3.5 w-3.5" />
              新增用例
            </Button>
          ) : (
            <span className="text-xs text-ink-3">要改用例请新建下一个版本</span>
          )
        }
        desc={frozen ? undefined : "至少一条已校验、且带 mandatory functional 评分点的用例才能冻结"}
      >
        {adding && !frozen && <NewCaseForm suite={suite} onDone={() => setAdding(false)} />}
        {cases.length === 0 ? (
          <Empty icon={<ListChecks className="h-5 w-5" />}>
            还没有用例。冻结要求至少一条已校验、且带 mandatory functional 评分点的用例——校验是双向的：参考实现必须过，劣化变体必须挂。
          </Empty>
        ) : (
          <div className="divide-y divide-line">
            {cases.map((c) => (
              <CaseRow key={c.id} c={c} />
            ))}
          </div>
        )}
      </SectionCard>

      {suite.status === "frozen" && (
        <SectionCard title="提案" desc="agent 只提案，发布仍归人">
          <ProposeForm suite={suite} />
        </SectionCard>
      )}

      <SectionCard title="运行记录" count={runList.length} desc="smoke 只淘汰不排名，淘汰的候选不产生全量行">
        {runs.isLoading ? (
          <div className="grid gap-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        ) : runList.length === 0 ? (
          <Empty icon={<Play className="h-5 w-5" />}>
            还没有运行记录。需要 daemon 在 app_settings 里配好执行器与判读者，训练轮才会真正跑起来。
          </Empty>
        ) : (
          <RunsTable runs={runList} cases={cases} />
        )}
      </SectionCard>
    </div>
  );
}

// ── 训练配置 ──
function TrainingConfigCard() {
  const training = useEvalTrainingStatus();
  const unavailable = training.isError ? "状态接口不可用：daemon 可能还是旧版本（缺 /eval/training）" : "读取中…";
  const roles = [
    { key: "executor", label: "执行器", hint: "真跑用例，预算硬上限" },
    { key: "judge", label: "判读者", hint: "只看任务 + 产物 + rubric" },
    { key: "proposer", label: "提案者", hint: "只看工作流与失败用例标题" },
  ] as const;

  const rows = training.data;
  const known = !!rows;
  const ready = roles.filter((r) => rows?.[r.key]?.configured).length;

  return (
    <SectionCard
      title="训练配置"
      action={<Pill tone={!known ? "muted" : ready === 3 ? "ok" : "warn"} mono>{known ? `${ready}/3 就绪` : "—"}</Pill>}
    >
      <div className="grid gap-px bg-line sm:grid-cols-3">
        {roles.map((role) => {
          const r = rows?.[role.key];
          const configured = !!r?.configured;
          return (
            <div key={role.key} className="bg-surface-1 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-ink">{role.label}</span>
                <Pill tone={configured ? "ok" : "warn"}>{configured ? "已配置" : "未配置"}</Pill>
              </div>
              <p className="mt-1 text-xs text-ink-3">{role.hint}</p>
              {configured ? (
                <p className="mt-2 font-mono text-[11px] text-ink-3">
                  预算 ${r.budget_usd.toFixed(2)}
                  {"timeout_seconds" in r && r.timeout_seconds ? ` · 超时 ${r.timeout_seconds}s` : ""}
                </p>
              ) : (
                <p className="mt-2 break-words text-xs leading-relaxed text-amber-300">{r?.reason || unavailable}</p>
              )}
            </div>
          );
        })}
      </div>
      <p className="border-t border-line px-4 py-3 text-xs leading-relaxed text-ink-3">
        三方身份必须分开：同一个 agent 既提案又判读会变成自评。缺任何一方时对应端点返回 409 并点名缺哪个键；读与编辑不受影响。
      </p>
    </SectionCard>
  );
}

export function EvalSuitesPanel({
  embedded = false,
  domainId: externalDomainId,
  onDomainChange,
}: {
  embedded?: boolean;
  domainId?: string;
  onDomainChange?: (id: string) => void;
}) {
  const domains = useDomains();
  const [localDomainId, setLocalDomainId] = useState("");
  const domainId = externalDomainId !== undefined ? externalDomainId : localDomainId;
  const chooseDomain = (id: string) => {
    if (externalDomainId !== undefined) onDomainChange?.(id);
    else setLocalDomainId(id);
    setSelected("");
  };
  const suites = useEvalSuites(domainId || undefined);
  const [selected, setSelected] = useState("");
  const training = useEvalTrainingStatus();

  const list = useMemo(() => suites.data ?? [], [suites.data]);
  const frozenCount = list.filter((s) => s.status === "frozen").length;
  const caseTotal = list.reduce((n, s) => n + s.case_count, 0);
  const configured = ["executor", "judge", "proposer"].filter((k) => training.data?.[k as "executor" | "judge" | "proposer"]?.configured).length;
  const trainingKnown = !!training.data;

  // 换项目/首次加载后自动选中第一个版本，避免右侧长期空着。
  useEffect(() => {
    if (list.length && !list.some((s) => s.id === selected)) setSelected(list[0].id);
    if (!list.length && selected) setSelected("");
  }, [list, selected]);
  // 外部项目切换时清空选中，避免右侧停在上一个项目的版本上。
  useEffect(() => { setSelected(""); }, [domainId]);

  return (
    <PageBody className={embedded ? "max-w-none space-y-5 px-0 py-0" : "space-y-5"}>
      {embedded ? null : (
      <PageHeader
        title="评测集"
        desc="冻结的用例集 + 配对比较。评分点只给 pass / fail / unknown，没有合成分数；一个版本一个内容指纹。"
        action={
          <select
            className={cn(inputCls, "h-9 w-60 cursor-pointer")}
            value={domainId}
            onChange={(e) => chooseDomain(e.target.value)}
          >
            <option value="">选择项目…</option>
            {(domains.data ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}（{d.acceptance_level || "hitl"}）
              </option>
            ))}
          </select>
        }
      />
      )}

      {domainId ? (
      <StatStrip
        items={[
          {
            label: "评测集版本",
            value: list.length,
            hint: list.length ? `${frozenCount} 个已冻结` : domainId ? "该项目还没有评测集" : "先选一个项目",
          },
          { label: "已冻结", value: frozenCount, tone: frozenCount ? "info" : "muted", hint: "冻结后不可改，改内容 = 开新版本" },
          { label: "用例合计", value: caseTotal, hint: "跨版本累加，含草稿版" },
          {
            label: "训练配置",
            value: trainingKnown ? `${configured}/3` : "—",
            tone: !trainingKnown ? "muted" : configured === 3 ? "ok" : "warn",
            hint: !trainingKnown ? "状态接口不可用" : configured === 3 ? "三方就绪" : "缺一方时执行类端点 409",
          },
        ]}
      />
      ) : null}

      {!domainId ? (
        <SectionCard title="评测集">
          <Empty icon={<FlaskConical className="h-5 w-5" />}>
            先选一个项目。评测集属于项目：它钉住该项目的一个工作流版本，用例与评分点都在项目级复用。
          </Empty>
        </SectionCard>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
          <SectionCard title="版本" count={list.length} bodyClassName="p-0">
            {suites.isLoading ? (
              <div className="grid gap-2 p-3">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-14 w-full" />
                ))}
              </div>
            ) : list.length === 0 ? (
              <Empty icon={<FlaskConical className="h-5 w-5" />}>
                该项目还没有评测集。新建一个版本，钉住一个工作流版本后开始加用例。
              </Empty>
            ) : (
              <div>
                {list.map((s) => {
                  const active = s.id === selected;
                  return (
                    <button
                      key={s.id}
                      onClick={() => setSelected(s.id)}
                      className={cn(
                        "flex w-full items-start gap-3 border-l-2 px-3.5 py-3 text-left transition-colors",
                        active
                          ? "border-accent bg-surface-2"
                          : "border-transparent hover:border-line-strong hover:bg-surface-2/60",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex h-7 min-w-[42px] items-center justify-center rounded-md border font-mono text-xs",
                          active ? "border-accent/40 bg-accent/10 text-accent" : "border-line bg-surface-2 text-ink-2",
                        )}
                      >
                        v{s.version}
                      </span>
                      <span className="min-w-0 flex-1 space-y-1">
                        <span className="flex items-center gap-1.5">
                          <StatusPill map={SUITE_STATUS} status={s.status} />
                          <span className="font-mono text-[10px] text-ink-3">{s.case_count} 用例</span>
                        </span>
                        <span className="block truncate font-mono text-[10px] text-ink-3">
                          钉 {shortId(s.blueprint_version_id)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <div className="border-t border-line p-2">
              <NewSuiteForm domainId={domainId} />
            </div>
          </SectionCard>

          {selected ? (
            <SuiteDetail key={selected} suiteId={selected} />
          ) : list.length > 0 ? (
            <SectionCard title="版本详情">
              <Empty icon={<FlaskConical className="h-5 w-5" />}>
                从左侧选择一个版本，查看它的用例、评分点与运行记录。
              </Empty>
            </SectionCard>
          ) : null}
        </div>
      )}

      <TrainingConfigCard />
    </PageBody>
  );
}

export default function EvalSuitesPage() {
  return <EvalSuitesPanel />;
}