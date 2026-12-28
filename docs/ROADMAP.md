# Roadmap

The product is goal-driven development orchestration, not a replacement model. Keep the owner in control of requirements, cost, release and external actions.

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

### Agent Skills Distribution (planned)

- Package the existing local CLI as portable agent skills for Codex, Claude Code and Cursor, with documented installation, invocation, updates and compatibility checks.
- Evaluate Agensi.io as an initial marketplace: verify fees, payout terms, licensing, privacy, security, local CLI/worktree/process support and update mechanics before listing.
- Keep the MIT-licensed GitHub core free, independent and usable without marketplace accounts; distribute optional integration packages without coupling orchestration to marketplace infrastructure.
- Evaluate free and paid distribution options with owner approval; require explicit consent for paid external tool calls, data sharing and publication. Preserve existing permission boundaries, quality gates and resource budgets.
- Validate packaging and end-to-end execution in supported clients before publishing; do not assume marketplace-provided tools replace authenticated coding providers.

## Optional Agent Skills integration
Implemented opt-in bounded local entrypoint selection and per-call supplied-skill hashes. No external code execution or model calls for selection. Pending real provider calibration, reference access in isolated worktrees, presentation wiring and pinned revision enforcement.
