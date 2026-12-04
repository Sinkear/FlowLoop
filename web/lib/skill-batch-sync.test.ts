import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  batchOutcomeDetail,
  batchOutcomeLabel,
  outcomeLabel,
  outcomeTone,
  runSkillBatchSync,
  skipReasonForSkill,
  type SkillBatchSyncCheck,
  type SkillBatchSyncProgress,
  type SkillBatchSyncResult,
  type SkillBatchSyncSkill,
} from "./skill-batch-sync.ts";

function skill(
  id: string,
  options: { builtin?: boolean; source?: boolean; title?: string } = {}
): SkillBatchSyncSkill {
  return {
    id,
    name: id,
    title: options.title,
    builtin: options.builtin ?? false,
    source:
      options.source === false
        ? undefined
        : { repo_url: "https://example.com/owner/repo" },
  };
}

function checkResult(
  state: SkillBatchSyncCheck["state"],
  hasUpdate: boolean
): SkillBatchSyncCheck {
  return { state, has_update: hasUpdate };
}

describe("runSkillBatchSync", () => {
  it("skips built-in and unbound skills without check/pull calls", async () => {
    let checkCalls = 0;
    let pullCalls = 0;
    const summary = await runSkillBatchSync({
      skills: [skill("builtin", { builtin: true }), skill("local", { source: false })],
      check: async () => {
        checkCalls += 1;
        return checkResult("in_sync", false);
      },
      pull: async () => {
        pullCalls += 1;
      },
    });

    assert.equal(checkCalls, 0);
    assert.equal(pullCalls, 0);
    assert.equal(summary.skipped, 2);
    assert.equal(summary.completed, 2);
    assert.deepEqual(
      summary.results.map((result) => [result.skillId, result.status, result.reason]),
      [
        ["builtin", "skipped", "builtin"],
        ["local", "skipped", "no_source"],
      ]
    );
  });

  it("checks in-sync skills without pulling", async () => {
    const pullIds: string[] = [];
    const summary = await runSkillBatchSync({
      skills: [skill("current")],
      check: async () => checkResult("in_sync", false),
      pull: async (id) => {
        pullIds.push(id);
      },
    });

    assert.deepEqual(pullIds, []);
    assert.equal(summary.inSync, 1);
    assert.equal(summary.pulled, 0);
    assert.equal(summary.results[0]?.status, "in_sync");
  });

  it("pulls remote-ahead and unknown skills with has_update", async () => {
    const pullIds: string[] = [];
    const summary = await runSkillBatchSync({
      skills: [skill("ahead"), skill("unknown")],
      check: async (id) =>
        id === "ahead"
          ? checkResult("remote_ahead", true)
          : checkResult("unknown", true),
      pull: async (id) => {
        pullIds.push(id);
      },
    });

    assert.deepEqual(pullIds, ["ahead", "unknown"]);
    assert.equal(summary.pulled, 2);
    assert.deepEqual(
      summary.results.map((result) => result.status),
      ["pulled", "pulled"]
    );
  });

  it("records check failure and continues with later skills", async () => {
    const checkedIds: string[] = [];
    const summary = await runSkillBatchSync({
      skills: [skill("broken"), skill("healthy")],
      check: async (id) => {
        checkedIds.push(id);
        if (id === "broken") throw new Error("check boom");
        return checkResult("in_sync", false);
      },
      pull: async () => {
        throw new Error("pull should not run");
      },
    });

    assert.deepEqual(checkedIds, ["broken", "healthy"]);
    assert.equal(summary.failed, 1);
    assert.equal(summary.inSync, 1);
    assert.equal(summary.results[0]?.status, "failed");
    assert.equal(summary.results[0]?.stage, "check");
    assert.equal(summary.results[0]?.reason, "check boom");
    assert.equal(summary.results[1]?.status, "in_sync");
  });

  it("records pull failure and continues with later skills", async () => {
    const pullIds: string[] = [];
    const summary = await runSkillBatchSync({
      skills: [skill("broken"), skill("healthy")],
      check: async (id) =>
        id === "broken"
          ? checkResult("remote_ahead", true)
          : checkResult("in_sync", false),
      pull: async (id) => {
        pullIds.push(id);
        throw new Error("pull boom");
      },
    });

    assert.deepEqual(pullIds, ["broken"]);
    assert.equal(summary.failed, 1);
    assert.equal(summary.inSync, 1);
    assert.equal(summary.results[0]?.status, "failed");
    assert.equal(summary.results[0]?.stage, "pull");
    assert.equal(summary.results[0]?.reason, "pull boom");
    assert.equal(summary.results[1]?.status, "in_sync");
  });

  it("summarizes all-skipped and all-current runs without errors", async () => {
    const skipped = await runSkillBatchSync({
      skills: [skill("builtin", { builtin: true }), skill("local", { source: false })],
      check: async () => {
        throw new Error("check should not run");
      },
      pull: async () => {
        throw new Error("pull should not run");
      },
    });

    assert.deepEqual(
      {
        total: skipped.total,
        completed: skipped.completed,
        pulled: skipped.pulled,
        inSync: skipped.inSync,
        skipped: skipped.skipped,
        failed: skipped.failed,
        stopped: skipped.stopped,
      },
      {
        total: 2,
        completed: 2,
        pulled: 0,
        inSync: 0,
        skipped: 2,
        failed: 0,
        stopped: false,
      }
    );

    const current = await runSkillBatchSync({
      skills: [skill("one"), skill("two")],
      check: async () => checkResult("in_sync", false),
      pull: async () => {
        throw new Error("pull should not run");
      },
    });

    assert.deepEqual(
      {
        total: current.total,
        completed: current.completed,
        pulled: current.pulled,
        inSync: current.inSync,
        skipped: current.skipped,
        failed: current.failed,
        stopped: current.stopped,
      },
      {
        total: 2,
        completed: 2,
        pulled: 0,
        inSync: 2,
        skipped: 0,
        failed: 0,
        stopped: false,
      }
    );
  });

  it("emits ordered progress with completed counts and current skill", async () => {
    const progress: SkillBatchSyncProgress[] = [];
    await runSkillBatchSync({
      skills: [skill("builtin", { builtin: true }), skill("current"), skill("ahead")],
      check: async (id) =>
        id === "ahead"
          ? checkResult("remote_ahead", true)
          : checkResult("in_sync", false),
      pull: async () => undefined,
      onProgress: (event) => progress.push(event),
    });

    assert.deepEqual(
      progress.map((event) => ({
        completed: event.completed,
        current: event.current?.skillId ?? null,
        result: event.result?.status ?? null,
        done: event.done ?? false,
      })),
      [
        { completed: 0, current: "builtin", result: null, done: false },
        { completed: 1, current: "builtin", result: "skipped", done: false },
        { completed: 1, current: "current", result: null, done: false },
        { completed: 2, current: "current", result: "in_sync", done: false },
        { completed: 2, current: "ahead", result: null, done: false },
        { completed: 3, current: "ahead", result: "pulled", done: false },
        { completed: 3, current: null, result: null, done: true },
      ]
    );
    assert.ok(progress.every((event) => event.total === 3));
  });

  it("stops before starting the next skill after abort", async () => {
    const controller = new AbortController();
    const checkedIds: string[] = [];
    const summary = await runSkillBatchSync({
      skills: [skill("first"), skill("second")],
      check: async (id) => {
        checkedIds.push(id);
        return checkResult("in_sync", false);
      },
      pull: async () => undefined,
      signal: controller.signal,
      onProgress: (event) => {
        if (event.result?.skillId === "first") controller.abort();
      },
    });

    assert.deepEqual(checkedIds, ["first"]);
    assert.equal(summary.completed, 1);
    assert.equal(summary.total, 2);
    assert.equal(summary.stopped, true);
    assert.deepEqual(
      summary.results.map((result) => result.skillId),
      ["first"]
    );
  });
});

