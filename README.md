# Agent Orchestrator

**AI Development Efficiency Layer**

Token Efficiency First · Execution Speed First · Measurable Savings · Minimum Human Intervention · Quality Preservation · Provider Agnostic · Zero Configuration where possible

The Native First approach keeps the current coding agent working in its existing conversation. Protect the owner's scope, measure the full cost of an accepted outcome and add help only for a demonstrated need. Task difficulty alone never justifies another model call.

**What ships today.** The dependency-free Node CLI observes local Codex events while your existing chat continues working. Managed `run` and `resume` retain their verification and Git policies. Even managed Direct starts a separate provider invocation. See the [migration gates](docs/ROADMAP.md) for future controls.

Checkout Direct matched the saved baseline output with 8.11% more tokens. The duplicate gate was fixed locally. Standard and Full still lack live acceptance. The [comparison protocol](test/fixtures/reliability/README.md) is not evidence of savings.

For a goal such as `do not commit`, successful verification leaves the reviewed changes staged in the candidate worktree. Locate it with `git worktree list` using the reported branch, then inspect `git diff --cached` there. The branch HEAD alone does not contain these edits. Explicit negative clauses such as `use no dependencies` remain in the agent instructions while routing evaluates the requested changes.


## Quick start

Managed tasks and the [Benchmark Suite](docs/benchmark.md) share the same provider contract. Choose an installed agent through a trusted JSON CLI v1 wrapper or use the built-in Codex CLI adapter. Only passive history observation currently requires Codex events.

### Observe the existing chat

With Node.js 22+ and readable local Codex history, start once in a terminal in your project and leave it running.

```sh
node /path/to/agent-orchestrator/src/cli.mjs observe --project .
```

Continue working as usual. No setup in the target project, extra prompts, provider calls, tests or worktrees. Ctrl+C stops observation. Use `--once` for one snapshot or `--format jsonl` for counters. The companion process reads local JSONL under `$CODEX_HOME/sessions` (default `~/.codex/sessions`). It inventories names at startup, prefers `CODEX_THREAD_ID`, otherwise looks for the most recently modified matching workspace. Only `threadMatch: true` confirms the inherited chat identity. Session totals can span unrelated tasks. Use `stats` for retrospective analysis.

Directory notifications follow multiple chats by session ID. Only exact canonical workspace matches qualify. Nested or ambiguous workspaces are skipped. The observer never infers foreground focus, task identity or client shutdown from file activity. A quiet session can resume. Stop the observer with Ctrl+C and restart it to reuse saved cursors.

When recursive notifications fail, `scope: limited` uses directory and file subscriptions where permitted. Every 30 seconds it reconciles the sessions root, current local date, known sessions and up to 16 recent filenames from startup. It does not recursively rescan history. If all notifications fail, changes to older untracked rollouts outside these paths may be missed. Updates read appended events with a short boundary check. The observer saves counters and cursors under `~/.cache/agent-orchestrator/observe-v4` or uses memory when storage is unavailable. It never writes to the conversation.

#### Request history and observer health

Run `autodev stats --recent 10` for timestamped native turns and managed tasks. Use `autodev stats --task ID` with a turn, session, linked task or run ID. Add `--format json` for receipts or `--format chat` for Markdown. Titles use model and route metadata to keep conversations private. Native completion leaves acceptance unknown. Explicit task IDs alone link turns within a session. Query time filters use UTC.

`observe --status` distinguishes a live idle observer from an active turn. Compare heartbeat, source check and event times with the last completed ID. A quiet source can keep the same completion for hours. Source failures are retried during reconciliation. Restart through the existing service manager only if needed. The compact cursor retains the latest receipt and deduplication index. Stats reconstructs history from the original logs and merges split rollouts by turn ID. Keep those logs available.

The raw session meter in observer diagnostics may predate the current file. Stats uses deltas at turn boundaries and keeps unbounded turns unknown. Comparison distributions require linked complete records. No cache ratio proves savings or subscription consumption.

#### Automatic completion reports

Leave the observer running. Each matched terminal event produces a compact receipt in the terminal. Use `observe --format chat` for Markdown, `--format jsonl` for streaming or `observe --once --format json` for the latest completed turn of the selected conversation. A snapshot during an active turn can show an earlier completion. Compare the turn ID and end timestamp. A cold start reconstructs the latest receipt, subsequent starts catch up from retained cursors. Startup checks recent files, so an older inactive chat may need a new event or a matching thread ID. Keep one observer per project.

`stats --format json` exposes `turns` and `linkedTasks` alongside session records. These views overlap. Never sum them together. Only explicit task IDs within one project and session link turns. Linked durations sum observed turn durations. Provider completion alone leaves technical verification and user acceptance unknown. Child counts do not establish independent child usage. Commands recognized as checks are observations only. Warning counts cover detected repeat warnings. Passive mode cannot prevent actions. Unknown fields use the row's unknown reasons. A missing opening meter, reset or missing fresh usage can make the turn unmetered. Model changes can produce mixed attribution. Identified increments are deduplicated. A terminal receipt uses evidence available at the terminal event. Later unlinked usage stays outside that receipt.

