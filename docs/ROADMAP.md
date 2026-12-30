# Roadmap

The product is goal-driven development orchestration, not a replacement model. Keep the owner in control of requirements, cost, release and external actions.

## Architecture Stabilization & Real-World Reliability — active priority

Feature work is paused through the comparative acceptance review. Distribution, dashboard, MCP and editor integrations below are deferred. Keep the CLI, provider interfaces and existing state readable throughout migration.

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

Use the [cart protocol](../test/fixtures/reliability/README.md) with an approved budget. Compare all six tasks with direct coding under equal conditions. Publish per-case failures, interventions, actual usage, latency and call counts. Require measurable benefit with no loss of correctness or safety before resuming feature work.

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

### 6. Real-World Acceptance — Direct Checkout accepted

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
