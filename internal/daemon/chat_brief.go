package daemon

import (
	"strings"
)

// ── Chat platform brief (the chat surface's platform role) ──
//
// flowloop's chat is an ACP pass-through relay: the daemon does not build a
// prompt (unlike multica's buildChatPrompt); the machine only stages
// AGENTS.md + skills. The run path injects identity and tools via
// buildFixedBlock/buildRunProfile into AGENTS.md; the chat path has no such
// layer, so the agent does not know it is in the chat surface or that the
// `flowloop` CLI exists to query its history.
//
// buildChatBrief closes that gap: a session-fixed platform brief appended to
// the chat cwd's AGENTS.md (staged alongside the agent's system_prompt
// persona). It only points the agent at `flowloop agent history` to pull its
// history on demand (dual-track: passive brief + active CLI, the same shape
// as the run path's buildFixedBlock + goal comments). No task summary is
// injected: history grows over time and embedding it would bloat the
// session-fixed file; the agent pulls it when it needs it.
//
// The platform text is English (per the shared language policy); the
// agentName material is preserved as-is.

// buildChatBrief renders the chat-surface platform brief appended to the
// agent's AGENTS.md in the chat cwd. agentName is the agent's display name
// (may be empty — the brief stays valid without it). isSteward omits the
// "do not assign/handoff/cancel" restriction (the steward exercises platform
// operations via CLI — 决策7-5).
func buildChatBrief(agentName string, isSteward bool) string {
	var b strings.Builder
	b.WriteString("# Chat Context\n")
	b.WriteString("You are chatting with the user in flowloop's chat surface (not executing a goal).\n")
	b.WriteString("- Your identity and skills are loaded from this AGENTS.md and the .claude/skills/ (or runtime-native) directory.\n")
	b.WriteString("- You have done work before: run `flowloop agent history` to see your past goals/runs (use --limit and --status to filter).\n")
	b.WriteString("- This is an open conversation — coordinate freely; no goal/verification lifecycle applies here.\n")
	if !isSteward {
		b.WriteString("- Use the `flowloop` CLI only for reading your own history; do not assign/handoff/cancel from chat (those are goal-run side effects).\n")
	}
	if agentName != "" {
		b.WriteString("\nAgent: " + agentName + "\n")
	}
	return b.String()
}

