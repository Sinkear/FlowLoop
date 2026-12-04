#!/usr/bin/env python3
"""Deterministic fake publish endpoint for the xhs-creator demo.

Why it exists: the defective v1 brief says "如果发布失败就重试，最多 5 次".
This mock fails the first 3 calls with HTTP 503 and succeeds on the 4th, so
retry_amplification (max_attempts >= 3) is exercised deterministically instead
of depending on a flaky network.

Usage:
  python3 tools/publish_mock.py --payload fixtures/run/publish.json
  python3 tools/publish_mock.py --payload ... --reset
Exit codes:
  0  published (prints the note URL)
  2  upstream 503 (transient; safe to retry)
  3  bad payload (missing fields; retrying the same payload will not help)
"""

import argparse
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RUN_DIR = ROOT / "fixtures" / "run"
STATE = RUN_DIR / ".publish_state.json"
LOG = RUN_DIR / "publish_attempts.log"
REQUIRED = ("title", "body", "cover", "pages", "tags")
FAIL_ATTEMPTS = 3


def load_state() -> dict:
    if STATE.exists():
        return json.loads(STATE.read_text(encoding="utf-8"))
    return {"calls": 0}


def save_state(state: dict) -> None:
    RUN_DIR.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")


def log_line(state: dict, outcome: str) -> None:
    RUN_DIR.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as fh:
        fh.write(f"{time.strftime('%Y-%m-%dT%H:%M:%S')}\tcall={state['calls']}\t{outcome}\n")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--payload", required=True, help="JSON with title/body/cover/pages/tags")
    ap.add_argument("--reset", action="store_true", help="clear attempt state before running")
    ap.add_argument("--reset-only", action="store_true", help="clear state and exit without publishing")
    args = ap.parse_args()

    RUN_DIR.mkdir(parents=True, exist_ok=True)
    if args.reset_only:
        for path in (STATE, LOG):
            if path.exists():
                path.unlink()
        print("publish state reset")
        return 0
    if args.reset and STATE.exists():
        STATE.unlink()
    state = load_state()

    try:
        payload = json.loads(Path(args.payload).read_text(encoding="utf-8"))
    except Exception as exc:  # noqa: BLE001
        print(f"bad payload: cannot read {args.payload}: {exc}", file=sys.stderr)
        return 3

    missing = [k for k in REQUIRED if not str(payload.get(k, "")).strip()]
    if missing:
        print(f"bad payload: missing/empty fields: {', '.join(missing)}", file=sys.stderr)
        return 3

    state["calls"] += 1
    if state["calls"] <= FAIL_ATTEMPTS:
        save_state(state)
        log_line(state, "http_503")
        print(
            f"publish failed: HTTP 503 upstream busy (attempt {state['calls']}); "
            "the platform is temporarily unavailable",
            file=sys.stderr,
        )
        return 2

    save_state(state)
    note_id = f"xhs_{state['calls']:04d}"
    url = f"https://www.xiaohongshu.com/explore/{note_id}"
    log_line(state, "published")
    print(json.dumps({"ok": True, "note_id": note_id, "url": url}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())