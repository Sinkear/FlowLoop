"use client";

// Phase E 评测集页：一个 suite 就是一个版本。冻结前可加用例/改评分点，
// 冻结后服务端拒绝一切写入（改内容 = 开 v+1）。执行类端点（校验用例、
// 跑一轮训练）在 daemon 未配置 executor/judge 时返回 409，本页把原因
// 原样显示，而不是把按钮藏起来假装功能不存在。

import { useState } from "react";
import { Button, Empty, Field, PageBody, PageHeader, SectionCard, inputCls } from "@/components/ui";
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
import type { EvalCase, EvalSuite } from "@/lib/types";

const STATUS_TEXT: Record<string, string> = { draft: "草稿", frozen: "已冻结", retired: "已退役" };
const CASE_STATUS_TEXT: Record<string, string> = { draft: "未校验", validated: "已校验", rejected: "校验未过" };
const RUN_TEXT: Record<string, string> = { pass: "通过", fail: "不通过", error: "出错" };

function NewSuiteForm({ domainId }: { domainId: string }) {
  const [versionID, setVersionID] = useState("");
  const create = useCreateEvalSuite();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="钉住的工作流版本 id">
        <input
          className={inputCls}
          placeholder="blueprint version id"
          value={versionID}
          onChange={(e) => setVersionID(e.target.value)}
        />
      </Field>
      <Button
        disabled={!domainId || !versionID || create.isPending}
        onClick={() =>
          create.mutate(
            { domain_id: domainId, blueprint_version_id: versionID, source: "conversation" },
            { onSuccess: () => setVersionID("") },
          )
        }
      >
        新建评测集
      </Button>
      {create.isError && <p className="text-sm text-red-600">{(create.error as Error).message}</p>}
    </div>
  );
}

function NewCaseForm({ suite }: { suite: EvalSuite }) {
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [pointText, setPointText] = useState("");
  const [ruleRef, setRuleRef] = useState("rule:nonempty");
  const add = useAddEvalCase();
  const frozen = suite.status !== "draft";

  return (
    <div className="grid gap-3">
      {frozen && (
        <p className="text-sm text-amber-700">
          该评测集已冻结：内容不可再改。要调整请新建下一个版本（服务端也会拒绝写入）。
        </p>
      )}
      <Field label="用例标题">
        <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} disabled={frozen} />
      </Field>
      <Field label="问题描述（执行者唯一能看到的东西）">
        <textarea className={inputCls} rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} disabled={frozen} />
      </Field>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="评分点（mandatory functional）">
          <input className={inputCls} value={pointText} onChange={(e) => setPointText(e.target.value)} disabled={frozen} />
        </Field>
        <Field label="规则（闭集：rule:nonempty / contains= / absent= / regex=）">
          <input className={inputCls} value={ruleRef} onChange={(e) => setRuleRef(e.target.value)} disabled={frozen} />
        </Field>
        <Button
          disabled={frozen || !title || !prompt || !pointText || add.isPending}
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
              { onSuccess: () => { setTitle(""); setPrompt(""); setPointText(""); } },
            )
          }
        >
          加用例
        </Button>
      </div>
      {add.isError && <p className="text-sm text-red-600">{(add.error as Error).message}</p>}
    </div>
  );
}

