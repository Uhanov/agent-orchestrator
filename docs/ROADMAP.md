# Roadmap

**AI Development Efficiency Layer**

Token Efficiency First · Execution Speed First · Measurable Savings · Minimum Human Intervention · Quality Preservation · Provider Agnostic · Zero Configuration where possible

## Native history reliability

Turn history now preserves split rollouts, unknown opening counters and large valid deltas. Status reports active IDs, heartbeat and source checks independently of completion time. Compact cursor snapshots avoid serializing the same data twice. Full deduplication identities remain necessary for replay. Monitor growth on long sessions. Local sleep and silent notification recovery use reconciliation. Real sleep and client restart still need field evidence.

## Efficiency Optimization & Overhead Reduction

The existing Direct route dispatches one Developer on supported bounded tasks with deterministic proof and preserves required gates. In the local CSS fixture Direct used one fake call and 4,785 prompt bytes, while forced Full used four fake calls and 24,501 bytes. This is a fixture measurement, not evidence of provider-token savings. Resource selection uses only configured models and evidence gates. Parallel workers require owner configuration, dependency and scope checks. These mechanisms do not by themselves prove speedup or token savings. Full and Standard may transfer repeated role instructions and context. Worktree setup and Git checks create processes for safety and isolation. Gate reuse is content- and policy-sensitive and avoids repeated deterministic checks when safe. Provider prompt caching and real parallel acceleration remain unverified.

A local synthetic analysis workload of 2,000 records, half native and half managed in one shared profile, took 307.09 ms wall and 305.80 ms process CPU before profile-key reuse, and 39.70 ms wall and 40.73 ms CPU afterward. RSS samples were 44,924,928 and 44,171,264 bytes. Each is one local process sample, not a population benchmark or a token measurement. The optimization computes each stable profile once and retains identical matching and acceptance rules. It does not reduce provider tokens by itself.

The fake-agent blocked/resume fixture before/after recorded CPU 204/249 ms, RSS 59,555,840/55,656,448 bytes, state writes 33/33 and serialized state bytes 293,980/293,989, with 4/4 agent calls and 23,943/23,943 prompt bytes. Timing and verification varied under local load, so no execution speedup is inferred. A 1,000-iteration missing-label completion check took 651 ms wall and 72 ms CPU in one sample, with no history collection. With labels present, completion imports existing history incrementally and adds I/O, which has not been measured across real large histories. Provider calls, worktree setup and quality gates remain unchanged. The fixture records agent calls, state writes and verification time, but does not measure total OS process starts, physical disk operations or isolated worktree creation time. These remain unmeasured rather than estimated.

Final reports now use existing accepted native history when owner labels are available. Before explicit user acceptance, an otherwise verified comparison is marked provisional. Costs need supplied rates. Missing or inaccessible evidence yields Not measured. No additional agent is invoked. See the [real pilot plan](efficiency-pilot.md) before any paid experiment.

## Efficiency strategy and sequencing

Product decisions must have a stated expected effect on token consumption, elapsed time, human effort or measurement reliability. Preserve security and required quality gates. Treat workload complexity as context, not a reason to create agents. Measure overhead independently and include failed attempts and corrections in lifecycle cost. Use local history and comparable benchmark results for conservative adaptation, with sample and quality gates. A single benchmark pair establishes an observation only.

1. Establish trustworthy measurement and explicitly report missing baselines. Savings Analytics now distinguishes historical estimates and independently checked benchmark pairs. Validate methodology and coverage with local fixtures before changing routing.
2. Measure repeated context, observation I/O, verification reuse, worktree setup and dispatch overhead by workload. Remove confirmed waste only after profiling, retaining checkpoints and quality gates.
3. Evaluate sequential and parallel execution against equally verified baselines with authorized budgets. Account for coordination, retries and integration. Do not execute extra real tasks solely to calculate savings.
4. Improve adaptive decisions only when comparable samples, quality evidence and uncertainty support the change. Keep owner policy authoritative and disable adaptation when evidence is weak.
5. Continue project analytics with better lifecycle links, provider-specific passive readers and validated per-role cost attribution. VS Code Extension remains a separate future stage and must justify its maintenance and runtime costs.

## Project Analytics and Local Dashboard

The local dashboard renders existing analytics snapshots and optional benchmark reports without network access or AI calls. It shows incomplete observations as unknown and supports filtering, detail and UTC date ranges. Owner-provided USD rates permit an estimate for completely metered models. The derived cache can be cleared, while source history is retained and will be reimported. Broader passive provider adapters, permanent history deletion and VS Code Extension remain future work.

## Provider portability