CPU and processing time describe the update batch, RSS and cumulative cache writes describe the observer process. Replay time excludes historical agent work. The observer adds zero provider calls, prompt bytes, checks and worktrees. These figures alone cannot demonstrate savings. No hooks are installed. The [Codex Stop hook](https://learn.chatgpt.com/docs/hooks) can run before final telemetry. Avoid blocking it or requesting continuation for reporting. The supported local integration here is the persistent observer. No post-turn message injection into the existing chat is assumed.

### Explicit managed execution

See [Staying in the current chat](docs/AI_BOOTSTRAP.md#staying-in-the-current-chat) before choosing managed setup.

Requirements: Node.js 22+, Git, and a configured coding agent using the built-in adapter or implementing the [JSON CLI contract](#provider-adapter-contract).

### AI coding chat (recommended)

Open your project in a coding agent that can read and edit the workspace and run terminal commands. Ask it to install and configure Agent Orchestrator, then run your task:

```text
Set up Agent Orchestrator in this project using tools/agent-orchestrator/docs/AI_BOOTSTRAP.md, then run this task: [describe the outcome]
```

The agent can add the submodule, inspect project rules, initialize and review the checks configuration, and start the task directly without creating a backlog entry. For the full reusable prompt and safety steps, see the [AI-assisted setup guide](docs/AI_BOOTSTRAP.md).

The orchestrator still needs an authenticated provider CLI, such as Codex CLI, or a trusted JSON CLI adapter. An AI chat with workspace access does not automatically make its model available as an orchestrator provider.

### Command line

Add the repository as a Git submodule once, then initialize the project configuration:

```sh
git submodule add https://github.com/Uhanov/agent-orchestrator.git tools/agent-orchestrator
node tools/agent-orchestrator/src/cli.mjs init
```

If the submodule is already recorded in the project, initialize it with `git submodule update --init --recursive` instead. The initializer suggests existing Node.js scripts and package-manager setup, Rust checks, or Go checks. It does **not** execute project commands or replace existing configuration. For other stacks, select `--preset generic` and configure checks manually. Review the generated `.autodev/config.json`, including at least one terminating final check.

For a custom agent, replace the generated `codex` block with the [provider block](#provider-adapter-contract). Install the wrapper outside the repository. Use the agent’s existing local login if it works noninteractively under the requested sandbox. Never put credentials in configuration or argv. Run `node tools/agent-orchestrator/src/cli.mjs doctor --format json` to inspect declarations and executable availability. Doctor cannot attest to authentication or wrapper enforcement.

Commit the submodule and configuration, then run a task directly:

```sh
git add .gitmodules tools/agent-orchestrator .autodev
git commit -m "chore: configure autonomous development"
node tools/agent-orchestrator/src/cli.mjs run --goal "Describe the outcome to achieve"
```

For interactive CLI setup, run `node tools/agent-orchestrator/src/cli.mjs chat`. It asks for the goal, model IDs, run mode and token ceiling. Leave the goal blank to select an approved backlog item. The CLI works in a terminal; the AI coding chat flow above is the recommended setup path.

Alternatively, from a standalone cloned orchestrator directory run `npm link` to install the local `autodev` command, then work from the target project's root. This is a local package; npm registry publication is not implied.

### Noninteractive CLI commands

```sh
autodev doctor
autodev doctor --goal "Adjust the responsive settings UI"
autodev setup --preview
autodev setup --apply
autodev run --goal "Find and fix reproducible settings synchronization regressions"
autodev run
autodev status
autodev report
autodev resume RUN_ID --answer "The expected behavior is..."
autodev release-plan
```

Use `--project /path/to/target` from anywhere. Without an explicit goal, the highest-priority not-yet-started approved backlog item is chosen. One run handles one goal and a bounded sequence of tasks. It does not merge or push.

### Workspace preflight

Run `autodev doctor --goal "…"` from the repository or a subdirectory. Doctor reads local state and may invoke the standalone Codex CLI for help and version only. It never runs project-configured provider wrappers, model requests, setup commands, tests or browsers.

| Signal | Evidence |
| --- | --- |
| Configuration | Config validation, required final commands, provider executable and browser coverage for the requested goal |
| Workspace | Git root and HEAD, pending operations, run lock, clean tracked and untracked status, readable regular index files, private run storage and candidate parent access |
| Execution | Current provider access remains `UNVERIFIED`. A separate previous-run confirmation requires an accepted run with matching checkout, parent, base and configuration, final evidence and a clean registered candidate. |

Exit code 0 means the static checks passed. Code 1 calls for attention and code 2 indicates a project or config inspection error. Before the first model call, the runner checks the actual candidate after setup. It opens the configuration for reading, checks tracked regular files and creates, reads back and removes an exclusive temporary file for Developer. It rechecks declared write scopes and the executable in the candidate before dispatch. Planning, review, discovery and supervision require read access only. Parallel workers pass admission before the batch reserves calls.

The probes run with the local orchestrator's permissions. Codex receives the canonical working directory via cwd and `--cd`. Trusted JSON CLI adapters receive the same cwd and `workspace`. Both receive the role sandbox contract. A provider can impose additional restrictions or lack authorization. Local checks cannot prove provider-side access. No sandbox permissions are requested automatically.

`autodev setup --preview` is the read-only Smart Setup extension path for an existing `.autodev/config.json`. It inspects browser manifests, conventional config files at the project root, test/spec files, project names/devices/viewports, literal routes and Playwright `webServer` settings. It distinguishes a declared package from a locally installed CLI. It proposes a Playwright gate only when it can confirm desktop and mobile projects, a real Playwright test spec and route, and a loopback server command whose port and host can be made dynamic without shell evaluation. Cypress and incomplete configurations are reported with the missing evidence; multiple or nested workspace configs require owner configuration in this version. The orchestrator does not guess a server command or install a browser.

`autodev setup --apply` is the explicit owner trust action. It adds only detected QA settings and gates, preserves existing setup, checks, quality gates and user options, refuses config races, and is idempotent. It runs no project command and installs nothing. `.autodev/config.json` remains protected from task agents. Review and commit the config change before starting a run; already-approved gates are reused without a per-run approval question.

### Intelligent verification

Smart Setup creates new configs with `"verification": { "mode": "adaptive" }`. The orchestrator selects a profile from goal risk, planned scope, and actual changed paths:

- **Targeted** uses applicable configured gates and focused tests derived from approved runners. Visual criteria need a matching browser/runtime gate or explicit review evidence; a profile name does not claim that a screenshot was inspected.
- **Standard** includes Targeted and Standard gates, existing per-task checks such as lint and typecheck, and configured affected-module tests.
- **Full** includes every profile's gates and all existing mandatory final checks, including legacy `checks.final` commands.

Owner-defined `quality.gates` may set `"profile": "targeted"`, `"standard"`, or `"full"`; an omitted profile is treated as Full. Smart Setup only assigns lower profiles to explicitly named changed/targeted or unit/affected scripts it found in the project manifest. Generic `test` and `build` remain Full. Detection only reads scripts and does not execute them.

Use `targeted` (alias `targeted-only`) to cap a run at directly affected checks. Adaptive risk may require Full, but the engine waits for explicit permission through `verification.mode: "full"` or a direct request such as “Run the full regression suite”. Recognized restrictions in the goal, committed AGENTS.md and .autodev/rules.md take precedence. Keep machine-enforced restrictions in owner configuration. Free-text parsing recognizes common English and Russian phrases and cannot interpret every policy. Legacy configurations retain mandatory checks. Recognized broad suites and builds without permission are withheld and mandatory gaps block acceptance.

The engine reads the base commit's manifest, test configurations, test paths and documentation hints. README and testing guides cannot authorize a command. An approved `checks.final` entry such as `["pnpm","run","test"]` with a literal `"test": "vitest run"` and no lifecycle hooks allows adding a tracked test path. The original suite stays off under Targeted. Shell chains, unknown wrappers, model suggestions and candidate-added entry points cannot generate gates. Existing configured commands and project test code still require owner trust.

- Node test, Vitest and Jest use reverse imports, common src aliases and filename matches. Pytest uses simple imports and names. Go uses the changed package and Cargo uses matching integration test targets. Smart Setup also recognizes pytest.ini and pytest in pyproject.toml.
- CSS and isolated Vue/Svelte style edits skip automatic functional testing. UI, API, data, configuration and infrastructure changes use the diff and risk domains. Explicit browser or responsive coverage still requires configured evidence. Discovery never provisions browsers or proposes simulations.
- Matching is heuristic. Dynamic imports, custom aliases, large source files (over 512 KB), generated tests and cross-package dependencies can need explicit gates. Inspection cannot replace required runtime evidence. Missing tests allow implementation, with coverage gaps reported and missing mandatory evidence blocking acceptance.
- A focused success can be reused for identical tree, gate ID, scope and argv in the same execution. Runtime evidence and legacy final checks retain freshness requirements. A temporary failure (exit 75) gets one local retry within the remaining time budget. Ambiguous execution stops verification. Agents receive receipts without successful logs.

## Supervised development

Opt in when a goal is broader than a known implementation task:

```sh
autodev supervise --goal "Find and fix reproducible settings synchronization regressions"
autodev chat --supervise
autodev queue
autodev report
```

Supervised development uses the same isolated candidate branch, quality gates and shared run budget.

1. A read-only discovery agent proposes concrete defects and improvement candidates. Each must reference a tracked regular file and an exact source excerpt in the committed snapshot. This verifies provenance, not correctness of the diagnosis. Duplicates are removed. Findings are recorded with in-scope/out-of-scope/owner-required labels; they do not grant authorization.
2. The planner builds a task queue for the original owner-approved goal. Out-of-scope findings are report-only; decisions that change product behavior, design, dependencies, permissions, budget or external services still require owner action.
3. The normal developer/check/reviewer cycle runs each task. When the queue drains, a read-only supervisor can append necessary work, ask for a decision, or indicate readiness for the independent final gate. It cannot remove tasks, change accepted criteria, exceed limits, commit or approve its own changes.
4. The final gate retains all existing checks and criterion evidence. An unresolved supervisor decision blocks acceptance even on resume. A successful supervisor decision is not acceptance.

Optional owner configuration (defaults shown):

```json
{
  "supervision": {
    "maxFindings": 10,
    "maxReplans": 2
  }
}
```

All additional calls consume the existing maxAgentCalls, token and time budget. Findings and checkpoint calls have separate bounded counts (1–50); tasks share maxTasks. Discovery/supervisor use the planner model by default. They can be separately configured via the discovery and supervisor entries in the adapter model map. Unknown usage or uncertain side effects require inspection and a new metered run, not automatic retry.

### Queue dependencies

Approved backlog goals can declare `"dependsOn": ["earlier-goal-id"]`. The queue rejects unknown dependencies and cycles. A dependency is satisfied only when an independently accepted candidate's exact commit is an ancestor of the current target HEAD and the earlier goal still matches its accepted specification. Mere branch readiness is not integration; squash/cherry-pick is intentionally not inferred. `autodev queue` shows eligibility, blockers and latest run. One invocation still handles one approved goal, not an unbounded daemon or automatic multi-goal merge.

## Autonomous runtime QA

A runtime gate is an additive quality gate that starts a fresh local application on a generated loopback port, waits for an HTTP readiness endpoint, runs an owner-approved scenario, captures declared artifacts, and terminates the process group. It uses the same worktree, time budget, gate receipts and independent review as other checks. No browser framework or browser binary is installed by the orchestrator.

Auto-generated Playwright gates run only the detected spec file in detected desktop/mobile projects. For that run only, a temporary config beside the project config overrides `baseURL`, disables Playwright's second `webServer`, and redirects output into the private QA directory; it is removed even if the gate fails. After the spec, the existing Playwright API visits only literal routes found in that spec at the configured projects' viewports, saves screenshots, and reports page/console errors and horizontal overflow. Cypress is detected and described, but automatic runtime setup requires a separately owner-approved `qa.start` command because Cypress has no standard `webServer` config contract. Missing CLI/browser binaries fail the gate; nothing is installed automatically.

Example for a Vite application that already has Playwright configured (adapt the commands, readiness path and actual scenarios to your project):

```json
{
  "qa": {
    "start": ["npm", "run", "dev", "--", "--host", "{host}", "--port", "{port}", "--strictPort"],
    "readyPath": "/",
    "readyTimeoutSeconds": 30,
    "baseline": true
  },
  "quality": {
    "gates": [
      {
        "id": "browser-journey",
        "scope": "browser",
        "stage": "both",
        "runtime": true,
        "argv": ["npm", "run", "test:e2e"],
        "artifacts": ["home.png"],
        "domains": ["ui"]
      }
    ]
  }
}
```

- Runtime commands receive a generated loopback `AUTODEV_BASE_URL`, `HOST`, `PORT`, `NODE_ENV=test` and private `AUTODEV_QA_ARTIFACT_DIR`. Standalone start argv tokens `{host}`, `{port}`, `{baseUrl}` are substituted without shell interpolation. Startup scripts must honor the interface and fail on port conflict. The port is selected dynamically, not reserved through application startup.
- Readiness is a bounded HTTP 2xx probe on loopback; redirects are not followed. Each gate has a fresh runtime and output directory. Commands may not daemonize; cleanup uncertainty blocks the run. POSIX is supported; runtime QA fails closed on Windows.
- The runtime environment inherits a small toolchain allowlist, not arbitrary secret environment variables; optional `qa.env` supplies explicit fixture settings. This is process/worktree isolation, **not an OS/network sandbox**. Use trusted commands, disposable databases and mock integrations; do not use production credentials or services. Commands must bind only to loopback.
- Browser gates must declare at least one artifact; other runtime gates may declare up to eight relative file paths. Auto-generated gates capture one screenshot per detected project/route and check horizontal overflow, page errors and console errors. Artifacts must be nonempty regular files (up to 20 MiB each), under the private artifact directory, without symlink/hardlink escapes. Receipts store sizes and SHA-256 hashes, verified again before acceptance. A screenshot or hash is provenance, **not a visual quality verdict**.
- Optional baseline runs all configured runtime gates on the original tree before planning. Failed baseline scenarios are evidence for discovery/planning, not acceptance. Runtime gates are never cached; final acceptance requires a fresh final-stage runtime receipt for runtime verification (use `stage:"both"` for affected criteria).
- Readiness time, elapsed scenario/lifecycle time, server log, scenario log, selected profile, tested file, project/viewports, screenshots, browser errors and overflow findings are in private run history and report. Independent image review is marked `not-performed` unless a future provider contract actually supports image input. Never share unredacted artifacts.
- [Browser example](examples/browser-qa/) uses an existing target project's Playwright installation. It is a starting point, not comprehensive UX coverage: extend with real journeys, accessibility assertions, screenshots and video/trace capture. A reviewer must inspect relevant evidence before making visual claims.

Runtime QA is optional. The target project supplies the application, scenarios, visual comparison tools and isolated test data.

## Multi-agent runtime

Parallel development is opt-in in the committed project config; omit the section for sequential execution:

```json
{
  "parallel": {
    "maxWorkers": 2,
    "tokenReservePerWorker": 30000
  }
}
```

Use the same `autodev run`, `autodev supervise`, or `autodev chat --supervise` commands. The planner supplies a topological task list with `dependsOn` (one-based indices of earlier tasks) and `paths` (exact repository-relative files or directory prefixes). Empty scope means sequential. The scheduler rejects unknown/future/self dependencies, admits only contiguous ready tasks with non-overlapping claims (including case-insensitive prefix overlap), and never dispatches more than 2–4 owner-configured workers. Semantic dependencies still require a correct plan and independent review.

- Each worker gets its own Git worktree/branch at the same integration commit. Owner-configured setup runs in each worktree; developers prepare patches concurrently. No agent commits, merges or declares acceptance.
- The parent reserves all calls before dispatch, waits for all results and meters their combined usage. Worker patches are rejected before integration if a worker fails, usage is unknown, or actual paths exceed the declared scope/protected-file policies.
- A prepared patch is hashed and checked against its worker snapshot. Patches are applied in stable task order to the clean integration worktree, checked for conflicts and exact changed-path content. All existing task and final gates, runtime QA and independent reviewer checks run on the integration candidate; only accepted tasks receive orchestrator commits.
- Repairs remain inside a declared nonempty path scope. Scope changes, conflicts and uncertain integration outcomes stop for owner inspection, not force-apply or silent conflict resolution. Worktrees/worker branches are retained, never silently deleted; use private run reports to inspect them. Supervisor extensions and synthetic final repair tasks remain sequential.
- Parallel dispatch shares the original deadline, task, attempt and call/token limits. The positive token reserve is **an admission estimate**, not a provider-enforced cap; concurrent calls may overshoot the reported-token threshold together. No further work is dispatched after the threshold is reached, and a wave that exhausts budget cannot be integrated. Keep parallel mode disabled if that temporary overshoot is unacceptable. Calls also reserve capacity for reviews and final review.
- A failed wave never bypasses acceptance. Unknown usage or uncertain side effects require a new metered run. Known rejected proposals can be inspected with owner guidance; parallel dispatch is disabled for that run. Resuming with new owner guidance abandons all unaccepted prepared proposals and continues serially.

### Provider adapter contract

Projects without a provider selection retain the built-in Codex CLI default. For a different coding executor, an owner-installed, trusted wrapper can implement the version-1 JSON CLI contract:

```json
{
  "provider": {
    "kind": "json-cli",
    "command": ["node", "/absolute/path/to/trusted-adapter.mjs"],
    "trustedAdapter": true,
    "capabilities": ["read-only", "workspace-write", "structured-output", "usage-reporting"]
  }
}
```

The four capabilities above are required for managed execution. Add a stable `name` for attribution. Declare `parallel` for concurrent workers, `reasoning-effort` for optional `provider.effort`, and `cached-input` or `tool-calls` when reporting those metrics. Return optional `usage.cachedInputTokens` as a subset of input and `toolCalls` at the envelope root. Missing counters and model inventory remain unknown. Benchmark adapters also need [direct execution and model selection](docs/benchmark.md#provider-selection).

The wrapper gets `--request /private/path/request.json` (version, role, model, sandbox, workspace, prompt, schema, responsePath, timeoutMs). It must execute only the requested role in the specified workspace, implement the requested read-only or workspace-write sandbox and report usage in its output file:

```json
{"version":1,"value":{"status":"implemented","summary":"Updated feature","question":""},"usage":{"inputTokens":1200,"outputTokens":400}}
```

The `value` must match the request's role-specific schema; missing/invalid usage, failure or invalid output blocks continuation. Set role-specific models in `provider.models`. Legacy `codex.models` remains a fallback when that map is absent. Capabilities are an explicit trust declaration, **not proof** of sandbox implementation: audit wrappers before use, keep them outside the candidate worktree, and protect any in-repository support files. Other coding executors can integrate through this contract using a compatible trusted wrapper.

## Product strategy

Agent Orchestrator is an AI Development Efficiency Layer. Its value is demonstrated by lower total effort or elapsed time for an equally verified outcome, including retries, corrections, human intervention and orchestration overhead. Agent count and feature count are not success measures. Use the existing coding agent directly for local work, prefer deterministic tools and add roles, models or parallel work only when evidence supports a benefit. Parallelism must account for coordination, conflict and integration costs. Keep mandatory verification and security intact. [Architecture and efficiency audit](docs/ARCHITECTURE.md) documents the decision boundaries and remaining measurements.

## Target architecture

### One owner request, one execution authority

Start with the unmodified request, project rules and current session. Preserve model, effort, context, tools, Skills and follow-up history. The host agent plans, edits and tests within its existing authority. A local policy check identifies required evidence and actions that must remain under owner or engine control. A host that cannot enforce mandatory controls is ineligible for those actions. Observation never grants permission to edit, execute checks, accept or commit.

For each required outcome, check existing evidence first. Prefer the host's available native ability, then a deterministic local tool. Delegate only a remaining concrete obligation such as independent review, required specialist expertise or owner-requested parallel work. Record the gap, expected benefit, added budget and completion condition. Complexity may raise evidence requirements but cannot select another agent. Missing optional capabilities trigger no work. Preserve mandatory gates, sandbox, data boundaries, budgets and explicit owner restrictions. Block the affected action if there is no authorized way to satisfy it.

Integration order depends on the operation. Use the existing conversation when the host supports it. Otherwise observe accessible events or history while the user continues in chat. Use a documented API or MCP operation only for the specific authorized action. A CLI process is a new invocation unless continuity is proven. Disclose that boundary and its cost before using it. The standalone managed engine remains available when explicitly chosen or required and authorized. Never silently replay an active goal. Failure, rate limits and permission denials are not requests for another provider.

### Capability Discovery

Run `autodev doctor` for a summary or `autodev doctor --format json` for the versioned `discovery` registry, even without managed configuration. The exit code still reflects managed preflight. The `capabilities` rows describe the passive chat surface. Separate CLI evidence appears under `cli`. Each row distinguishes `client`, `observe`, `initiate`, `control` and `managed`. A supported managed alternative identifies a module subject to its own authorization and runtime gates. The passive reader has no write interface. A historical MCP event does not grant tool access.

`observe --format jsonl` includes session-scoped discovery without running CLI probes. Doctor reads a snapshot and cannot attest to a running watcher. File cursors survive restarts. CLI help is reused within the process, keyed by executable metadata, workspace, configuration metadata, arguments and environment. Doctor reevaluates workspace and policy each time. The resolver returns Native for a supported required operation, Managed only when allowed and available, otherwise Unavailable. Optional work returns Not Required. Resolution never dispatches anything. Other client adapters can supply the same evidence contract. Claude Code and Cursor are unverified.

| Status | Evidence and decision |
| --- | --- |
| supported | A version-matched documented interface or observed operation establishes the specific ability and prerequisites are satisfied. Use only if required. |
| unsupported | An authoritative contract explicitly excludes the operation. Consider alternatives only for a real need. |
| unavailable | An otherwise known operation is currently blocked by configuration, permissions, authentication, missing executable or runtime limits. Report the reason. |
| unknown | Evidence is absent, stale, contradictory or insufficient. Do not rely on it for mandatory work. |

Read trusted manifests, local help/version flags, configuration and already available runtime receipts. Do not issue paid probes, read credentials or test access by widening permissions. Distinguish planning from implementation, session identity from continuation, context visibility from mutation, native subagents from parallel scheduling, Skills discovery from activation, MCP discovery from tool authorization, tool use from test execution, independent verification from self-checks, model selection from effort control, live from terminal usage, process ownership from cancellation, and retry from checkpoint recovery.

**Current adapter boundaries.** In this repository `providers.mjs` inspects Codex flag placement. `roles.mjs` starts ephemeral structured jobs. `exec` help or a saved session ID proves neither attachment to an active editor conversation nor control of internal tools. `analytics.mjs` reads available local rollouts. It cannot stop the host. The trusted JSON CLI contract exchanges a request and response with declared sandbox, structured output and usage capabilities. Its declarations do not establish native sessions, independent review or streaming. Doctor separates configuration and workspace evidence. No current adapter guarantees live token enforcement, native delegation, provider-wide cancellation or MCP access.

### Orchestration on Demand

Passive observation reports the existing chat as Native. It cannot attach assignments or manage its subagents. A normal managed run is clearly labeled Managed and uses a separate provider CLI invocation. Native + Managed is reserved for a future confirmed host interface. Discovery never starts a fallback by itself.

Managed routing uses normalized owner requirements and local project evidence. Direct is available when one coding call and focused evidence cover a bounded change, including connected multi-file changes with relevant targeted tests. Standard uses a developer and reviewer when the supplied scope needs independent evidence. Full adds planning or supervision for explicit owner requests, confirmed high-risk areas, unclear scope or a safe configured parallel plan. Length and complexity alone do not add roles. Mandatory checks and owner limits still apply.

Role assignments are labels carried by the existing Developer contract. A single call can cover several specialties such as Frontend Engineer and UI/UX Designer. The core provider roles, per-role model settings and Skills loader remain authoritative. The display records actual role models and selected Skills. It does not claim per-specialty model routing when configuration only selects by core role.

Configured parallel workers start only for a valid dependency graph with disjoint declared paths, remaining calls and token reservation. Conflicts and dependencies serialize. Each worker receives scoped context and the relevant Skills. Worker results and checks remain behind existing patch, checkpoint and integration checks. A failed worker preserves its checkpoint and results for inspection. Tool use, test running, cancellation, resumption and nested usage are reported only when observed.

### Resource Guardian and context

Guardian runs automatically in `observe`, `doctor`, `stats` and managed execution. No new setup, model or subscription probe. Use `observe --format jsonl` for live evidence and `stats --format json` for historical detail. Text stats show up to five session summaries. Each passive summary describes the latest observed turn. Linked handoffs retain the enclosing turn separately. Session usage may include many unrelated turns. Never add nested or overlapping meters. Missing values are null in JSON and unknown or omitted in compact text.

**Passive** reads the existing Codex event stream. It cannot change context, cancel work or send messages. **Active** requires an authorized managed dispatch with confirmed local budget control. It guards the next dispatch through the existing budget and checkpoint path. Unknown usage requires reconciliation. Hard time, call, token and safety constraints retain precedence. No provider response cap, background termination or new retry is implied. Other host controls remain unavailable.

| Level | Evidence and response |
| --- | --- |
| Normal | New tool results, changed inputs or verified checkpoints indicate progress. Silence alone is inconclusive. An outstanding tool may legitimately run for a long time. |
| Notice | A large result (64 KiB), context growth without a new result or an outstanding tool after errors merits inspection. The 60-second soft window resets on evidence. Time alone cannot establish a hang. |
| Warning | Repeated matching command/result fingerprints, failed attempts, scope conflicts or spend against the existing task estimates warrant a review of inputs and remaining work. |
| Critical | A confirmed block or exhausted explicit budget requires inspecting receipts, scope and the candidate before continuing. |

Notifications are scoped by session, turn and reason. JSONL retains evidence and uses `guardian.notify` to distinguish a new warning. The reader keeps hashed call identities, up to 64 recent action signatures per turn, counters and timestamps. Tool bytes cover observed serialized results only. Missing IDs, truncated output, unobserved edits, opaque shell wrappers and unavailable environment data limit attribution. Repeated reads are inferred from recognizable commands and matching output. This is advisory evidence only. Managed check reuse still requires the existing receipt validation. Legacy matching commands on a tree without input keys are only possible repeats.

Raw tokens include cached input once. Weighted budget units follow owner policy. Neither is a monetary price or subscription balance. Passive rates use a turn delta with known boundaries. Managed rates use summed agent time. Do not mix these denominators. A completed native turn does not prove technical success. Managed sufficiency requires final evidence, passing mandatory gates, a ready checkpoint and no unresolved incidents. Optional polishing never waives safety, security or functional requirements. Owner acceptance remains a separate analytics label.

### Component reuse and boundaries

These are proposed selection boundaries, not new configuration flags. Core resolves obligations, the provider adapter reports available operations, and only the selected executor owns writes. Disabling an implementation never disables its mandatory obligation.

| Layer and existing component | Need and native substitute | Independent activation, inputs and overhead |
| --- | --- | --- |
| Core · contracts, workspace, policy, verification rules | Owner scope, safety and evidence remain authoritative across hosts | Always evaluate applicable rules from the goal, workspace and permissions. Local reads only. |
| Core · resources, tokenUsage, analytics, presentation | Track progress, usage and acceptance from native receipts | Activate each observable signal automatically. Use existing state, counters and event IDs. Bound local I/O and omit unavailable metrics. |
| Native Integrations · providers, Doctor, process, history reader | Discover actual operations and transport receipts | Enable only the matching adapter and probes. Reuse versioned evidence. Avoid launching a CLI for observation. |
| Optional Capabilities · Planner | Native planning usually suffices. Separate planning only for a required deliverable or dependency plan the host cannot supply | Off by default. Pass constraints and dependency boundaries. Costs a turn and additional context. |
| Optional Capabilities · Reviewer | Use native independent review with verified separation. Self-review cannot meet an independence requirement | Enable for a required independent verdict. Supply diff, criteria and receipts. Costs review time and tokens. |
| Optional Capabilities · multi-agent roles and supervision | Prefer native specialists and subagents for a concrete missing skill or separate authority | Select only required roles. Assign provider, model and budget per role. No standing supervisor. Account for dispatch and handoff costs. |
| Optional Capabilities · scheduler and parallel workers | Prefer native parallelism with observable ownership and cancellation | Enable only for independent scopes and a justified latency benefit. Use a dependency graph, write sets and shared budget reservations. Serialize conflicts and verify integration. Parallel work adds coordination and peak spend. |
| Optional Capabilities · worktrees | Use the host workspace when permitted. Isolate unsafe overlapping edits or required candidate reviews | Create only necessary candidates using base identity and dirty-state checks. Setup costs disk and time. Retain unresolved changes. |
| Optional Capabilities · quality gates and runtime QA | Accept equivalent trusted native receipts when permitted | Run only missing or stale required evidence against exact inputs. Fresh runtime checks remain mandatory where required. Cost is tool time and artifacts. |
| Optional Capabilities · Skills | Prefer native discovery and explicit use evidence | Supply a relevant local reference only for a gap. No registry scan or injection when redundant. Measure added bytes. |
| Optional Capabilities · checkpoints | Prefer supported session recovery | Save minimal missing tree, policy and receipt references for interrupted managed work. No duplicate conversation storage. Costs local persistence. |
| Optional Capabilities · model routing | Preserve host model and effort | Managed calls may select a configured lower tier only after five complete technical passes for both exact project/task/model/effort cohorts and a 10% lower median token use. Critical/high-risk and Quality First routes do not downgrade. |
| Legacy Compatibility · engine, roles, CLI, schemas | Preserve existing Direct, Standard, Full, JSON CLI, event and resume contracts | Explicit managed runs use the existing state machine and its costs. Resume with the original execution semantics. |
| Experimental · API/MCP bridges, editor integrations | Evaluate only against supported interfaces and paired evidence | Disabled until validated. Native chat control is not available through the current Codex history adapter. |

## Adaptive execution

The following describes the current managed engine. Use ordinary goal text with the existing run command. For example, `autodev run --format chat --goal "Change padding to 16px in cart.css"`. No routing config, backlog or separate planning request is needed. The usual provider and approved project checks still apply. Smart Setup can detect them from a supported project.

| Execution | Initial roles | Evidence |
| --- | --- | --- |
| Direct | Developer | One tracked UI or documentation target. The engine compares an exact literal or CSS declaration change, or requires a focused failing assertion to pass after editing. |
| Standard | Developer, Reviewer | Bounded change such as a calculation. Task review carries to final acceptance on the same tree with unchanged receipts. New final checks can require a second review. |
| Full | Planner, Developer, Reviewer | Structured, unclear, risky or cross-module work follows the existing plan and independent final review. Supervision and parallel planning still require owner configuration or invocation. |

The initial summary shows the route, reason, roles, first requested model, selected Skills and verification policy. Execution mode and verification level are independent. Full execution never grants regression permission. Direct still runs applicable gates and checks scope, file mode, tree identity, budgets and commit parent. Missing proof blocks acceptance. An explicit no-commit instruction permits verified staged completion without a commit. Put mandatory review requirements in project rules, for example “Independent review required” or “Mandatory Planner”. Text matching is conservative and cannot interpret every instruction.

The existing resource tiers select models within owner configuration. Without tiers the role override or provider default applies. There is no model enumeration, price lookup or new model ID. See [optional local Skills](docs/AGENT_SKILLS.md) and [fixture measurements](test/fixtures/reliability/README.md).

Managed routing can use local project receipts without another analysis call. Repeated, completely metered one-task runs with the same task type, domains, owner configuration and project-rule fingerprint, model and reasoning effort can upgrade a repeatedly failing Direct route to Standard when both cohorts have five runs, all Standard runs pass technically, and Standard costs at least 10% fewer total tokens per successful run. Highly dispersed token samples are rejected. Model adaptation considers only owner-configured tiers, low/medium risk, first attempts and five technical passes for both model cohorts; it requires at least 10% lower median reported tokens and never changes Quality First. These are technical results, not user acceptance or monetary price. Unknown usage, model or effort leaves the deterministic decision in place. Set `"adaptation": {"enabled": false}` in `.autodev/config.json` to disable both evidence-based changes. Native sessions do not yet have reliable task attribution for automatic routing.

### Full execution flow

```mermaid
flowchart TD
  A[Owner goal and acceptance] --> B[Read-only planner]
  B --> C[Developer in isolated worktree]
  C --> D[Required task checks]
  D --> E[Independent read-only review]
  D -->|Fail| F[Bounded repair]
  E -->|Fail| F
  F --> C
  E -->|Pass| G[Commit accepted task]
  G -->|More tasks| C
  G -->|All tasks| H[Authorized checks and goal-level review]
  H -->|Fail, budget available| F
  H -->|Pass| I[Local candidate ready]
  B -->|Decision required| J[Ask owner]
  C -->|Decision required| J
  E -->|Decision required| J
```

The orchestrator owns the state machine, commands, budgets and commit operations. A model's assertion that tests passed is not enough. Required checks must pass. In Full and Standard the independent reviewer supplies acceptance evidence. The checked snapshot cannot change during validation. An independent review is a separate agent invocation; it is not proof of correctness.

### Baseline quality rules

The shipped rule set applies to all roles: search and reuse existing logic; avoid unnecessary duplication and hard-coded settings; use the simplest adequate design; minimize dependencies; respect type safety, architecture, existing public contracts and regression tests; do not swallow errors or weaken checks; consider privacy, security, accessibility and performance when relevant. The reviewer evaluates the applicable rules and rejects unsupported claims or deviations.

Extend the baseline in `.autodev/rules.md` and existing `AGENTS.md`. Quality enforcement combines independent model-based review with deterministic project gates.

## Adaptive quality and regression prevention

In Full execution the planner links owner acceptance criteria to tasks and declares the required verification scope for each criterion. A separate reviewer must provide one evidence record per criterion. The engine rejects missing, duplicate, failed or mismatched evidence and verifies references to successful orchestrator-owned gate receipts. Inspection is source review, not runtime verification. An actual successful command is necessary but does not prove that its assertions cover a requirement.

Optional `quality` configuration adds targeted gates and domain context without replacing existing `checks.task` or `checks.final`. Selected commands retain their configured order. For example (adapt commands to scripts that actually exist in your project):

```json
{
  "quality": {
    "gates": [
      {"id":"unit-feature","argv":["npm","run","test:unit"],"stage":"both","scope":"unit","paths":["src"],"cache":true},
      {"id":"auth-integration","argv":["npm","run","test:integration"],"stage":"both","scope":"integration","domains":["security"]},
      {"id":"browser","argv":["npm","run","test:e2e"],"stage":"both","scope":"browser","domains":["ui"]}
    ],
    "contextByDomain": {
      "security":["docs/security.md"],
      "ui":["docs/design-system.md"]
    }
  }
}
```

- Selection: declared domains plus risk signals from actual changed paths; path selectors are exact paths or directory prefixes, with OR within each list and AND across lists. No selector means always applicable. Domains: core, ui, security, data, integration, release, docs. Classification is heuristic; configure unconditional gates for mandatory project-wide invariants.
- Scopes: inspection, command (standard gates), unit, integration, browser, production-like, external. The owner labels actual commands honestly; mocked providers/devices are not external evidence. Never configure a gate that mutates production or external services.
- Each final runtime criterion requires matching successful evidence on the final candidate tree: use `stage:"both"` for applicable runtime checks across multiple tasks. Task receipts on older trees are insufficient.
- Configured local Node scripts, focused Node tests and discovered unit gates can automatically reuse a successful receipt within one run. The key covers the candidate directory, Git tree, gate including argv, selected profile, executable identity, environment digest and recognized file arguments including external checker content. Legacy mandatory final checks remain fresh. Set `"cache": false` on a gate to require execution every time, including on resume. Use this for mutable dependencies hidden behind helpers or services that command inspection cannot identify. Opaque commands do not get automatic reuse by default. Runtime and external checks need fresh evidence unless the existing admission-denial protocol explicitly validates it.
- Domain context is loaded only when relevant, in addition to the standard project memory and explicitly configured files. Duplicate content is omitted; oversized context fails closed. Keep domain documents concise.
- Failed checks/reviews produce private incidents with a fingerprint, affected domains and checked tree. Repeating the same failure on the same candidate stops the repair loop. Accepted repairs link to the commit and reviewer evidence, generating proposed lessons for owner approval in `.autodev/lessons.md` and focused tests in the regression registry. No agent can automatically change protected memory or grant permissions.
- Reports distinguish selected/skipped/reused gates, scopes, logs, acceptance claims and unresolved incidents. No new package dependencies, providers or deployment actions are introduced.

## Project memory and configuration

| File | Purpose |
| --- | --- |
| `AGENTS.md` | Existing repository engineering guidance |
| `.autodev/config.json` | Setup, checks, model settings, protected paths and limits |
| `.autodev/product.md` | Product behavior, constraints, non-goals |
| `.autodev/rules.md` | Stack-specific extensions to baseline rules |
| `.autodev/architecture.md` | Boundaries, integration and state ownership |
| `.autodev/decisions.md` | Important decisions and rationale |
| `.autodev/roadmap.md` | Milestones and target outcomes |
| `.autodev/regressions.md` | Invariants and regression tests |
| `.autodev/lessons.md` | Confirmed recurring problems and prevention |
| `.autodev/backlog.json` | Approved, prioritized goals |

Running `init` again creates missing memory files; it never overwrites existing rules or config. Standard project memory is included automatically. Context is bounded to control prompt growth.

Runtime history is recorded automatically in the Git common directory's `autodev/runs/`. It includes agent replies, process logs, accepted task evidence, repair findings and blocking questions. `autodev report [RUN_ID]` produces a readable private report. Review the report before promoting lessons and architectural decisions into canonical project documentation; agents cannot silently rewrite those protected files.

Example backlog:

```json
{
  "version": 1,
  "goals": [{
    "id": "settings-regressions",
    "title": "Find and fix confirmed settings regressions",
    "priority": 100,
    "approved": true,
    "acceptance": ["Preserve documented behavior", "Add focused regression tests"]
  }]
}
```

For continuous progress within a goal, all planned tasks run automatically. New goals must be approved; unrelated improvements are not permission to change the product.

## Budgets and model selection

Configure models in `provider.models` for JSON CLI or `codex.models` for Codex by role, or choose them in `chat`. Empty values use the local CLI default. Economy lowers run caps; Balanced, Quality First and Custom respect the configured ceilings. A user-entered token cap is never allowed to exceed the project's configured ceiling.

The total run budget includes task count, repair attempts, agent calls, wall-clock time, command timeout, command output and **reported** token usage. A token budget is evaluated after an agent call and can be exceeded by that call. Missing usage stops the run, rather than allowing unmetered continuation. Token budgets track reported usage, rather than monetary charges or subscription quotas.

### Intelligent resource management

Add this section to the **committed** project `.autodev/config.json`. Replace the placeholder IDs with actual models supported by your installed provider (the owner approves their relative capabilities; the orchestrator cannot infer model quality from a name):

```json
{
  "resources": {
    "mode": "balanced",
    "models": {
      "economy": "YOUR_FAST_MODEL",
      "standard": "YOUR_GENERAL_MODEL",
      "advanced": "YOUR_STRONG_MODEL",
      "premium": "YOUR_CRITICAL_MODEL"
    },
    "taskTokens": {"low": 12000, "medium": 30000, "high": 60000, "critical": 100000},
    "warningRatio": 0.8,
    "stopRatio": 1.5,
    "maxTokensPerSecond": 2000,
    "visualTarget": 90,
    "outputChars": 1500
  }
}
```

- **Routing:** deterministic risk/complexity heuristics from task kind, criteria, goal, declared domains/paths and actual changed paths; documentation and narrow UI work can use cheaper models, uncertain work defaults to standard, integrations use advanced, security/data/release and critical goal keywords use premium. Repairs escalate; independent review uses at least standard, final review at least advanced. A high-risk classification persists across subsequent calls on that task. No extra classifier model call. Deterministic gates remain local commands. Parallel workers route independently and are metered by the parent.
- **Modes:** Economy reduces existing global ceilings and may route narrowly scoped unit-test work more cheaply; Balanced is the default; Quality First raises model tiers, never ceilings; Custom uses the owner's configured estimates and model map with baseline routing. Thorough is an alias for Quality First when adaptive resource management is enabled. Without the `resources` section, models are selected by role. Adaptive routing takes precedence over role-specific settings; interactive mode displays the configured tier IDs.
- **Monitoring:** record actual reported input/output totals, model, role/task, duration, prompt character count, and optional cached/reasoning counters when provided. Cached/reasoning counters are informational subsets, not added to totals. Per-task estimates aggregate development and review; overhead is grouped by role. Warn at the estimated consumption threshold and sustained average call rates (calls of at least one second). Stop after a call at the configured task stop ratio, before further work or acceptance, with an owner-visible reason. Global limits remain authoritative; no automatic reset on resume. Provider usage is reported after completion, so this is not live streaming, a hard token cap, billing cost, or subscription quota monitoring.
- **Adaptive history:** median reported task usage from up to 20 recent successful local runs with matching tier-model mapping. At least three samples per risk level are required; historical warning estimates stay between 50% and 100% of the configured estimate. History never increases owner caps or authorizes cheaper critical models. Reports include per-model totals, call records, sample counts and advisories.
- **Anti-loop and diminishing returns:** stop before rechecking a previously rejected task or final candidate tree (including A→B→A), or after three identical gate/review failure fingerprints across attempts. Existing attempt/call/time/task limits also apply. When mandatory evidence passes, optional suggestions are deferred in the private report, not auto-added to the approved backlog. Mandatory review findings and project rules still block.
- **Definition of enough:** default UI target is approximate 90% fidelity, not pixel perfect, only when the owner has not explicitly specified stricter fidelity. This is a review policy; a measured numeric visual score requires an owner-defined deterministic visual gate. Functional correctness, accessibility, security, regression tests and explicit acceptance criteria are never relaxed. No model self-score can substitute for a required receipt.
- **Context:** preserve canonical project rules and exact criterion/gate IDs and artifact metadata; reuse existing domain context and exact-tree cache. Remove verbose successful command output from model prompts, keep a bounded tail of failed output with receipt/log identifiers. Full private command logs remain available. No silent truncation of mandatory rules or owner criteria; prompt characters are not token estimates.

Risk inference is heuristic, not a semantic security guarantee. Declare critical domains and exact paths in project plans, configure required gates, and use only provider models whose actual capabilities you have validated. Adapters must honor the requested reviewer schema, including the advisory list when enabled. Resource stops require inspection and a new scoped metered run from a validated commit.

Task gates should be fast; final gates should cover the complete project. Keep focused checks near changed behaviors. Do not configure watch-mode commands as gates. Existing scripts execute only after starting a run, and are assumed trusted.

## Versioning

Accepted task commits use Conventional Commit prefixes chosen as part of the task plan. For an established Git project:

```sh
autodev release-plan
autodev release-plan --current 1.2.0 --from v1.2.0
```

The planner inspects commits since the latest reachable stable SemVer tag (or explicit baseline), suggests major/minor/patch/none, lists changes for release notes, and flags non-conventional commits for manual review. With no tag, it uses an explicit current version or the package version and reviews history. It does not modify the version, tag, changelog, publish, or deploy automatically. Confirm migrations, compatibility and rollback before releasing.

## Safety and candidate integration

- Target repo must be clean and committed at startup. Each run creates a separate local candidate worktree and branch.
- New worktrees use `<project>/.agent-orchestrator-<run-id>/candidate` and sibling worker directories. A private ignore file in the new directory keeps them out of the parent Git status. Exclude these directories from tools that scan ignored files.
- An explicit `AUTODEV_WORKTREE_ROOT` selects the parent. An inaccessible or unsafe override stops the run. Unset it to use project-local placement. Resume uses the original recorded worktree, including earlier external paths.
- On interruption, inspect `autodev status` and `git worktree list`. Preserve uncommitted changes. A changed branch, missing checkout, unrelated edits or uncertain operation blocks continuation. Resume permits a dirty candidate only when it matches the previously recorded staged task tree. Use `autodev unlock` only after confirming the old lock owner stopped. Candidates, partial checkouts and branches remain available for inspection.
- Dependency manifests, environment files, project control files, agent instructions and orchestrator submodule are protected. Changing them requires owner intervention.
- One active run per repository; an interrupted command with uncertain outcome is not automatically repeated. Stale lock removal checks the PID.
- Neither agent nor orchestrator is authorized to merge, push or deploy. Review `git diff <base>...autodev/<run-id>` and merge deliberately when ready.
- Read-only and workspace-write sandbox modes rely on the actual coding CLI and environment. Git hooks, project install scripts, MCP tools and untrusted repositories may execute code. Use a dedicated account/container without production credentials. Do not treat Git worktrees as a security sandbox.
- Reports and logs may contain private source code or command output; never publish them without review.

## Roadmap and releases

See the [roadmap](docs/ROADMAP.md) for planned capabilities and the [changelog](CHANGELOG.md) for release history. The deterministic test suite exercises the orchestration engine with mock coding agents; validate real provider behavior and project-specific workflows before relying on them.

## Development

```sh
npm run check
npm test
```

Contributions welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

MIT License.

### Explicit verification policy

Set `verification.mode` in the owner-controlled `.autodev/config.json` to `targeted`, `full`, or `adaptive`. `targeted` allows focused gates and applicable configured Targeted checks. `full` requires full verification, subject to owner constraints. `adaptive` retains risk-based selection. Existing configurations without the field retain legacy mandatory checks. A conflicting explicit request and configured limit blocks before agent calls. If risk requires a higher profile than authorized, acceptance remains blocked. Only the orchestrator selects and executes verification gates; agent prompts prohibit independent verification commands. This is a role instruction under the existing provider sandbox, not an OS command allowlist. Reports include profile decisions, reasons, and executed command arguments.

### Token accounting and compact context

`tokenBudget: { "cachedInputWeight": 1 }` controls how cached input contributes to the existing `maxReportedTokens` budget. The weight must be greater than zero and at most one. The default charges every reported token; smaller owner-selected weights discount only validated cache subsets. This is a resource policy, not provider pricing. Missing cache data receives no discount. Codex exec uses one terminal turn usage receipt; intermediate cumulative snapshots are ignored and ambiguous terminal receipts stop the run. Reasoning tokens are already part of output tokens. Reports retain raw totals, weighted budget consumption, per-call usage, tool counts where available, and elapsed time. The budget is checked between calls; it is not a hard in-flight provider token cap.

Targeted planning uses compact context: required project guidance and regression rules remain, historical roadmap and lessons are omitted, and agents are directed to narrow file searches. Gate receipts retain command results and artifact references while verbose output is truncated. Final reviewers receive the scoped diff references and compact commit summaries.

### Checkpoints and recovery

Inspect `autodev report RUN_ID --format chat` and the private report before using `autodev resume RUN_ID --answer "Provider restored, continue the approved scope" --format chat`. Resume preserves the run ID, candidate, accepted commits, deadlines and metered usage. Use the same checkout. Do not edit the candidate while blocked.

- The existing run state records admitted plans, staged implementation trees, successful gate receipts and validated reviews. A review is reusable only for the same task, tree, criteria and receipt identities. Incomplete edits from a metered developer failure are kept staged and passed back as unfinished work. A successful implementation can resume directly at verification or review.
- A missing executable at spawn is a configuration problem. Restore it or commit a verification-only correction to `.autodev/config.json` in the clean original checkout. The new HEAD must descend from the previous policy commit. The engine reads the approved commands from that commit and keeps the original candidate base. The owner correction is not copied into the candidate. Integrate with the corrected owner branch only after inspecting both histories.
- Existing gates cannot be removed or rescoped. Task gate changes after task acceptance, runtime environment changes, altered project rules, source changes, different budgets, sandbox or provider settings require revalidation outside this recovery path. A changed snapshot, uncertain operation or unknown usage stops dispatch.
- An over-cap parallel plan consisting solely of identical independent copies of one exact Direct substitution can collapse to one task after matching paths, criteria and risk. This is the only automatic mode fallback here. It cannot waive review, reauthorize a command, change provider, increase the budget or repair an ambiguous execution.
- Identical model requests without fresh input, repeated rejected snapshots and recurring failures without more accepted criteria or successful checks stop the retry loop. Optional cosmetic polish does not justify another repair. Required behavior, accessibility, security, data integrity and owner gates remain binding.

### Resume after provider admission limits

After the provider becomes available, use `autodev resume RUN_ID --answer "Provider access restored; continue the approved goal"`. A sequential Codex admission denial is recoverable only when the saved terminal event log proves the turn was rejected before output or tool activity. The original plan, base, configuration, worktree and any saved review evidence must match. Completed stages and accumulated token/call counts are preserved; only an unused developer attempt is restored. The deadline excludes the confirmed provider wait. Unmetered partial turns, ambiguous usage, changed configuration during an admission denial or uncertain parallel work remain blocked. No automatic provider retry is scheduled.

## Agent Orchestrator Presentation Layer

For AI coding chats, use the built-in branded Markdown presentation automatically as described in [AI_BOOTSTRAP](docs/AI_BOOTSTRAP.md).

```sh
autodev run --goal "Fix feature" --format chat
autodev status --format terminal
autodev report RUN_ID --format chat
autodev resume RUN_ID --answer "Owner guidance" --format jsonl
```

The optional `--format` flag supports run, supervise, resume, status and report. Existing commands without the flag keep their previous output and exit codes.

- **chat** — compact Markdown activity and final report.
- **terminal** — plain text, with ANSI activity labels only on a TTY (honors NO_COLOR).
- **json** — one JSON array of events printed at command completion.
- **jsonl** — one versioned JSON event per line as execution progresses.
- **quiet** — launch, retry, owner action and final report.

Event envelope v1 contains `version`, `type`, `at` (UTC ISO timestamp), `runId`, `state` (when available) and `data`. Recovery adds run.resumed and execution.fallback. Event types include run.started/completed/blocked/failed/snapshot, phase.started/completed, agent.started/completed/failed, verification.started/completed, budget.updated, retry.scheduled, approval.required and artifact.created. An agent completion describes the provider call, not independent task acceptance. Run completion requires the existing final gate and review. Command failures before a run exists have a null run ID. Events are emitted locally, not persisted as a second state store; status/report project the existing state. Older states may lack model, retry, outcome, duration or file information; unknown values are explicit. Interrupted processes may leave an incomplete stream; inspect state and the existing uncertain-operation marker before attempting resume. No new cancellation protocol is introduced.

Progress reports accepted tasks against the current plan; the plan may expand. Token consumption is provider-reported and budget charges follow the configured weighting. The elapsed time includes owner pauses. Model labels identify the configured request, since providers may not report the effective model. Repair retries count task reattempts and appended final repair tasks. Remaining budget is unknown when usage is incomplete. Status and report show the last saved run state, which may be stale after an abrupt process termination. File lists are recorded candidate paths until the final diff is verified; blocked runs may retain unaccepted changes in candidate or worker worktrees. Events omit raw prompts, provider output, command arguments, configuration, owner guidance and diagnostic text. Project/goal names, model IDs, gate IDs and artifact paths are local metadata with common credential/control-character redaction; arbitrary secrets embedded in names or goal text cannot be reliably detected, so keep streams local and avoid embedding secrets in those fields. The original detailed report contains private diagnostics and evidence.

Coding clients differ in whether they stream tool output, render Markdown or buffer until exit. The CLI has no dependency on client-specific rendering APIs; buffered clients can display the compact report after completion and query status when supported. Dashboard, MCP and the VS Code extension are future integrations.

## Execution Analytics

Run from a Git checkout. No provider, telemetry service, installer or background process is needed.

```sh
autodev stats
autodev stats --project goal-breaker
autodev stats --compare --period 30d
autodev stats --project ../goal-breaker --format json
autodev stats --compare --format chat
autodev stats --checkout --compare
```

### Savings Analytics

`stats` includes a `savings` object and a compact summary. A historical estimate requires at least five earlier independently identified, owner-accepted, successfully checked and fully metered native tasks with matching project, provider, model, reasoning effort, task kind, complexity and domains. The target must meet the same quality requirements. The median baseline is descriptive and is not a causal estimate. Missing evidence is `Not measured`. Differences retain negative values when the orchestrated result costs more or takes longer. Per-run results include actual usage and time, manual follow-up proxy, quality evidence and recorded orchestration overhead. Prices are estimates only when owner-supplied USD rates and complete cached, uncached and output counters are available.

Add `--benchmark /path/to/report.json` to stats or dashboard to inspect successful matched benchmark pairs separately. A measured pair is a single observation, not statistical proof of general savings. The CLI does not repeat an actual task to generate a baseline. The completion receipt uses the same historical comparison when owner labels are available. Pass `--labels /path/to/labels.json` to `run`, `resume`, `chat` or `report`, or place the existing labels JSON in the project Git common directory at `autodev/analytics-labels.json`. For a native session, labels can attest `status`, `accepted`, `kind`, `domains`, `complexity`, `passed` and `failed` when these facts were independently verified. These are owner-provided evidence, not automatically verified claims. A native baseline label can look like `{"task":"fix-17","status":"ready","accepted":true,"kind":"fix","domains":["ui"],"complexity":"low","passed":1,"failed":0}` under the existing `codex:SESSION_ID` key. Use a task ID only after confirming the session covers that task. Without a labels file, the receipt skips the history scan and reports `Not measured`. A ready run awaiting owner acceptance is explicitly provisional. Pass `--rates /path/to/rates.json` for supported USD estimates. User acceptance remains unknown until explicitly recorded through labels.

### Project dashboard

The existing local analytics reader combines managed run snapshots and available passive observations. Generate a standalone HTML snapshot in a new file, then open it in a browser. It has no server or external assets.

```sh
autodev stats --period 7d
autodev stats --from 2027-01-01 --to 2027-01-31 --format json > project-stats.json
autodev dashboard --period 30d --out project-dashboard.html
autodev dashboard --out benchmark-dashboard.html --benchmark /path/to/benchmark/report.json
autodev stats --clear-cache
```

Dates are inclusive UTC calendar dates. `--period 1d`, `7d`, and `30d` select rolling intervals. Omitting both selects all history. Export uses JSON output. `--out` creates a new file and refuses to overwrite an existing one. Without `--out`, the snapshot is created in a new temporary directory and its path is printed. Dashboard files contain derived project metadata and should be treated as private. Delete an exported file manually when no longer needed. `--clear-cache` removes the current project's derived import cache only. Source run states and provider history remain untouched and are reimported on the next query, so this is not permanent erasure of the underlying records.

Optionally pass `--rates rates.json` to dashboard with owner-supplied USD prices per million tokens, for example `{"currency":"USD","models":{"model-id":{"input":1,"cached":0.1,"output":2}}}`. An estimate is shown only when the model, rate and complete input, cached and output counters are known. It does not reflect subscription charges. Benchmark rows are loaded only from an explicitly supplied report. Do not equate reported usage with savings without a comparable baseline.

![Dashboard with demonstration data](docs/images/dashboard-demo.png)

The screenshot uses synthetic demonstration data. Managed records work through the shared provider interface. The available passive history reader currently supports Codex only. Project-local run state is the source of truth, and a per-project cache accelerates history import. Automatic collection does not invoke models. Unlinked sessions remain observations rather than confirmed separate tasks. User acceptance, failure reasons, prices and per-model role costs can remain unknown. HTML is a snapshot, so generate a new file for updated data.



Use `node /Users/slava/agent-orchestrator/src/cli.mjs` instead of `autodev` for a local checkout. A project can be a path or sibling directory name. Repeat `--project` to compare projects. Use distinct checkout names. The period selects by the latest linked attempt's start and includes earlier attempts in its cost. Compare splits project, Native/Managed strategy, mode, model, reasoning effort and deterministic task risk. Terminal is the default. Chat Markdown and JSON are also supported. Missing values are JSON null or unknown. Means and medians use known observations only. Cohorts show sample size, incomplete records, token/time coverage and a descriptive evidence level. A single pair is labeled as a controlled observation, not a population estimate. See `summary`, `cohorts`, `tasks`, `pairs`, `recommendations` and `diagnostics` in JSON.

Runs record verification time, Guardian warnings, checks and retry/block counts in existing state. Managed receipts additionally record provider/tool calls, prompt bytes, selected/supplied/confirmed Skills and Orchestrator process CPU, RSS and state-write bytes. Prompt bytes measure the complete managed request, not the marginal prompt overhead against ordinary Codex. Native prompt injection is zero; native CPU and disk overhead remain unknown unless the live observer reports them. Stats reads current snapshots from the Git common directory and ordinary Codex rollouts from `$CODEX_HOME/{sessions,archived_sessions}` (default `~/.codex`). For offline import, point CODEX_HOME **for the stats command only** at a directory containing copies in those subdirectories. Session metadata must identify the checkout. JSONL and, with Node's native Zstandard support, JSONL.zst are supported. Missing history, excluded exec/subagent/fork records or unavailable compression support can limit coverage. Check diagnostics. The internal adapter contract is `name`, `read(file,root,previous,size)` and `record(counters,project)`. Never return conversation content in adapter counters.

The private cache in `~/.cache/agent-orchestrator` (override with `AUTODEV_STATS_DIR`) holds identifiers, counters, input file fingerprints and offsets. Keep it outside tracked files. Unchanged files are skipped, growing plain rollouts resume at the last full line and changed compressed files are decoded again. If cache writes are unavailable, reports still work. No original history is edited. Cached input is a subset of input. Totals are provider-reported tokens, not weighted budgets or money.

### Connecting Goal Breaker and recording acceptance

1. Run `node /Users/slava/agent-orchestrator/src/cli.mjs stats --project /Users/slava/goal-breaker --period 30d --format json`. No project config changes are required.
2. Use a separate ordinary Codex session per goal or run Orchestrator normally. Re-run stats to see the new session or updated run. A Codex turn counts as a coding invocation, not an internal API request. Follow-ups count additional visible user messages or Orchestrator resumes. They are proxies for manual work. Codex durations sum reported turns. Orchestrator durations include waiting between start and completion or blocking.
3. After checking the result, optionally provide a local file via `--labels /path/to/labels.json` with opaque IDs from the JSON report. Example for a failed attempt followed by a correction:

```json
{
  "orchestrator:RUN_ID_1": {"task":"fix-17","followups":0},
  "orchestrator:RUN_ID_2": {"task":"fix-17","followups":1,"accepted":true,"firstPass":false},
  "codex:SESSION_ID": {"task":"fix-18","status":"ready","accepted":true,"firstPass":true,"complexity":"low"}
}
```

Backlog IDs are hashed and linked automatically. Use the same task label only for attempts on one goal. Unlinked sessions can contain many tasks and remain uncertain. For a manually verified matched comparison, assign distinct task IDs and the same `pair` ID to two arms with identical starting files, task, permissions and criteria. Stats requires matching known model and effort. The owner establishes comparability. `--checkout` reads only the archived pilot measurements and result hashes, independently of live history.

Implementation success uses known outcomes, including blocked attempts. Only explicit owner labels establish acceptance. The latest linked attempt determines outcome. First-pass rates use known judgements. Tokens per accepted task divide the entire group's usage, including failures, by accepted tasks only when attribution, outcome labels and usage are sufficiently complete. Incomplete groups return unknown. Descriptive differences across unmatched groups do not establish savings. Recommendations need at least five complete, owner-accepted observations per arm and remain advisory. Skills are compared only when provider-confirmed use is available; selection or prompt presence is insufficient. Token differences do not imply dollar savings. Existing deterministic routing remains active when samples, effort, acceptance or task links are unknown.

### Interrupted Codex work and external completion

The Codex adapter passes `-- -`, writes one UTF-8 prompt and ends stdin. A stdin notice alone does not establish a stalled turn. Inspect the private invocation and event receipts for actual tool activity, timeouts and terminal usage. Planner sees gate applicability and evidence requirements without command bodies. Detailed diagnosis belongs to Developer. Prompt guidance cannot enforce a hard limit on internal tool reads.

Use `autodev report RUN_ID` and `git worktree list` to locate the candidate by branch. Inspect `git status --short`, `git diff HEAD` and untracked files there. Treat partial edits as unverified. Keep the candidate intact. Resume only from the original checkout after confirming the recorded tree and usage. Unknown usage blocks replay. If completing manually, review individual changes in isolation and rerun required checks before accepting anything. Never bulk-copy the candidate over the owner checkout.

If a Codex turn finished a blocked run, use this entry in the local stats labels file after verifying its final report and checks:

```json
{
  "orchestrator:RUN_ID": {
    "task": "repair-17",
    "completion": {"session":"SESSION_ID","turn":"TURN_ID","commit":"COMMIT_ID","checks":"passed"}
  }
}
```

The final message must reference exactly one matching run ID. Stats retains the blocked run, per-role receipts and the external outcome separately. External checks are owner-supplied metadata, not internal gate receipts or user acceptance. The external token delta covers the entire enclosing turn, including coordination. It requires valid cumulative snapshots before and during that turn. Its tokens and duration must not be added again to the full Codex session. Missing role usage leaves total cost unknown. A run reference flags potential overlap even without a completion label. `knownLifecycleTokens` stays unknown unless meter coverage is established. Set `completion.coverage` only with evidence that the parent includes the child (`inclusive`) or meters it independently (`exclusive`, requires complete child usage). Repeated cumulative totals contribute no delta. Increment-only events require stable identities. See the [nested-turn accounting case](docs/ROADMAP.md#nested-turn-accounting). No raw messages are cached.

### Persistent observer health

Run one long-lived CLI observer per canonical checkout and cache directory. A supervisor such as macOS launchd can keep the foreground command alive. The CLI uses the existing PID lock in a separate private cache directory. It checks known sources every 30 seconds even when file notifications appear healthy. Restart resumes saved cursors. Use `observe --status` for the latest stored completion or `observe --status --format json` for PID, last heartbeat, per-session timestamps and byte offsets. Status reads one small file. A missing process is stopped and a heartbeat older than 90 seconds is stale. An idle chat alone is healthy. Batch measurements exclude the small status file and supervisor logs. Keep the cache outside source and Codex history. A hard crash during publication can leave a receipt only in the rollout cache. Use `observe --once` to recover it.

<!-- benchmark:start -->
## Orchestrator Benchmark Suite

**Not measured yet** · No real suite results have been published.
<!-- benchmark:end -->

Plan a comparison without contacting a model.

```sh
npm run benchmark -- --suite quick --scenario price --modes baseline,orchestrator --dry-run
```

[Benchmark guide](docs/benchmark.md) covers the three modes, cost estimates, approval, independent acceptance, custom projects and report generation. Use the same model, effort and limits across arms. Real comparisons require a separate explicit confirmation of the frozen plan.