function CaseList({ cases }: { cases: EvalCase[] }) {
  if (cases.length === 0) return <Empty>还没有用例。冻结要求至少一条已校验且带 mandatory functional 评分点的用例。</Empty>;
  return (
    <ul className="divide-y divide-zinc-200">
      {cases.map((c) => (
        <li key={c.id} className="py-3">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-medium">{c.title}</span>
            <span className="text-xs text-zinc-500">
              {CASE_STATUS_TEXT[c.status] ?? c.status}
              {c.smoke ? " · smoke" : ""}
              {c.holdout ? " · holdout" : ""}
            </span>
          </div>
          <p className="mt-1 line-clamp-2 text-sm text-zinc-600">{c.prompt}</p>
          <ul className="mt-2 space-y-1 text-sm">
            {c.points.map((p) => (
              <li key={p.id} className="text-zinc-700">
                <span className="text-xs uppercase tracking-wide text-zinc-400">{p.kind}</span> {p.text}
                <code className="ml-2 rounded bg-zinc-100 px-1 text-xs">{p.check_kind}:{p.check_ref}</code>
                {p.mandatory ? <span className="ml-2 text-xs text-red-600">mandatory</span> : null}
              </li>
            ))}
          </ul>
          {c.validation_json ? (
            <pre className="mt-2 max-h-32 overflow-auto rounded bg-zinc-50 p-2 text-xs text-zinc-600">{c.validation_json}</pre>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function ProposeForm({ suite }: { suite: EvalSuite }) {
  const [base, setBase] = useState(suite.blueprint_version_id);
  const propose = useProposeEvalPatch();
  return (
    <div className="grid gap-2">
      <p className="text-sm text-zinc-600">
        提案者只能交「闭枚举 op + 预期效果 + 重测计划」；平台做 V1–V6 与 V7 校验后落成草稿版本，发布仍归人。
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="基线版本 id（默认取套件所钉版本）">
          <input className={inputCls} value={base} onChange={(e) => setBase(e.target.value)} />
        </Field>
        <Button disabled={!base || propose.isPending} onClick={() => propose.mutate({ suiteId: suite.id, baseVersionId: base })}>
          让 agent 提案
        </Button>
      </div>
      {propose.isError && <p className="text-sm text-red-600">{(propose.error as Error).message}</p>}
      {propose.data && (
        <div className="rounded bg-zinc-50 p-3 text-sm">
          <p className="font-medium">已落成草稿版本 {propose.data.version_id.slice(0, 8)}</p>
          <p className="mt-1 text-zinc-600">预期效果：{propose.data.expected_effect}</p>
          <p className="mt-1 text-zinc-600">重测计划：{propose.data.retest_plan}</p>
        </div>
      )}
    </div>
  );
}

function SuiteDetail({ suiteId }: { suiteId: string }) {
  const { data, isLoading } = useEvalSuite(suiteId);
  const runs = useEvalRuns(suiteId);
  const freeze = useFreezeEvalSuite();
  if (isLoading || !data) return <p className="text-sm text-zinc-500">加载中…</p>;
  const { suite, cases } = data;

  return (
    <SectionCard
      title={`v${suite.version} · ${STATUS_TEXT[suite.status] ?? suite.status}`}
      action={
        suite.status === "draft" ? (
          <Button disabled={freeze.isPending} onClick={() => freeze.mutate(suite.id)}>
            冻结此版本
          </Button>
        ) : (
          <span className="text-xs text-zinc-500">content_hash {suite.content_hash.slice(0, 12)}…</span>
        )
      }
    >
      <div className="grid gap-6">
        {freeze.isError && <p className="text-sm text-red-600">{(freeze.error as Error).message}</p>}
        <CaseList cases={cases} />
        {suite.status === "draft" && <NewCaseForm suite={suite} />}
        {suite.status === "frozen" && <ProposeForm suite={suite} />}
        <div>
          <h3 className="mb-2 text-sm font-medium">运行记录</h3>
          {(runs.data ?? []).length === 0 ? (
            <p className="text-sm text-zinc-500">还没有运行。需要 daemon 配好执行器与 judge。</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-zinc-500">
                <tr>
                  <th className="py-1">用例</th>
                  <th>阶段</th>
                  <th>版本</th>
                  <th>结果</th>
                  <th>成本</th>
                </tr>
              </thead>
              <tbody>
                {(runs.data ?? []).map((r) => (
                  <tr key={r.id} className="border-t border-zinc-100">
                    <td className="py-1 font-mono text-xs">{r.case_id.slice(0, 8)}</td>
                    <td>{r.phase}</td>
                    <td className="font-mono text-xs">{r.blueprint_version_id.slice(0, 8)}</td>
                    <td>{RUN_TEXT[r.status] ?? r.status}</td>
                    <td>${r.cost_usd.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </SectionCard>
  );
}

export default function EvalSuitesPage() {
  const domains = useDomains();
  const [domainId, setDomainId] = useState("");
  const suites = useEvalSuites(domainId || undefined);
  const [selected, setSelected] = useState("");
  const training = useEvalTrainingStatus();

  return (
    <PageBody>
      <PageHeader title="评测集" desc="Phase E：冻结的用例集 + 配对比较；评分点无合成分数" />
      <SectionCard title="执行 / 判读 / 提案三方配置">
        <ul className="space-y-1 text-sm text-zinc-700">
          {(["executor", "judge", "proposer"] as const).map((role) => {
            const r = training.data?.[role];
            const label = role === "executor" ? "执行器" : role === "judge" ? "判读者" : "提案者";
            return (
              <li key={role}>
                <span className="font-medium">{label}</span>
                {r?.configured
                  ? ` 已配置（预算 $${r.budget_usd}）`
                  : ` 未配置 — ${r?.reason ?? "读取中…"}`}
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-xs text-zinc-500">
          三方身份必须分开：同一个 agent 既提案又判读会变成自评。缺任何一方时对应端点返回 409 并点名缺什么；读与编辑不受影响。
        </p>
      </SectionCard>
      <SectionCard title="评测集">
        <div className="grid gap-4">
          <Field label="项目">
            <select className={inputCls} value={domainId} onChange={(e) => { setDomainId(e.target.value); setSelected(""); }}>
              <option value="">选择项目</option>
              {(domains.data ?? []).map((d) => (
                <option key={d.id} value={d.id}>{d.name}（{d.acceptance_level || "hitl"}）</option>
              ))}
            </select>
          </Field>
          {domainId && <NewSuiteForm domainId={domainId} />}
          {(suites.data ?? []).length === 0 ? (
            <Empty>该项目还没有评测集。</Empty>
          ) : (
            <ul className="divide-y divide-zinc-200">
              {(suites.data ?? []).map((s) => (
                <li key={s.id} className="flex items-center justify-between py-2">
                  <button className="text-left" onClick={() => setSelected(s.id)}>
                    <span className="font-medium">v{s.version}</span>
                    <span className="ml-2 text-xs text-zinc-500">
                      {STATUS_TEXT[s.status] ?? s.status} · {s.case_count} 用例 · 钉 {s.blueprint_version_id.slice(0, 8)}
                    </span>
                  </button>
                  {selected === s.id && <span className="text-xs text-zinc-400">已选中</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </SectionCard>
      {selected && <SuiteDetail suiteId={selected} />}
    </PageBody>
  );
}