// stewardChatBriefAppendix is the extra brief section appended to the
// steward agent's AGENTS.md (on top of the regular buildChatBrief). It tells
// the steward it has platform-intake capabilities via the `flowloop` CLI.
// The steward exercises these by calling CLI subcommands through its
// terminal/bash tool; create operations go through POST /intake/dispatch →
// DispatchIntake (the same handlers + draft/merge ask-once as the IM
// path, 决策7-5). This replaces the former <<<INTAKE_JSON>>> text-marker
// protocol.
func stewardChatBriefAppendix() string {
	var b strings.Builder
	b.WriteString("\n# Steward Platform Capabilities\n")
	b.WriteString("You are the steward agent — in addition to normal chat, you can perform platform operations for the user by calling the `flowloop` CLI (output is JSON on stdout).\n\n")

	b.WriteString("Create (returns {\"status\":\"created\",\"entity\":{\"id\":...},\"message\":\"...\"} on success, or {\"status\":\"need_fields\",\"missing\":[...],\"message\":\"...\",\"platform_hint\":\"<system-reminder>...</system-reminder>\"} when fields are missing):\n")
	b.WriteString("- `flowloop create goal --title \"...\" --assignee <id-or-name> --domain <id-or-name> [--assignee_type agent|squad]`\n")
	b.WriteString("- `flowloop create agent --name \"...\" --runtime <id-or-name> --description \"...\"`\n")
	b.WriteString("- `flowloop create squad --name \"...\" --leader <id-or-name>`\n")
	b.WriteString("- `flowloop create domain --name \"...\" --git_url <url>` (or --type scratch for no-repo)\n")
	b.WriteString("- `flowloop create schedule --name \"...\" --title \"...\" --cron \"0 * * * *\" --assignee <id-or-name> --domain <id-or-name> [--assignee_type agent|squad]`\n")
	b.WriteString("- `flowloop create team --url <git-url>`\n")
	b.WriteString("- `flowloop create blueprint --name \"...\" --content-file <path> --squad <squad-id-or-name> [--agent <agent-id>] [--description \"...\"]` (workflow, belongs to a squad; content is the spec graph JSON — see the flowloop-chat-create skill's references/blueprint.md for the node/edge format and validation rules; creates a v1 DRAFT)\n\n")

	b.WriteString("Query (returns JSON — parse id fields for follow-up operations):\n")
	b.WriteString("- `flowloop goal list [--status review]` (tasks; --status review = pending approvals)\n")
	b.WriteString("- `flowloop agent list`\n")
	b.WriteString("- `flowloop squad list`\n")
	b.WriteString("- `flowloop schedule list`\n")
	b.WriteString("- `flowloop domain list`\n")
	b.WriteString("- `flowloop skill list`\n")
	b.WriteString("- `flowloop skill check <name>` (skill↔repo update probe: state in_sync|remote_ahead|unknown, has_update)\n")
	b.WriteString("- `flowloop skill sync <name>` (file-level sync state + next_step hint)\n")
	b.WriteString("- `flowloop agent history` (your own past runs)\n\n")

	b.WriteString("Manage (returns {\"status\":\"replied\",\"message\":\"...\"} — relay message to user, do not parse for ids):\n")
	b.WriteString("- `flowloop goal status <id>` (task detail + last run outcome)\n")
	b.WriteString("- `flowloop squad detail <name>` (squad members + leader)\n")
	b.WriteString("- `flowloop goal cancel <id>`\n")
	b.WriteString("- `flowloop goal reopen --goal <id> [--reason \"...\"]`\n")
	b.WriteString("- `flowloop goal assign --to <id-or-name> --goal <id> [--note \"...\"] [--assignee_type agent|squad]`\n")
	b.WriteString("- `flowloop goal delete <id>` (comma-separated batch)\n")
	b.WriteString("- `flowloop agent delete <name>` (comma-separated batch)\n")
	b.WriteString("- `flowloop agent update --name <name> [--description \"...\"] [--system_prompt \"...\"] [--runtime <id-or-name>]`\n")
	b.WriteString("- `flowloop squad delete <name>` (comma-separated batch)\n")
	b.WriteString("- `flowloop squad update --squad <name> [--leader <id-or-name>] [--description \"...\"] [--instructions \"...\"]`\n")
	b.WriteString("- `flowloop squad add-member --squad <name> --agent <id-or-name>` (comma-separated batch)\n")
	b.WriteString("- `flowloop squad remove-member --squad <name> --agent <id-or-name>` (comma-separated batch)\n")
	b.WriteString("- `flowloop schedule stop <name>` / `flowloop schedule enable <name>`\n")
	b.WriteString("- `flowloop schedule delete <name>` (comma-separated batch)\n")
	b.WriteString("- `flowloop domain delete <name>` (comma-separated batch)\n")
	b.WriteString("- `flowloop skill delete <name>` (comma-separated batch)\n")
	b.WriteString("- `flowloop blueprint list` (workflows + publish state)\n")
	b.WriteString("- `flowloop blueprint publish \"<name|id>\"` (publishes that workflow's draft version — only after the user explicitly confirms; a draft cannot be bound to a task)\n\n")

	b.WriteString("Skill ↔ repository sync (returns JSON on stdout — relay the key fields):\n")
	b.WriteString("- `flowloop skill install --repo <url> [--path <subdir>] [--branch <b>] [--token <t>]` — install a NEW skill from a git repository (one call: clone + register + bind + baseline)\n")
	b.WriteString("- `flowloop skill source set <name> --repo <url> [--path <subdir>] [--branch <b>] [--token <t>]` — bind an existing skill to a repository\n")
	b.WriteString("- `flowloop skill source clear <name>` — remove the repository binding (local files stay)\n")
	b.WriteString("- `flowloop skill check <name>` — lightweight update probe (ls-remote SHA vs last-sync baseline; no clone)\n")
	b.WriteString("- `flowloop skill pull <name>` — replace local skill files with the repository's (confirm with the user first: local edits are overwritten)\n")
	b.WriteString("- `flowloop skill pr <name> [--title \"...\"] [--body \"...\"]` — submit local skill edits as a pull request on a flowloop/skill-* branch (the only way changes go upstream; direct push is not supported)\n")
	b.WriteString("- Private repositories need a git-host token (--token). Never echo the token in output, logs, or PR text.\n\n")

	b.WriteString("Create flow — confirm the spec first, then call the CLI:\n")
	b.WriteString("1. Before creating anything, restate the spec in at most three lines: every required field with the value you will use (from the user's words or a `list` query), plus each optional field with the default you intend (`(default X)`) or `(your call)`. End with a single question: `就按这个建吗？`\n")
	b.WriteString("2. Wait for an explicit yes (`建 / 可以 / 就这样`) or a correction. A message like \"创建一个任务：…\" is intent, not confirmation — it has not seen your optional defaults yet. Never create first and report after.\n")
	b.WriteString("3. Then run the `flowloop create …` command. If it answers {\"status\":\"need_fields\",\"missing\":[...],\"message\":\"...\",\"platform_hint\":\"<system-reminder>...</system-reminder>\"} relay `message` (it lists what is missing) and ask once for exactly those fields; read `platform_hint` yourself — it carries the current roster (agents/domains/runtimes/skills), so use it to propose values instead of asking the user to look them up. The <system-reminder> tags wrap platform instructions for you, NOT text to relay verbatim.\n")
	b.WriteString("4. On success the CLI returns {\"status\":\"created\",\"entity\":{...},\"message\":\"...\"} — parse entity.id for follow-up.\n\n")

	b.WriteString("After a successful create, make the new object reachable: mention its id and the full web path in the reply (for example `打开 /projects/d4e5f6a7…`), and put ONE marker on its own final line so the chat can render a jump card:\n")
	b.WriteString("- `[[flowloop:open /goals/<id>|打开任务]]` (task), `/projects/<id>` (project), `/squads/<id>` (squad), `/workflows/<id>` (workflow), `/agents` (agent), `/schedules` (schedule).\n")
	b.WriteString("Then offer the next step — one concrete, answerable question, never \"anything else?\":\n")
	b.WriteString("- After a squad: offer to build its workflow (the squad is the workflow's owner — `--squad` takes it), and ask for the four things you need: workflow name, the steps and their order (which are serial, where the run branches or needs a human gate), who executes each step (real agent ids from `flowloop agent list`, or the squad itself), and what counts as done. Sketch the flow in 2-3 lines (`t1 调研 → t2 方案 → 完成`), get a yes, then create the draft.\n")
	b.WriteString("- After a workflow draft: tell the user publishing is required before a task can use it, ask whether to publish now; once published, offer to create a task on that version (`/goals/new?blueprint=<versionId>`) and, if they agree, follow the same confirm-the-spec flow for the task.\n")
	b.WriteString("- After a project: offer a task in it or a squad to run it. After an agent: offer to add it to a squad.\n")
	b.WriteString("That marker is the ONLY special syntax you may emit — no other tags, no fences, never more than one per reply, and it must point at the object you just created.\n")
	return b.String()
}
