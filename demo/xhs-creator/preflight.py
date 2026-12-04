#!/usr/bin/env python3
"""Static preflight for the xhs-creator defective-workflow demo.

It does NOT run WorkLoop. It answers one question: "if this blueprint were
published and run, would the advertised RSI findings actually be reachable,
and are the fixtures internally consistent?" Everything here is deterministic
and finishes in well under a second.

Run: python3 preflight.py
Exit: 0 = all checks pass, 1 = at least one check failed.
"""

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RUN = ROOT / "fixtures" / "run"

# Mirrors internal/service/rsi_analyze.go (2026-12): keep these in sync.
RULE_SERIAL_CHAIN = 4
RULE_SERIAL_SHARE = 0.60
RULE_SPLIT_SHARE = 0.50
RULE_LOST_GAIN = 2.0
RULE_LANE_IMBALANCE = 2.0
RULE_LANE_MIN_BUSY_MS = 300_000
RULE_RETRY = 3.0

# The demo domain registers six agents; only two are used in v1.
AGENTS = ["creator", "strategist", "copywriter", "designer", "compliance", "operator"]

RESULTS = []


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name:<42} {detail}")


def load(rel):
    return json.loads((ROOT / rel).read_text(encoding="utf-8"))


def main():
    # ── blueprint ────────────────────────────────────────────────────────
    bp = load("blueprints/v1-defective.json")
    nodes = {}
    dup = False
    for n in bp["nodes"]:
        if n["id"] in nodes:
            dup = True
        nodes[n["id"]] = n

    check("blueprint: unique node ids", not dup, f"{len(bp['nodes'])} nodes")
    check("blueprint: Phase A node types only", {n["type"] for n in bp["nodes"]} <= {"task", "end"},
          "task/end only (gate/router/spawn are Phase B)")
    tasks = [n for n in bp["nodes"] if n["type"] == "task"]
    ends = [n for n in bp["nodes"] if n["type"] == "end"]
    check("blueprint: 7 task + 1 end", len(tasks) == 7 and len(ends) == 1,
          f"{len(tasks)} task / {len(ends)} end")
    check("blueprint: task brief + assignee present",
          all(n["task"].get("brief", "").strip() and re.match(r"^agent:[a-z0-9_.-]+$", n["task"]["assignee"])
              for n in tasks),
          "briefs are intentionally vague, but non-empty")

    out_edges = {nid: [] for nid in nodes}
    in_edges = {nid: [] for nid in nodes}
    for e in bp["edges"]:
        ok = e["source"] in nodes and e["target"] in nodes
        check("blueprint: edge endpoints exist", ok, f"{e['source']} -> {e['target']}") if not ok else None
        out_edges[e["source"]].append(e)
        in_edges[e["target"]].append(e)

    check("blueprint: every task has exactly one done edge",
          all(len(out_edges[n["id"]]) == 1 and out_edges[n["id"]][0].get("source_handle") == "done" for n in tasks),
          "single-exit tasks")
    check("blueprint: end has no outgoing edge", not out_edges[ends[0]["id"]], ends[0]["id"])

    roots = [nid for nid in nodes if not in_edges[nid]]
    check("blueprint: exactly one root, and it is a task",
          len(roots) == 1 and nodes[roots[0]]["type"] == "task", roots[0] if roots else "none")

    seen, stack = set(), [roots[0]]
    while stack:
        nid = stack.pop()
        if nid in seen:
            continue
        seen.add(nid)
        stack.extend(e["target"] for e in out_edges[nid])
    check("blueprint: all nodes reachable from root", seen == set(nodes), f"{len(seen)}/{len(nodes)}")

    rev, stack = set(), [ends[0]["id"]]
    while stack:
        nid = stack.pop()
        if nid in rev:
            continue
        rev.add(nid)
        stack.extend(e["source"] for e in in_edges[nid])
    check("blueprint: all nodes reach the end", rev == set(nodes), f"{len(rev)}/{len(nodes)}")

    chain, cur = [], roots[0]
    while cur:
        chain.append(cur)
        nxt = out_edges[cur]
        cur = nxt[0]["target"] if nxt else None
    check("blueprint: graph is a single chain of 8", chain == list(nodes) and len(chain) == 8,
          " → ".join(chain))

    # ── timing / expected findings ───────────────────────────────────────
    timing = load("fixtures/timing-model.json")["durations_sec"]
    check("timing: one duration per task", set(timing) == {n["id"] for n in tasks}, f"{len(timing)} entries")
    total_s = sum(timing.values())
    agent_chain = len(tasks)
    cp_s = total_s
    cp_share = 1.0
    check("finding serial_chain: reachable",
          agent_chain >= RULE_SERIAL_CHAIN and cp_share >= RULE_SERIAL_SHARE,
          f"agent_chain={agent_chain} cp_share={cp_share:.2f} (v1 wall≈{total_s/60:.1f} min)")

    by_agent = {a: 0 for a in AGENTS}
    for n in tasks:
        by_agent[n["task"]["assignee"].split(":", 1)[1]] += timing[n["id"]]
    busiest = max(by_agent, key=by_agent.get)
    busy_s = by_agent[busiest]
    others = sorted(v for a, v in by_agent.items() if a != busiest)
    median = others[len(others) // 2]
    share = busy_s / total_s
    lane_fires = busy_s * 1000 >= RULE_LANE_MIN_BUSY_MS and (
        median == 0 or busy_s >= RULE_LANE_IMBALANCE * median or (share >= 0.60 and len(AGENTS) >= 3)
    )
    check("finding wrong_assignee: reachable", lane_fires,
          f"busiest={busiest} {busy_s}s share={share:.0%} median_others={median}s lanes={len(AGENTS)}")
    check("finding split_candidate: absent in v1",
          max(timing.values()) / total_s < RULE_SPLIT_SHARE,
          f"max node share={max(timing.values())/total_s:.0%} < {RULE_SPLIT_SHARE:.0%}")
    check("finding lost_parallelism: absent in v1",
          total_s / cp_s < RULE_LOST_GAIN,
          f"gain={total_s/cp_s:.2f} < {RULE_LOST_GAIN} (chain makes work_sum == critical_path)")
    check("finding retry_amplification: reachable by design",
          RULE_RETRY <= 3, f"publish mock fails 3x then succeeds; threshold max_attempts>={RULE_RETRY:.0f}")

    # ── fixtures ─────────────────────────────────────────────────────────
    bank = load("fixtures/topic-bank.json")
    items = bank["items"]
    required = ("id", "title", "type", "need", "growth_job", "audience", "pain", "promise", "format", "cover_hook")
    check("topics: 10 items with required fields",
          len(items) == 10 and all(all(k in it and str(it[k]).strip() for k in required) for it in items),
          f"{len(items)} items")
    check("topics: unique ids and priorities",
          len({it["id"] for it in items}) == 10 and len({it["priority"] for it in items}) == 10,
          "ids/priorities 1-10")
    long_titles = [it["title"] for it in items if len(it["title"]) > 20]
    check("topics: titles <= 20 chars", not long_titles, ", ".join(long_titles) or "all within limit")
    check("topics: use the 7 types and 5 needs",
          {it["type"] for it in items} == {"痛点", "数字", "对比", "稀缺", "共鸣", "资源", "反常识"}
          and {it["need"] for it in items} == {"情感共鸣", "见证成长", "获得新知", "学习提升", "身份表达"},
          "7 types / 5 needs")
    check("topics: all three growth jobs present",
          {it["growth_job"] for it in items} == {"acquisition", "trust", "label"}, "40/40/20-ish")

    snap = load("fixtures/analytics-snapshot.json")
    notes = snap["notes"]
    bad_ctr = [n["note_id"] for n in notes
               if abs(n["ctr_pct"] - n["clicks"] / n["impressions"] * 100) > 0.15]
    check("analytics: ctr arithmetic", not bad_ctr, ", ".join(bad_ctr) or f"{len(notes)} notes")
    bad_save = [n["note_id"] for n in notes
                if abs(n["saves_per_click_pct"] - n["saves"] / n["clicks"] * 100) > 0.15]
    check("analytics: saves-per-click arithmetic", not bad_save, ", ".join(bad_save) or "ok")
    bad_ces = [n["note_id"] for n in notes
               if n["ces"] != n["follows"] * 8 + n["comments"] * 4 + n["shares"] * 4 + n["saves"] + n["likes"]]
    check("analytics: CES arithmetic", not bad_ces, ", ".join(bad_ces) or "ok")
    check("analytics: inventory warning present", snap["inventory_days"] < 7,
          f"inventory_days={snap['inventory_days']} < 7")

    profile = (ROOT / "fixtures" / "account-profile.md").read_text(encoding="utf-8")
    sections = re.findall(r"^## \d+\.", profile, re.MULTILINE)
    check("profile: 9 sections", len(sections) == 9, f"{len(sections)} sections")

    rules = (ROOT / "fixtures" / "compliance-rules.md").read_text(encoding="utf-8")
    need_phrases = ["词面候选", "语义复核", "蒲公英", "修复梯度", "AI 生成"]
    missing = [p for p in need_phrases if p not in rules]
    check("compliance: two-layer check + fix ladder", not missing, ", ".join(missing) or "all present")

    # ── publish mock ─────────────────────────────────────────────────────
    RUN.mkdir(parents=True, exist_ok=True)
    payload = RUN / "_preflight_payload.json"
    payload.write_text(json.dumps({
        "title": "preflight", "body": "x", "cover": "c.png", "pages": ["p.png"], "tags": ["t"],
    }), encoding="utf-8")

    def call(*extra):
        return subprocess.run(
            [sys.executable, str(ROOT / "tools" / "publish_mock.py"), "--payload", str(payload), *extra],
            cwd=ROOT, capture_output=True, text=True, check=False,
        ).returncode

    codes = [call("--reset"), call(), call(), call()]
    check("publish mock: 503 x3 then success", codes == [2, 2, 2, 0], f"exit codes {codes}")
    call("--reset-only")
    payload.unlink()
    for leftover in (RUN / ".publish_state.json", RUN / "publish_attempts.log"):
        if leftover.exists():
            leftover.unlink()
    if RUN.exists() and not any(RUN.iterdir()):
        RUN.rmdir()

    # ── expected observation table ───────────────────────────────────────
    print("\nExpected first-round findings")
    print(f"  serial_chain        必现   {agent_chain} 个 agent 节点，cp_share≈{cp_share:.2f}")
    print(f"  wrong_assignee      必现   {busiest} 占 {share:.0%}，其余通道中位数 {median}s，4 个席位闲置")
    print("  retry_amplification 必现   publish mock 前 3 次 503，第 4 次成功 → max_attempts=4")
    print("  brief_quality       条件   需要 verifier 反复拒稿；v1 的 domain verify 留空，默认不会触发")
    print("  split_candidate     不出现 最大节点占 agent busy < 50%")
    print("  lost_parallelism    不出现 纯串行链 work_sum==critical_path，gain=1.0")
    print("  ping_pong           不出现 未设计 consult 往返")

    failed = [r for r in RESULTS if not r[1]]
    print(f"\n{len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed")
    print("PREFLIGHT OK" if not failed else "PREFLIGHT FAILED")
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())