"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, Workflow } from "lucide-react";
import { Button, Dialog, Field, inputCls } from "@/components/ui";
import { useApplyWorkflowTemplate, useSquads, useTemplate } from "@/lib/queries";
import type { ApplyWorkflowResult, TplWorkflowSpec } from "@/lib/types";

// 工作流模板 apply 弹窗（SPEC §9）：
// 模板里的 assignee 是成员名占位（agent:<name>），apply 时解析成真实 agent id，
// 归属小队只能是目标小队（D1）；默认建草稿并发布 v1，失败时保留草稿。
export function WorkflowTemplateDialog({
  initialId,
  onClose,
}: {
  initialId: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const detail = useTemplate("workflow", initialId, true);
  const { data: squads, isLoading: squadsLoading } = useSquads();
  const apply = useApplyWorkflowTemplate();

  const spec = useMemo(
    () => (detail.data?.spec as TplWorkflowSpec | undefined) ?? null,
    [detail.data]
  );

  const [squadId, setSquadId] = useState("");
  const [name, setName] = useState("");
  const [publish, setPublish] = useState(true);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<ApplyWorkflowResult | null>(null);

  // 模板名作为副本默认名（用户可以改）。
  useEffect(() => {
    if (detail.data) setName((prev) => prev || detail.data!.name);
  }, [detail.data]);

  // 默认归属：spec.squad 同名的小队；没有就取第一支。
  useEffect(() => {
    if (squadId || !squads?.length) return;
    const wanted = spec?.squad?.trim();
    const match = wanted ? squads.find((s) => s.name === wanted) : undefined;
    setSquadId((match ?? squads[0]).id);
  }, [squads, spec, squadId]);

  const summary = useMemo(() => {
    const g = spec?.graph;
    if (!g) return [] as string[];
    const nodes = g.nodes ?? [];
    const edges = g.edges ?? [];
    const tasks = nodes.filter((n) => n.type === "task");
    const seats = new Set(tasks.map((n) => n.task?.assignee).filter(Boolean));
    return [
      `${nodes.length} 个节点`,
      `${edges.length} 条边`,
      `${tasks.length} 个执行节点`,
      `${seats.size} 个执行席位`,
    ];
  }, [spec]);

  const busy = apply.isPending;
  const canApply = !!squadId && !busy && !result;

  async function run() {
    setErr("");
    try {
      const out = await apply.mutateAsync({
        id: initialId,
        body: { squad_id: squadId, name: name.trim() || undefined, publish },
      });
      setResult(out);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  if (result) {
    const bp = result.blueprint;
    return (
      <Dialog
        title="工作流已应用"
        onClose={onClose}
        size="narrow"
        footer={
          <div className="flex justify-end gap-2">
            {bp && (
              <Button
                variant="outline"
                onClick={() => {
                  onClose();
                  router.push(`/workflows/${bp.id}`);
                }}
              >
                打开工作流
              </Button>
            )}
            <Button onClick={onClose}>关闭</Button>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
            <p className="text-sm leading-relaxed text-ink-2">
              「{bp?.name || name}」v{result.version?.version ?? 1} 已
              {result.published ? "发布" : "存为草稿（未发布）"}，归属小队
              {squads?.find((s) => s.id === bp?.squad_id)?.name ?? "已选定"}。
            </p>
          </div>
          <p className="text-xs leading-relaxed text-ink-3">
            模板里的成员名占位已改写成真实 Agent id；之后只能在归属小队内派发。
          </p>
          {!!result.warnings?.length && (
            <div className="rounded-lg border border-warn/30 bg-warn/[0.06] px-3 py-2">
              {result.warnings.map((w) => (
                <p key={w} className="flex gap-1.5 text-xs leading-relaxed text-ink-2">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-warn" />
                  {w}
                </p>
              ))}
            </div>
          )}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      title="应用工作流实践"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button onClick={run} disabled={!canApply}>
            {busy ? (
              <>
                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                应用中…
              </>
            ) : publish ? (
              "创建并发布"
            ) : (
              "创建草稿"
            )}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-line bg-surface-2/40 px-3 py-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-surface-1 text-ink-3">
            <Workflow className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink">{detail.data?.name ?? initialId}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-ink-3">
              {detail.data?.description || "（暂无描述）"}
            </p>
            <p className="mt-1 font-mono text-[10px] text-ink-3">
              {detail.data?.id} · v{detail.data?.version}
            </p>
          </div>
        </div>

        {detail.isPending ? (
          <p className="flex items-center gap-1.5 text-xs text-ink-3">
            <Loader2 className="h-3 w-3 animate-spin" /> 读取模板…
          </p>
        ) : detail.isError ? (
          <p className="text-xs text-danger">模板读取失败：{detail.error?.message}</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5">
              {summary.map((p) => (
                <span
                  key={p}
                  className="rounded border border-line bg-surface-1 px-1.5 py-0.5 text-[11px] text-ink-2"
                >
                  {p}
                </span>
              ))}
            </div>

            <Field label="归属小队" hint="工作流只能把任务派给归属小队内的 Agent（D1）。">
              {squadsLoading ? (
                <p className="text-xs text-ink-3">读取小队…</p>
              ) : squads?.length ? (
                <select
                  className={inputCls}
                  value={squadId}
                  onChange={(e) => setSquadId(e.target.value)}
                >
                  {squads.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-xs text-warn">
                  还没有小队。先应用一条小队实践，再回来应用工作流。
                </p>
              )}
            </Field>

            <Field label="工作流名称" hint="留空则沿用模板名。">
              <input
                className={inputCls}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={detail.data?.name}
              />
            </Field>

            <label className="flex cursor-pointer items-start gap-2 text-xs leading-relaxed text-ink-2">
              <input
                type="checkbox"
                className="mt-0.5 h-3.5 w-3.5 accent-accent"
                checked={publish}
                onChange={(e) => setPublish(e.target.checked)}
              />
              <span>
                立即发布 v1
                <span className="block text-ink-3">
                  不勾选则只建草稿，可在工作流详情里检查后再发布。
                </span>
              </span>
            </label>
          </>
        )}

        {err && (
          <p className="flex items-start gap-1.5 rounded-md border border-danger/30 bg-danger/[0.06] px-2.5 py-2 text-xs leading-relaxed text-danger">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
            {err}
          </p>
        )}
      </div>
    </Dialog>
  );
}