Managed execution and all benchmark arms now share adapter dispatch, metering and model selection. Local contract tests cover a reference JSON CLI and the built-in Codex path. Passive ingestion remains specific to Codex rollouts. No other vendor wrapper ships yet.

Before listing another integration, verify noninteractive authentication, workspace isolation, sandbox enforcement, cancellation, model selection, usage on failures and independent acceptance in both direct and managed paths. [Claude Code](https://code.claude.com/docs/en/headless), [Gemini CLI](https://geminicli.com/docs/cli/headless/) and [OpenCode](https://opencode.ai/docs/cli/commands/) document machine-readable CLI output. Each still needs an audited wrapper. Cursor needs independent CLI and contract verification. Neither JSON output nor an installed binary establishes compatibility.

## Orchestrator Benchmark Suite

**Realistic Benchmarks & Methodology Validation** adds eight scenarios to the original three, matched two-way comparisons, cold disposable agent environments and an explicit publication gate. Real-world validation of the isolated provider, quality and cost remains pending. Quick covers one small task, Standard covers seven scenarios and Full rotates all six orders across eleven. A measured speedup or token reduction needs equivalent quality. Keep failed attempts, raw anonymous metrics and negative results. No public estimate until a separately approved run.

The [local benchmark runner](benchmark.md) compares ordinary Codex, managed execution and managed execution with Skills. Quick, Standard and Full use isolated snapshots, a public regression and independent acceptance. The framework has been exercised with local fixtures. Real measurements, publication and any change to routing policy remain pending separately approved comparisons. Record unsuccessful attempts and unknown costs alongside successful outcomes.

## Approved migration · stage 5 — implemented locally; real pilot pending

The [target architecture and component map](../README.md#target-architecture) define the boundaries. Stages 1–5 are implemented locally. The real comparative pilot is a separately approved activity, not an automatic next step. Keep Node dependency-free, preserve existing integrations and use current state and analytics contracts. No active run is migrated.

Checkout showed equivalent output with higher total tokens and latency in a single Direct comparison. The field-layout incident showed overlapping diagnosis and a timeout after real tool activity. Neither establishes a general effect size. Optimize the entire accepted lifecycle, including repairs and failed attempts. A complex task can remain entirely native.

### 1. Minimal Native Execution and measurement

**Validated locally for passive Codex observation.** [Observe](../README.md#observe-the-existing-chat) reused the analytics reader and received two changes from an open chat with a matching thread ID on macOS. File notifications worked when recursive watching was unavailable. The host retained execution and context. Active attachment, cancellation, Guardian and other clients remain unverified. Managed execution remains explicit.

Local fixtures measured zero additional agent calls, prompt bytes, checks and worktrees. One cold observation read 11,993,248 bytes in 47 logical reads, took 20.54 ms wall and 25.49 ms CPU. Two updates read another 8,057 bytes in nine reads and took 4.58 and 1.30 ms wall, 4.73 and 1.53 ms CPU. Peak process RSS was 54.44 MiB. One cache read attempt and three replacements wrote 21,372 logical bytes, retaining 7,124 bytes. Timings exclude Node startup, module loading and notification batching. These are local samples, not physical disk counts or estimates of model savings.

### 2. Shared capability discovery

**Implemented for the Codex passive reader and standalone CLI discovery.** Doctor and JSONL expose the [four-state registry](../README.md#capability-discovery). Resolution is advisory. Local fixtures cover missing clients, changed binaries and configuration, unavailable history, concurrent and replaced sessions, ambiguous workspaces and denied directory subscriptions. A limited watcher can miss older untracked files. Client termination and foreground selection remain unknown without host evidence.

On macOS, Codex CLI 0.180.0-alpha.5.1 exposed resume, fork, review, MCP and JSON execution flags. A matching chat supplied session, usage, progress and MCP events. External control remains unsupported through the reader. A local sample took 51.37 ms for discovery and 4.66 ms on repeated discovery in process, excluding Node startup and managed preflight. A warm passive snapshot took 3.51 ms wall, 4.83 ms CPU, 54.81 MiB process RSS, one cache read and no rollout reads or cache writes. No paid probes. Other clients remain unverified.

### 3. Resource Guardian and context reuse

**Implemented and tested locally.** [Resource Guardian](../README.md#resource-guardian-and-context) reuses the event reader, capability resolver, receipt keys, resource estimates, admission checks and checkpoints. Only the managed dispatcher has active budget control. A soft progress window never extends hard deadlines. No live pilot or host cancellation was performed.

Replay of Goal Breaker run `20261230092404-61cadcfd` flagged Planner usage of 287,351 raw tokens and a Developer timeout confirmed by the private process receipt. The two calls recorded 44 tool calls, five command errors and one repeated command/result signature. The enclosing turn showed 131 observed tool results and three repeated signatures. Neither proves redundant file reads. The [nested accounting case](#nested-turn-accounting) retains unknown coverage and external completion. The Checkout record shows two passed checks. The archived count alone cannot establish identical inputs. The earlier gate receipts and targeted local replay distinguish actual repeats from reuse.

Local macOS overhead versus stage 2 commit `e56e289` used five alternating pairs of processes, each with 100 initial synthetic tool results and 25 incremental snapshots adding one 2 KiB result and a usage event. Median of per-process medians was 0.519 to 0.642 ms wall and 0.555 to 0.673 ms CPU excluding Node startup. Process RSS rose by 816 KiB. Both read 2,748 source bytes in three reads and used one cache read and one atomic replacement per update. Median serialized cache size grew from 752 to 7,690 bytes. This sample measures observation only. Retained identity counts vary by session.

### 4. On-demand delegation and compatibility

**Implemented in the managed router; Native remains passive.** See the README section on Orchestration on Demand. Existing Direct/Standard/Full execution, specialist contracts, role models, Skills, dependency planning, disjoint worktrees, checkpoints, gates and integration were reused.

Routing now requires evidence for extra roles. Exact focused changes use one developer call. Connected multi-file changes can use one developer call when a relevant assertion provides evidence. A task without a reliable scope keeps a reviewer; an explicit planner, supervisor, risk finding or configured separable wave can request more. Domain specialties enrich the existing Developer role once, so they do not create extra calls. No specialty-specific provider or model capabilities were claimed. Parallel work still requires owner-configured worker capacity, graph validation, disjoint paths and reserved budget.

Codex's current opened-chat adapter only observes. The managed CLI route is a separate provider invocation. Native delegation cannot be initiated or integrated into that chat. A Native + Managed bridge is not claimed. A failed managed worker leaves the candidate, worktree and receipts for checkpoint review.

Local fake-agent fixtures verified a CSS task, a connected two-file task, opt-in parallel work, serialization for overlap and dependency, rejection and preservation after worker failure, low-budget serial fallback, reuse of successful gate evidence, and passive observation with no hidden call. Four deterministic routing fixtures compared prompt bytes and stage count with forced Full. The simple UI case used 4,642 bytes versus 25,055 bytes under forced Full. This is mock context volume, not real token savings. No real model was called.

### 5. Evidence before adaptation

**Implemented locally with conservative evidence gates.** Execution Analytics now reports Native versus Managed Direct/Standard/Full, parallelism where known, models, effort, task profile, checks, retries, interventions, Guardian signals, Skill selected/supplied/confirmed use, and measured Orchestrator CPU/RSS/state-write and prompt-byte volume. Missing, partial, overlapping or uncertain attribution stays unknown. Historical comparisons and recommendations remain descriptive. One paired Checkout result is still one observation, not demonstrated savings.

Automatic model adaptation only considers owner-configured tiers for low/medium-risk first attempts. It requires five fully metered, technically successful observations for the same project-local task profile, owner-configuration fingerprint, project-rule fingerprint, model and reasoning effort on both the configured and lower tier. The lower tier must use at least 10% fewer median reported tokens. Quality First and high/critical risk never downgrade. Token use is not a monetary price. Unknown effort, usage or history keeps the configured route.

Both evidence-based routing changes can be disabled by the owner with `"adaptation": {"enabled": false}` in `.autodev/config.json`. Existing configs need no edit because routing defaults to enabled when the field is absent. The Orchestrator never rewrites the setting.

Strategy adaptation is deliberately narrow. Five comparable one-task Direct and Standard runs with the same Developer model, effort, owner-configuration fingerprint and project-rule fingerprint are required. Repeated Direct technical failures plus five of five Standard technical passes can upgrade a future eligible Direct route only when Standard's total tokens per successful run are at least 10% lower and neither cohort contains a per-run token total outside half to twice its cohort median. It never removes an owner-required role, weakens a gate or treats technical completion as user acceptance. Only managed project receipts can inform that route today; Native sessions lack reliable task links and external host control.

`stats` emits terminal, chat Markdown or JSON, including evidence counts, completeness, recommendations and reasons. Recommendations based on owner acceptance need at least five complete accepted observations per arm. Unknown acceptance stays unknown. No Skill benefit is inferred from selection or prompt presence. No historical run is repeated and no extra model is used for classification.

A local fake-agent blocked/resume fixture measured 116 ms Orchestrator process CPU, 70,860,800 bytes RSS, 33 state writes totaling 293,966 serialized bytes, 23,943 full managed prompt bytes and 69 ms verification time across four fake calls. This measurement includes the fixture's failure and resume path; it is not a production estimate or token saving. Native observer overhead remains the separate stage 1 fixture measurement above.

Read-only replay of current Goal Breaker run-state receipts found 15 records, all blocked. Thirteen had known reported totals (1,460,686 combined, median 38,181); one recorded Full and 14 had unknown mode. All 15 remain partial and none has explicit owner acceptance or measured Orchestrator overhead. This cannot compare strategies or estimate success. The replay read only saved state receipts and did not scan Codex rollouts. The saved nested 20,665,830-token parent turn remains overlapping/unknown for the child run. Checkout's saved 52,951 versus 57,245 (+8.11%) remains the only paired result here and records unknown user acceptance. The model/strategy adaptation paths were tested with deterministic fixtures only; no real benefit is established.

See the [real pilot protocol](native-first-pilot.md). It covers simple, complex indivisible, independent parallel and high-risk task classes, matching initial state, permissions, model/effort, criteria, checks and full lifecycle cost. It records preparation and Orchestrator overhead separately. Real pilots and any budget remain pending explicit approval. Stage 5 does not implement a dashboard, VS Code extension or MCP integration.

### Task telemetry and automatic completion reports

Local implementation reuses the Codex reader, Guardian, observer cursor and presentation layer. A read-only replay of Goal Breaker 6.4 (10dc9e7) located the final answer at 15:41:07.629 UTC, final meter at .631 and completion at .689. The old observer cache ended at the first in-turn meter. The precise reason updates stopped is unknown. The reader previously retained only the latest Guardian and selected managed handoff references. It now persists completed turns and recovers missed receipts. The measured turn consumed 6,321,097 tokens including 6,159,298 cached input. No confirmed broader task ID, user acceptance or savings estimate is available.

Cold replay of the 1.57 GB history took 2.27 s and wrote 1,994,393 cache bytes. Cached retrieval took 22 ms with zero writes. These are local process samples. Direct chat delivery after final telemetry remains unconfirmed. Project integration awaits owner agreement.

### Nested turn accounting

The December 30 parent turn contained 135 cumulative snapshots, including two unchanged totals and no decreases. The last total before the turn was 1,326,526,996 and the closing total was 1,347,192,826. The difference is **20,665,830**: 20,545,337 input (20,228,693 cached, 316,644 uncached) plus 120,493 output. This is the whole parent turn, including coordination before and after the nested run. It is not the cost of the manual continuation alone.

The nested Planner reported 287,351 tokens. Developer usage was unknown. Replay of run `20261230092404-61cadcfd` retains the blocked attempt and external completion separately. `knownLifecycleTokens` now returns null instead of 20,953,181. Coverage of the child by the parent meter is unproven. Do **not** use that sum as a verified total, a lower bound or an overhead estimate. Task total, attributable overhead and cost per accepted result remain **unknown**. A linked completion and passing checks are not user acceptance.

Required accounting contract for stage 1:

1. Identify provider, meter, session, turn, invocation, parent and receipt. Preserve scope and provenance. Deduplicate replays across history, snapshots and role receipts. A shared project, timestamp or matching count alone does not establish identity.
2. Difference monotone cumulative counters at matching boundaries. Apply uniquely identified increments only outside already covered intervals. Never sum repeated snapshots, add cached input twice or count a full session alongside a turn it contains. Missing boundaries, reset counters or ambiguous overlap yield unknown for the affected amount.
3. For an inclusive parent meter count the parent once and use children only for attribution. For demonstrably exclusive meters add disjoint child usage once. If inclusion is unknown, show separate observations and suppress the combined value. Keep raw tokens separate from weighted policy charges. Never sum overlapping durations.
4. Replay inclusive, exclusive, ambiguous, missing-child, duplicate and reset cases locally. Require idempotent imports and unknown totals for unresolved cost before enabling automated comparisons.

## Architecture Stabilization & Real-World Reliability · historical record

The following sections preserve previous milestones and evidence. Deferred feature lists are not commitments for the next implementation stage.

### Diagnosis

The December 27–29 pilot sample contains 14 blocked run snapshots. Eleven stopped during planning and three during implementation. A zero-tool response claiming unavailable access cannot establish a sandbox denial. One free-text plan returned [1, 2, 3] for an empty owner criterion list, then another call produced the same kind of plan with empty references. A developer subsequently treated the orchestrator's commit responsibility as a blocker. Other runs exhausted budgets or lacked required browser evidence. This sample describes failures only and cannot establish a success rate or comparative savings.

At the start of stabilization the engine combined admission, role dispatch, verification, recovery and persistence. Worktrees defaulted to a home directory while provider access was scoped separately. Goal text and project-wide duties reach each role together. A rejected plan leaves no admitted tasks. Resume reuses admitted tasks but pins configuration and has strict evidence checks for provider pauses. Gate selection uses configured profiles and path filters. The resource monitor is optional. These boundaries explain why repeated prompting cannot establish execution readiness.

### 1. Input and role contracts — implemented locally, field validation pending

- Keep the original text as the outcome. Canonicalize references only when the owner supplied no numbered criteria. Preserve task evidence scopes and enforce coverage for explicit criteria. Compare the same canonical representation on admission recovery.
- Share sandbox selection between provider requests and recovery. State each role's handoff before project context. Keep response schemas, evidence validation and final acceptance in the core.
- Distinguish configured prerequisites from unverified execution in doctor. Establish six isolated cart cases and reproduce the metered developer failure with one plan and an explicit resume.

### 2. Workspace, Sandbox, Worktree & Doctor — local checks implemented

- Doctor and run share root, Git, storage, tracked file and placement checks. New worktrees default to a private per-run directory inside the project. Explicit overrides are validated. Preserve existing worktrees and stop on ambiguous operations.
- Before dispatch, validate the registered checkout, branch, expected commit, executable and local role access. Probe developer writes before planning and validate each worker before reserving calls. Keep the existing provider sandbox modes.
- Report configuration, local workspace access and execution evidence separately. The latest matching accepted run can provide historical evidence. Provider sandbox access remains unverified until demonstrated under the actual provider. Real-provider calibration is deferred to the approved pilot.
- Reproduce inaccessible directories, changed checkout identity, interrupted operations and read-only versus writable role requirements in local fixtures. Stack-aware verification and project policy mapping continue in stage 3.

### 3. Intelligent Verification — implemented locally, field validation pending

- Discover base-commit runners, tests, configuration and project constraints. Derive focused argument arrays for Node, Vitest, Jest, pytest, Go and Cargo from authorized commands. Use imports, package and filename matches and distinguish style edits from behavior changes.
- Enforce Targeted-only and Adaptive limits before dispatch. Full regression needs explicit permission. Preserve mandatory evidence scopes through implementation and acceptance. Report gaps and skipped gates.
- Reuse focused results on the identical tree within one execution. Retry only the temporary failure within budget. Local fixtures include the Goal Breaker pnpm/Vitest shape and a fake-agent run with an unrelated failing test.
- Cross-configuration reuse remains deferred to recovery work. Real-provider comparisons and full stabilization regression remain pending.

### 4. Adaptive Execution & Skills — implemented locally, field validation pending

- Route from owner goals, risk, project rules, target paths and available evidence without an assessment call. Use Direct for one mechanically verifiable UI or documentation edit, Standard for bounded work requiring review and Full for planning, risk and coordinated work.
- Reuse model tiers, verification receipts and provider accounting. Report the choice before dispatch and distinguish skill selection, supply and provider-confirmed use.
- [Cart fixtures](../test/fixtures/reliability/README.md) measure calls, phase starts and prompt bytes. The local comparison does not establish model-token savings or production readiness.

### 5. Recovery, Fallback & Token Efficiency — local verification complete

- Resume from the saved plan, staged implementation, matching check receipts and validated review. Retain metered partial edits and reject changed candidate identity or scope. Support committed verification-only corrections within the original run.
- Collapse redundant parallel tasks only with an independently provable Direct edit and identical scope. Preserve all policy, reviewer, provider and budget boundaries. Detect unchanged requests and stalled repairs.
- Distinguish provider input, cached subset, output and raw totals from weighted consumption. Report recovery status and next action without exposing raw logs. Stop when required evidence is complete.
- The [paired pilot protocol](../test/fixtures/reliability/README.md#paid-pilot-after-budget-approval) is prepared. No real-provider runs or full stabilization regression have been authorized in this stage.

### 6. Paired real-provider acceptance

Historical plan: use the [cart protocol](../test/fixtures/reliability/README.md) with an approved budget. Compare all six tasks with direct coding under equal conditions. Publish per-case failures, interventions, actual usage, latency and call counts. Require measurable benefit with no loss of correctness or safety before resuming feature work.

## Earlier milestones and deferred plans

## v0.2 — public-ready foundation (implemented)

- Local deterministic state machine, planning and independent review, bounded repair, Git worktrees and safe acceptance.
- General engineering policy, project-specific rule overlay, root-independent setup for several toolchains.
- Interactive CLI goal and model selection, bounded modes and saved local preferences.
- Project memory structure, local run history, evidence report, Conventional Commits and a read-only semantic release plan.
- MIT licensing, public documentation, automated mock-agent tests.

## v0.3 — adaptive engineering quality (implemented)

- Structured plan criteria, explicit owner requirement coverage, independent scoped evidence ledger and fail-closed validation.
- Additive owner-configured gates selected by changed paths and risk domains; exact-tree task-only cache, mandatory final verification.
- Domain-specific engineering rules and on-demand context, deduplicated memory, regression-first review.
- Failure fingerprints, no-progress stop, repair-to-commit evidence and owner-reviewed learning candidates.
- Local mock-agent and negative-path regression tests; no new dependencies.

## v0.3.x — real-project pilots and provider interface

- Test real headless coding CLI behavior and measure actual intervention frequency, token usage and regression escape rate.
- Formal provider contract covering capabilities, sandbox, task context, structured output, cancellation, usage and errors.
- Adapters for additional coding executors, including GLM-compatible workflows. Require measured compatibility and fail closed for absent capabilities.
- Exact cost estimation with configured provider prices and conservative reservation. Keep subscription quotas distinct from API charges.
- Stack discovery for Python, monorepos, additional package managers, CI.

## v0.4 — supervised development (implemented)

- Opt-in bounded supervision: committed-source discovery candidates, scoped task planning and append-only replanning at clean checkpoints.
- Independent final review remains mandatory; owner decisions, unknown usage and uncertain outcomes fail closed.
- Approved backlog dependencies, queue status, exact accepted commit integration checks and shared budgets.
- Existing CLI chat plus supervised mode; private reports of findings and decisions.

## v0.5 — autonomous runtime QA (implemented)

- Owner-configured browser/integration/runtime gates, fresh local application per gate, bounded loopback readiness and cleanup.
- Optional before-fix baseline, scoped logs and hashed artifacts, final-tree runtime receipts; no cache or acceptance from baseline.
- Project-owned Playwright integration example and real HTTP fixture checks; no required browser dependency.

## v0.5.x — deeper QA and knowledge

- Automatic Playwright/Cypress static discovery, task-scoped desktop/mobile browser gates, screenshot/overflow/error evidence, runtime setup preview/apply, and task-aware doctor preflight (automatic gate proposals currently require one conventional root Playwright config; nested/multiple workspace configs and Cypress runtime setup remain owner-configured).
- Generic browser exploration, accessibility assertions, visual comparison and screenshot/video interpretation beyond configured project-owned scenarios.
- Application-specific fixture/data isolation and performance thresholds; dependency-graph impact mapping.
- Owner-reviewed learning approval, cross-run metrics and eval suites; real project pilot.
- Goal-level checkpoints, safe pause/cancel and budget-aware recovery.

## v0.6 — multi-agent queue and runtime (implemented)

- Opt-in parallel developer waves with stable topological task order, exclusive path claims, isolated worker worktrees and shared limits.
- Hashed patches, conflict rejection, serial integration and full independent revalidation; no automatic branch deletion or merge to main.
- Provider dispatch interface: default Codex and trusted JSON CLI wrapper contract; missing usage fails closed.
- Status, private wave history and mock adapter/worker tests.

## v0.6.x — runtime extensions

- Approved multi-goal integration candidates, richer dynamic dependency scheduling and finer resource locks.
- Native provider integrations with measured sandbox/usage compatibility, hard cost reservation where supported.
- Parallel validation of independent tests, conflict-resolution proposals and durable recovery of uncertain work.

## v0.7 — Intelligent Resource Management (implemented, opt-in)

- Risk-aware model tiers, repair escalation, owner-configured modes and shared resource budgets.
- Per-task and per-model reported usage, rate and overspend warnings, local successful-task medians.
- Candidate-cycle/persistent-failure stops, explicit sufficient-quality policy, advisory backlog candidates and compact gate context.
- Preserve mandatory acceptance and safety evidence, existing configs and parallel integration contracts.

## v0.7.x — resource management extensions

- Live streaming usage and cancellation where provider support is verified; exact cost pricing and subscription quota visibility when available.
- Measured real-project routing quality, calibrated task complexity and richer progress signals beyond exact trees/failure fingerprints.
- Project-owned visual similarity measurements and evaluation suites; more granular context accounting.

## v0.8 — interactive workspace

- Implemented foundation: read-only `autodev doctor` checks local config validation, mandatory final-check presence and selected provider-command availability without running project checks, installers, providers or models.
- Implemented adaptive verification: Targeted, Standard and Full profiles use risk-aware task classification, planned scope and actual changed paths. Explicit goal-text limits cap execution; unsafe caps block acceptance. Reports retain profile reasons and executed/skipped checks. Smart Setup opts new configs in while existing configs preserve their legacy mandatory gates.
- Smart Setup recognizes explicitly named changed/targeted and unit/affected scripts as lower-profile gates; generic test/build commands remain Full.
- Browser QA discovery distinguishes declared packages from local CLIs, tests, projects/devices/viewports, literal routes and safe loopback `webServer` commands. `setup --preview` is read-only; `setup --apply` merges only confirmed browser config/gates, preserves owner settings, is idempotent and uses the protected config as the approval record. Task preflight blocks UI/browser goals that lack approved desktop/mobile runtime coverage before any AI call.
- Auto-generated Playwright gates use the existing bounded runtime QA lifecycle, a dynamic loopback port, per-run `baseURL` config wrapper, targeted spec/project selection, screenshot capture, overflow/page/console-error checks and hashed artifact receipts. Reports distinguish screenshot capture from independent visual review. No dependency/browser install occurs.
- Chat-first onboarding, goals, model and provider choices, run policies and budget controls.
- Dashboard for plan, agents, worktree status, acceptance evidence, costs, decisions, queue and logs.
- Pause, reprioritize, respond to decisions and resume; no silent change of autonomy mode.
- CLI remains a first-class interface and supports automation without UI.

## v0.9 — release and distribution

- Opt-in PR workflow with external CI requirements and owner-defined merge policy.
- Verified version and changelog generation, reviewed release notes, migration and rollback checks.
- Package distribution, container deployment and multi-project orchestration with explicit permission boundaries.

## Presentation Layer (implemented)

- Version 1 execution event envelope with run ID, timestamp, state projection and event-specific data; explicit Chat, Terminal, JSON, JSONL and Quiet modes.
- Coding-chat onboarding and compact local candidate report; existing CLI defaults and acceptance state remain authoritative.

## Future — VS Code Extension

- Dedicated Agent Orchestrator panel, visual agent graph and live activity stream.
- Task management, candidate diff viewer, Browser QA receipts and screenshot viewer.
- Token and budget monitoring, pause, stop and resume controls, run history.
- Integration with existing AI coding workflows through the versioned Presentation Layer event contract and authorized core commands. The extension must not duplicate scheduling, budget, verification or acceptance logic.
- Dashboard, MCP and extension implementation remain future work.

## Agent Skills Distribution (deferred)

- Package the existing local CLI as portable agent skills for Codex, Claude Code and Cursor, with documented installation, invocation, updates and compatibility checks.
- Evaluate Agensi.io as an initial marketplace: verify fees, payout terms, licensing, privacy, security, local CLI/worktree/process support and update mechanics before listing.
- Keep the MIT-licensed GitHub core free, independent and usable without marketplace accounts; distribute optional integration packages without coupling orchestration to marketplace infrastructure.
- Evaluate free and paid distribution options with owner approval; require explicit consent for paid external tool calls, data sharing and publication. Preserve existing permission boundaries, quality gates and resource budgets.
- Validate packaging and end-to-end execution in supported clients before publishing; do not assume marketplace-provided tools replace authenticated coding providers.

## Optional Agent Skills integration
Stage 4 supports project-native discovery and a bounded optional Uhanov/agent-skills registry. Keep both projects independent. Provider-specific usage confirmation, real-world relevance and revision pinning remain subject to field validation.

## Real-World Acceptance — Direct Checkout evidence

- Full local acceptance passed once: `npm test` 149/149 and `npm run check`.
- The two cart copies used for the December 30 pilot were clean and identical at `b282005c25752989295daa56b63ee8d6483d923f`.
- Help inspection confirmed `--ask-for-approval` is global and must precede `exec`; `--sandbox`, `--cd`, and `--model` are available on `exec`. `--effort` is absent from top-level help. The December 30 run pinned `--model gpt-6-luna --effort low` after `exec` because the default profile changed.
- Codex argument compatibility now derives supported flag locations from installed help output, caches those capabilities during a process, and blocks before model dispatch when required controls are unavailable. A focused regression test passed 2/2.
- The corrected direct command was accepted by argument parsing but stopped before provider dispatch because the execution environment denied access to `/Users/slava/.codex/memories_1.sqlite` (`Operation not permitted`). No model request or usage was recorded. The Orchestrator arm did not run.
- 2026-12-30 — An approved host CLI launch with workspace-write, approval never and subagents disabled succeeded. One Codex invocation (one completed turn, internal request count unknown) took 14.12 s excluding verification. No manual intervention after dispatch, no retry. Skill selection and use were not confirmed.
- The Checkout task file was 314 UTF-8 bytes. Cumulative provider input was 52,568 tokens including 44,433 cached. Output was 383. The 52,951 total exceeded the pair budget by 32,951. Usage arrived at turn completion, so the pre-call check could not enforce a hard ceiling.
- Only cart.mjs changed, HEAD stayed fixed and the independent UI gate passed once for empty and populated carts. Orchestrator Direct was skipped before dispatch. No paired overhead or 10% assessment is available.
- Direct Mode, Standard, Full and whole-system real-world readiness remain unproven.

#### December 30 — Direct-only follow-up

Run `20261230083745-bc18d876` reused the baseline and original task. The isolated copy at `9f87927` differed from `b282005` only in launch configuration (60,000 tokens, gpt-6-luna, developer-only wrapper enforcing low effort and no subagents). The comparison threshold was 58,246 tokens.

The router matched “dependencies” in “use no dependencies” and selected Full. The wrapper rejected the Planner invocation with exit 70 before starting a model turn. The run counted one failed adapter attempt with unknown usage. No coding agent ran, no skill was selected, no files changed in the candidate and no verification ran. Wall time of 0.51 s measures rejection only. No retries or post-launch interventions occurred.

Direct was unreachable under the original wording. The separate no-commit instruction also prevents the current commit step from reaching ready if implementation succeeds. That step was not exercised. Quality, latency and token overhead remain unmeasured.

#### December 30 — Real Direct result after normalization and no-commit support

Run `20261230084114-d4f50d43` used the unchanged Checkout task and the same isolated launch configuration as the rejected attempt. The router selected Direct automatically. One Developer using gpt-6-luna low completed without retries, Planner, Reviewer or human intervention after dispatch. No skills were selected or reported used. The staged cart.mjs matched the baseline byte for byte. HEAD stayed at 9f87927. No dependencies changed.

| Measurement | Saved baseline | Direct |
| --- | ---: | ---: |
| Input including cache | 52,568 | 56,795 |
| Cached input | 44,433 | 42,223 |
| Uncached input | 8,135 | 14,572 |
| Output | 383 | 450 |
| Total | 52,951 | 57,245 |
| Wall seconds | 14.12 | 19.52 |
| Coding agent invocations | 1 | 1 |
| UI acceptance | PASS once | PASS twice |

Total increased by 4,294 (+8.1%), below 58,246 and within the separate 60,000 budget. Uncached input rose by 6,437. The Direct prompt measured 4,726 bytes before adapter framing versus a 314-byte task file. The adapter took 18.148 s, leaving about 1.37 s outside it. Baseline timing excludes its independent check. Cache variation and model behavior prevent attributing the entire difference to orchestration.

The configured stage-both cart-ui-acceptance gate had no cache opt-in. Receipts 1 and 2 show identical commands on tree c09d9ede. The live run missed the no-repeat criterion even though dynamic gate reuse passed locally. This single pair establishes functional success for Checkout only. Standard and Full remain unverified in live use.

#### Stage 6 closure — local verification

The fake-agent Checkout fixture reproduced two executions of the configured gate against the same candidate. Configured and discovered checks now share receipt validation. The unchanged checker ran once and final acceptance reused its successful receipt. Editing the external checker on the same Git tree, explicitly disabling reuse or reading the clock each required a fresh execution.

The live pilot confirmed Direct functionality. The duplicate-check correction was verified locally only. Standard and Full have no live acceptance result. Token savings need further practical measurements across tasks.

### Execution Analytics — local measurement available

- `autodev stats` imports local Orchestrator run state and Codex session history incrementally. Configuration, routing and verification decisions remain independent of analytics. Local owner labels can link corrections, record acceptance and identify matched pairs. No agent evaluates task complexity.
- Archived Checkout reproduction with `autodev stats --checkout --compare` gives 52,951 versus 57,245 total tokens (+8.11%), 8,135 versus 14,572 uncached input tokens, one invocation each and equal result hashes. This is the original pair, not a second pilot. It does not show savings.
- The December 30 read-only Goal Breaker sample had 14 blocked run snapshots. Thirteen reported known totals (sum 1,460,686, median 38,181). Their execution modes were unavailable. Three Codex sessions lacked reliable task attribution, including two large mixed-model histories. Repeat import preserved sample sizes. No paired task cost or owner acceptance rate can be inferred.
- Next evidence needed: separate goals, matched inputs, owner acceptance and complete follow-up records across realistic tasks. Keep Standard and Full live acceptance open. Compare cost per accepted task including failed attempts before considering any routing changes.
