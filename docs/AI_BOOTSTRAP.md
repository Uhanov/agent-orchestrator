# Set up Agent Orchestrator with a coding agent

You can ask a coding agent that has access to your project workspace and terminal to install and configure the submodule, then run the outcome you gave it. Paste the prompt below into the agent while the target project is open.

Before starting, ensure the project is a Git repository. The agent must preserve local edits and stop if a needed provider CLI is unavailable or unauthenticated.

## Staying in the current chat

For passive measurement, start `node /path/to/agent-orchestrator/src/cli.mjs observe --project .` once in a persistent terminal at the project root. Keep the existing chat, model, tools and permissions. Do not inject a setup prompt per task, edit settings, initialize the project or launch another agent. Follow the [scope and telemetry limitations](../README.md#observe-the-existing-chat). No readable events means unknown usage. Do not switch to a paid run to obtain metrics.

The observer automatically prints completion receipts. Match session and turn IDs before quoting them. If the current turn is still open, leave final usage pending. Never attribute a previous completion or a session total to it. Use explicit task links only. Keep verification and owner acceptance separate. No per-prompt instructions, blocking hooks or extra model turn are required. See [completion reports](../README.md#automatic-completion-reports).

Use `doctor --format json` when you need the capability matrix. Keep separate CLI commands distinct from the open chat. Never infer control from observed events, launch a fallback from discovery or treat unknown evidence as permission. Keep concurrent chats separate by session ID. Limited observation reconciles recent files automatically and can miss older chats. No per-request Doctor call is needed.

[Resource Guardian](../README.md#resource-guardian-and-context) is automatic. Relay a new notice once with the evidence and suggested action. Respect `guardian.notify` in JSONL. Keep session, turn and managed usage separate. Do not message the model, kill a process or restart a task in response to a passive warning. Check existing receipts before repeating any work. A slow tool is not proof of a hang. For a managed block, identify the retained candidate and required owner action. Keep technical completion, verification and user acceptance separate.

Native observation does not dispatch subagents. A normal managed run is a separate CLI invocation, shown as Managed. Do not start it alongside the open chat unless the owner explicitly requests managed execution. For an explicit managed run, relay the selected strategy, core roles, specialty labels, their actual configured models, Skills and verification policy. Do not claim distinct specialist models unless the provider configuration selected them. Full requires a concrete planning, risk, scope or parallelization need; task length alone is not a reason.

The observer cannot enforce mandatory controls. Preserve project requirements for independent evidence and managed execution. The following prompt explicitly requests a separate managed job. Complexity alone does not authorize one.

## Reusable setup prompt

```text
Work in the root of the currently open Git project. Set up and run Agent Orchestrator for the outcome I give you below.

OUTCOME: [describe the result you want]
OPTIONAL ACCEPTANCE CRITERIA: [list criteria, or ask me only if needed]
MODEL / PROVIDER PREFERENCE: [provider and available model IDs, or ask me]
OPTIONAL RESOURCE PREFERENCE: [inherit existing settings unless specified]
TOKEN LIMIT: [optional; never exceed the project's configured ceiling]

1. Read the project's AGENTS.md and relevant product, architecture, development, and testing guidance. Inspect git status first. Preserve existing edits; never reset, stash, overwrite, or commit unrelated user work.
2. Check whether tools/agent-orchestrator is already a submodule. If absent, add https://github.com/Uhanov/agent-orchestrator.git at that path. If present, initialize it with git submodule update --init --recursive. Do not update it to a newer commit unless I explicitly ask.
3. Run `node tools/agent-orchestrator/src/cli.mjs doctor --goal "[the OUTCOME above]"` as a read-only preflight. Check configuration and Workspace separately. Resolve a blocked workspace before starting. Treat previous execution evidence as historical and current provider access as unverified. Doctor reports config validation, mandatory final checks, provider-command presence and detected browser tools/projects without running project checks, browsers, installers, configured provider wrappers or model requests. Standalone Codex version and help probes are allowed. It does not claim authorization, model or browser-binary availability. If `.autodev/config.json` is missing, run `node tools/agent-orchestrator/src/cli.mjs init` and review the generated commands. If a browser gate is missing for an explicit browser or responsive outcome, run `node tools/agent-orchestrator/src/cli.mjs setup --preview`; inspect the diff and detected desktop/mobile projects, then use `node tools/agent-orchestrator/src/cli.mjs setup --apply` as the explicit owner authorization. Apply does not install or run anything. Commit the reviewed config before a run. Approved gates are reused in later runs without another approval prompt. If required browser preflight fails, explain the missing evidence before invoking agents. Do not request a new targeted gate for every task. The engine selects focused tests from approved commands after inspecting the diff. Preserve scope and relay missing coverage. Never run independent checks or infer permission for a full regression from risk or documentation. New Smart Setup configs use adaptive Targeted, Standard and Full profiles. The orchestrator selects a profile using goal risk, planned scope and actual changed files; agents cannot select a weaker profile. Include explicit limits such as “only targeted checks” or “do not run the full regression suite” in goal text. A limit that prevents required safety evidence must produce BLOCKED/PARTIAL, never silent acceptance.
4. Ask me for any unresolved product behavior, provider/model, or budget decision. Do not invent model IDs, access credentials, prices, or acceptance requirements. Keep critical work on a capable owner-approved model. Do not change project code during setup.
5. Run this one task directly with --goal; do not create or edit a backlog entry for a one-off request. Add a backlog item only if I explicitly ask to save the goal for later.
6. Show any setup diff. If the project was clean before setup and the changes are limited to the submodule/config setup, commit those setup files with a clear message. Never include unrelated changes.
7. Confirm that the configured provider command is installed and authenticated. A coding agent currently open in this editor is not automatically a provider adapter: the orchestrator invokes the configured CLI or trusted JSON CLI wrapper. If that executable is unavailable, stop and tell me what is missing.
8. Display the Agent Orchestrator heading at launch. Relay the execution.selected summary before the first agent call, including mode, reason, roles, first model, selected Skills and verification policy. Relay actual phase changes and significant events if your tool streams output; otherwise use the available saved status and compact final report. Do not copy raw logs or simulate activity. Start the requested outcome with `node tools/agent-orchestrator/src/cli.mjs run --format chat --goal "[the OUTCOME above]"`. Do not start a second run if one is active. For detected Playwright projects, the report records the selected profile, executed spec and projects/viewports, screenshots, browser errors and overflow results, skipped checks and reasons. Screenshot capture is evidence, not proof of visual quality; report visual review as not performed unless the provider contract supports image analysis and an independent reviewer actually inspects it. If the run blocks, show the reason and wait for my answer; do not silently relax the budget, checks, scope, or safety rules.
9. When the run finishes, show the branded compact report using report RUN_ID --format chat and the command to inspect the private detailed report. Do not push, merge, or deploy. Leave integration of the candidate branch to me.
```

The prompt deliberately asks for only decisions the agent cannot safely infer. Backlog entries are optional and are only needed when you want to save goals for future runs. To run a saved approved backlog goal, omit --goal and use node tools/agent-orchestrator/src/cli.mjs run.

## What the agent can do

The coding agent can use its terminal tool to run the setup and orchestration commands, review generated configuration, launch the requested goal directly, and summarize the run. For managed work preserve the owner’s installed adapter and login. Follow the [provider setup](../README.md#provider-adapter-contract) and inspect Doctor capabilities before requesting parallel workers or reasoning effort. A trusted JSON CLI adapter needs no Codex installation or configuration. Passive observation currently reads only Codex history. Merely opening another coding agent does not make that agent available as an orchestrator provider.

Let the orchestrator choose the project-local candidate directory. If access fails, relay the specific diagnostic and inspect the saved run before retrying. Preserve existing worktrees and owner edits. Keep the requested sandbox unchanged. The orchestrator creates a local candidate branch and worktree. It does not merge or push the candidate. Inspect its final diff and report, then integrate the branch deliberately.

## Presentation Layer for every coding chat

Always use `run --format chat` (or `supervise --format chat` / `resume RUN_ID --answer ... --format chat`) when invoking the orchestrator on behalf of the user. Display **Agent Orchestrator** at launch, then relay phase changes and significant agent, verification, budget, retry and owner-action events as the client exposes them. Do not copy raw provider logs, synthesize agent activity, estimate completion percentages or claim acceptance before the orchestrator returns Completed. When the client buffers terminal output, show available intermediate status via `status --format chat` and the compact final report via `report RUN_ID --format chat`. Use the private legacy report to inspect the specific blocker and communicate the relevant reason without exposing credentials, prompts or raw logs. Preserve unknown metrics as unknown; a completed provider call alone is not accepted work. No separate user request for presentation is necessary.


### Adaptive execution and Skills

Pass the original goal and owner limits through unchanged. Let the engine choose Direct, Standard or Full. Do not add a separate planning, model selection, skill selection or review call. Execution mode does not authorize full regression. If the event stream is unavailable, use recorded run data. Never invent work by a missing role.

Prefer native discovery of relevant local Skills. The optional registry works without a separate activation prompt. Keep selected, supplied and provider-confirmed use distinct. A supplied skill or reference does not establish that the agent used it. Do not install a library or read an entire catalog into chat to start a task.

### Evidence-based adaptation

The managed engine can use bounded local project receipts to route a later eligible task. Relay the displayed baseline/adaptation reason and sample count. A model change is limited to already configured tiers, exact task profile, owner-configuration fingerprint and reasoning effort, at least five fully metered technical passes per arm, and a 10% lower median token count. It does not change model or effort in the open native chat. High/critical risk and Quality First do not downgrade. An evidence-based Direct-to-Standard upgrade also requires five comparable runs per mode, repeated Direct failures, all Standard technical passes, no extreme token outliers and at least 10% fewer total tokens per successful run. Owner-required roles, checks, limits and permissions always win.

The owner can turn future adaptive decisions off with `"adaptation": {"enabled": false}` in `.autodev/config.json`. Existing runs and the analytics report remain available. No setting is rewritten automatically.

Execution Analytics does not equate `ready` with user acceptance. Only an explicit owner label marks acceptance. Keep raw, cached and uncached input distinct; cached input is included in input and total once. Report prompt bytes as full managed request size, not marginal overhead against Codex. Token counts are not dollar prices. If usage, effort, history, task links or acceptance are unknown, preserve that uncertainty and leave deterministic routing in place. `stats --format chat` provides a compact comparison; JSON supports offline analysis. It is not necessary to run stats before each task.


### Recovery

On a block, show the recorded failure category, retained work, remaining weighted budget and specific next action. Use the existing run ID. Inspect the private report to distinguish a provider pause, policy conflict, failed check and incomplete implementation. Never paste prompts, raw logs or secrets. Keep partial edits untouched. Resume only with the owner's relevant guidance. A committed verification-only correction in the original checkout can be applied on resume. Never infer permission to change model, sandbox, budget or mandatory checks.

Report input and output separately when available. Cached input is a subset of input. The weighted charge is an internal policy. The next response can overshoot the remaining budget. Stop at confirmed acceptance and leave optional polish for a separate owner request.

For a supervised observer use `observe --status --format json` to retrieve the latest stored completion without scanning history. Check health, project, session and turn identity before quoting it. The current reply remains pending until its terminal event. Let the running observer deliver the report. Never start another observer for each task.

When the user asks for project statistics, run `autodev stats --project PROJECT --period 7d --format json` (or `node /path/to/agent-orchestrator/src/cli.mjs` in place of `autodev`). Use the requested period, explain unknowns and distinguish user acceptance from agent completion. For a dashboard, write a new local file with `autodev dashboard --project PROJECT --period 7d --out FILE`. Never infer savings from raw usage.

For a past request use `autodev stats --recent 10` then `autodev stats --task ID`. Use the turn delta and its coverage. Never substitute the session meter for an unknown turn. Check observer heartbeat separately from completion time.
