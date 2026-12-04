export type SkillBatchSyncStatus = "pulled" | "in_sync" | "skipped" | "failed";
export type SkillBatchSkipReason = "builtin" | "no_source";
export type SkillBatchFailureStage = "check" | "pull";

export interface SkillBatchSyncSkill {
  id: string;
  name: string;
  title?: string;
  builtin?: boolean;
  source?: { repo_url?: string } | null;
}

export interface SkillBatchSyncCheck {
  state: "remote_ahead" | "in_sync" | "unknown" | string;
  has_update: boolean;
}

export interface SkillBatchSyncResult {
  skillId: string;
  skillName: string;
  status: SkillBatchSyncStatus;
  reason?: string;
  stage?: SkillBatchFailureStage;
}

export interface SkillBatchSyncProgress {
  completed: number;
  total: number;
  current: { skillId: string; skillName: string } | null;
  result?: SkillBatchSyncResult;
  done?: boolean;
  stopped?: boolean;
}

export interface SkillBatchSyncSummary {
  results: SkillBatchSyncResult[];
  total: number;
  completed: number;
  pulled: number;
  inSync: number;
  skipped: number;
  failed: number;
  stopped: boolean;
}

export interface SkillBatchSyncOptions {
  skills: readonly SkillBatchSyncSkill[];
  check: (skillId: string, signal?: AbortSignal) => Promise<SkillBatchSyncCheck>;
  pull: (skillId: string, signal?: AbortSignal) => Promise<unknown>;
  onProgress?: (progress: SkillBatchSyncProgress) => void;
  signal?: AbortSignal;
}

const OUTCOME_LABELS: Record<SkillBatchSyncStatus, string> = {
  pulled: "已拉取",
  in_sync: "已是最新",
  skipped: "已跳过",
  failed: "失败",
};

const OUTCOME_TONES: Record<SkillBatchSyncStatus, string> = {
  pulled: "border-accent/35 bg-accent/10 text-accent",
  in_sync: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  skipped: "border-line-strong bg-surface-2 text-ink-3",
  failed: "border-red-500/30 bg-red-500/10 text-red-300",
};

const SKIP_REASON_LABELS: Record<SkillBatchSkipReason, string> = {
  builtin: "内置技能",
  no_source: "未绑定仓库",
};

const FAILURE_STAGE_LABELS: Record<SkillBatchFailureStage, string> = {
  check: "检查",
  pull: "拉取",
};

export function skillBatchLabel(skill: Pick<SkillBatchSyncSkill, "name" | "title">): string {
  return skill.title || skill.name;
}

export function skipReasonForSkill(
  skill: Pick<SkillBatchSyncSkill, "builtin" | "source">
): SkillBatchSkipReason | null {
  if (skill.builtin) return "builtin";
  if (!skill.source) return "no_source";
  return null;
}

export function outcomeLabel(status: SkillBatchSyncStatus): string {
  return OUTCOME_LABELS[status];
}

export function outcomeTone(status: SkillBatchSyncStatus): string {
  return OUTCOME_TONES[status];
}

export function batchOutcomeLabel(result: SkillBatchSyncResult): string {
  if (result.status === "skipped" && result.reason) {
    return `${outcomeLabel(result.status)} · ${
      SKIP_REASON_LABELS[result.reason as SkillBatchSkipReason] ?? result.reason
    }`;
  }
  if (result.status === "failed" && result.stage) {
    return `${outcomeLabel(result.status)} · ${FAILURE_STAGE_LABELS[result.stage]}`;
  }
  return outcomeLabel(result.status);
}

export function batchOutcomeDetail(result: SkillBatchSyncResult): string | undefined {
  if (result.status === "skipped" && result.reason === "builtin") {
    return "平台内置技能随 daemon 发布，无需同步。";
  }
  if (result.status === "skipped" && result.reason === "no_source") {
    return "未绑定远端仓库，跳过同步。";
  }
  return result.reason;
}

function errorReason(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === "string") return error;
  try {
    const serialized = JSON.stringify(error);
    if (serialized && serialized !== "{}") return serialized;
  } catch {
    // Fall through to String(error) for cyclic or otherwise unserializable values.
  }
  return String(error);
}

export async function runSkillBatchSync({
  skills,
  check,
  pull,
  onProgress,
  signal,
}: SkillBatchSyncOptions): Promise<SkillBatchSyncSummary> {
  const results: SkillBatchSyncResult[] = [];
  const total = skills.length;
  let stopped = false;

  const isStopped = () => signal?.aborted === true;
  const emit = (
    current: SkillBatchSyncProgress["current"],
    result?: SkillBatchSyncResult,
    done = false
  ) => {
    onProgress?.({
      completed: results.length,
      total,
      current,
      result,
      done,
      stopped: done ? stopped : undefined,
    });
  };

  for (const skill of skills) {
    if (isStopped()) {
      stopped = true;
      break;
    }

    const skillName = skillBatchLabel(skill);
    const current = { skillId: skill.id, skillName };
    emit(current);

    const skipReason = skipReasonForSkill(skill);
    if (skipReason) {
      results.push({
        skillId: skill.id,
        skillName,
        status: "skipped",
        reason: skipReason,
      });
      emit(current, results[results.length - 1]);
      continue;
    }

    let result: SkillBatchSyncResult;
    try {
      const checkResult = await check(skill.id, signal);
      if (isStopped()) {
        stopped = true;
        break;
      }

      if (checkResult.has_update) {
        try {
          await pull(skill.id, signal);
          if (isStopped()) {
            stopped = true;
            break;
          }
          result = { skillId: skill.id, skillName, status: "pulled" };
        } catch (error) {
          if (isStopped()) {
            stopped = true;
            break;
          }
          result = {
            skillId: skill.id,
            skillName,
            status: "failed",
            stage: "pull",
            reason: errorReason(error),
          };
        }
      } else {
        result = { skillId: skill.id, skillName, status: "in_sync" };
      }
    } catch (error) {
      if (isStopped()) {
        stopped = true;
        break;
      }
      result = {
        skillId: skill.id,
        skillName,
        status: "failed",
        stage: "check",
        reason: errorReason(error),
      };
    }

    results.push(result);
    emit(current, result);
  }

  if (isStopped()) stopped = true;

  const summary: SkillBatchSyncSummary = {
    results,
    total,
    completed: results.length,
    pulled: results.filter((result) => result.status === "pulled").length,
    inSync: results.filter((result) => result.status === "in_sync").length,
    skipped: results.filter((result) => result.status === "skipped").length,
    failed: results.filter((result) => result.status === "failed").length,
    stopped,
  };

  emit(null, undefined, true);
  return summary;
}