describe("batch sync presentation", () => {
  it("detects skip reasons and centralizes outcome labels/tones", () => {
    assert.equal(
      skipReasonForSkill({ builtin: true, source: { repo_url: "https://example.com/repo" } }),
      "builtin"
    );
    assert.equal(skipReasonForSkill({ source: null }), "no_source");
    assert.equal(
      skipReasonForSkill({ source: { repo_url: "https://example.com/repo" } }),
      null
    );

    assert.equal(outcomeLabel("pulled"), "已拉取");
    assert.equal(outcomeLabel("in_sync"), "已是最新");
    assert.equal(outcomeLabel("skipped"), "已跳过");
    assert.equal(outcomeLabel("failed"), "失败");
    assert.notEqual(outcomeTone("pulled"), outcomeTone("failed"));

    const builtin: SkillBatchSyncResult = {
      skillId: "builtin",
      skillName: "builtin",
      status: "skipped",
      reason: "builtin",
    };
    const failed: SkillBatchSyncResult = {
      skillId: "broken",
      skillName: "broken",
      status: "failed",
      stage: "check",
      reason: "network timeout",
    };

    assert.equal(batchOutcomeLabel(builtin), "已跳过 · 内置技能");
    assert.equal(batchOutcomeDetail(builtin), "平台内置技能随 daemon 发布，无需同步。");
    assert.equal(batchOutcomeLabel(failed), "失败 · 检查");
    assert.equal(batchOutcomeDetail(failed), "network timeout");
  });
});
