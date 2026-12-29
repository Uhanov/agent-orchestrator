# Cart reliability protocol

Use a fresh copy of the cart directory as a standalone Git project for each case and arm. Keep tasks.json and check.mjs in the harness outside the candidate. Commit the same starting files and authorized gate configuration in each isolated copy. Pass the exact text for one key in tasks.json. From the candidate root invoke Node with the absolute path to check.mjs and that key as separate arguments. The baseline intentionally fails every case. Run only the selected case.

CSS and UI checks here are source and markup smoke checks. For acceptance require actual desktop and mobile browser evidence with the configured runtime gates. Check the cart width at 320px and 1024px, padding, empty button state and enabled checkout after populating the cart. Treat missing browser coverage as blocked. For targeted, audit the command receipts for the absence of full regression. For recovery inject a single known, metered developer failure before writes in both arms. Verify preserved plan, branch, budget and final pricing behavior. The local fixture uses an explicit resume and counts that intervention.

## Paid pilot after budget approval

**Status — halted before provider dispatch.** On 2026-12-29, after owner approval for one pair and a 20,000 token total ceiling, the first command was rejected because `--ask-for-approval` was placed after `exec`. Help inspection corrected its placement and added a cached compatibility preflight. The corrected direct command then stopped before provider dispatch because the environment denied access to `/Users/slava/.codex/memories_1.sqlite` (`Operation not permitted`). No provider usage was recorded, no Orchestrator arm ran, and no retry occurred. Resolve local Codex state access and obtain fresh authorization before another attempt.

Before that failed command, both fixture copies were committed identically at `64e4174e83d537c166d60662e369eea5d7bfd190`. Model was configured as `gpt-6-luna`, reasoning effort `low`, sandbox `workspace-write`, multi-agent disabled, and the same objective UI check was configured. The attempted command was rejected locally, so model, reasoning, permissions and usage were never validated on a provider request.

Prepared copies share commit `b282005c25752989295daa56b63ee8d6483d923f`. The attempted direct command used global `--ask-for-approval never` before `exec`, `--no-subagents`, `workspace-write`, the local checkout and the agreed prompt. It failed while initializing local Codex state. Measured provider tokens are zero.

1. Start with one paired source-only CSS edit on fresh identical commits. Record the base, provider version, model, permissions and allowed checks. Alternate which arm goes first.
2. Run the independent assertion in both arms. Record all interventions including setup, manual retries and configuration corrections. Preserve blocked outcomes. Compare the phase and tool logs only after both arms finish.
3. Reconcile provider usage and remaining authorization before any further pair. Stop at the approved boundary, on unknown usage, an unexpected scope change or a provider denial. Expand to the six-case protocol only within a separately agreed scope.

Pair the ordinary coding agent and the orchestrator on identical base trees with the same provider, model, sandbox, instructions, checks and time and token ceilings. Use fresh sessions, alternate order and include setup and recovery time. Retain all outcomes, including blocked attempts. Stop on unknown usage or provider denial. Never substitute fixture tokens for real measurements.

Record case, arm, base SHA, provider/model, outcome, independent check receipts, wall time, model calls, reported input/output/cached tokens, owner interventions and reason for each stop. Count each human clarification, configuration repair or manual restart after initial dispatch. Count cached input once within input. Report raw paired differences and totals including failures. Require at least equal independently verified successes, no additional safety violations and a reduction in interventions or total tokens. Report latency and call tradeoffs separately. Six pairs are pilot evidence only.

## Stage 4 local routing comparison

Run `node --test --test-name-pattern="adaptive cart" test/orchestrator.test.mjs`. The numbers below were recorded at stage 4 (3b1592f). The fake coding provider edits isolated cart copies. The control forces the previous role sequence through a Mandatory Planner rule. This is a within-version comparison, with the extra rule in the control prompt. The CSS case deliberately asks for a source edit (“Change padding to 16px in cart.css”) and uses Smart Setup checks with only the provider replaced. UI, logic and modules use the corresponding task texts. UI checks markup only. These are routing fixtures, separate from the paid browser acceptance protocol above.

| Case | Route | Calls, control → routed | UTF-8 prompt bytes, control → routed | Phase starts, control → routed |
| --- | --- | --- | --- | --- |
| CSS with registry guidance | Direct | 4 → 1 | 23621 → 4673 | 4 → 3 |
| Checkout UI | Direct | 4 → 1 | 24172 → 4530 | 4 → 3 |
| Subtotal | Standard | 4 → 2 | 24046 → 11435 | 4 → 3 |
| Shipping and receipt | Full | 4 | 24821 | 4 |

Prompt bytes sum the orchestrator-generated prompt passed to each adapter before transport framing. They exclude provider internals, subsequent file reads, model output and tool traffic. Phase starts count setup, planning when needed, task and final. The multi-module case keeps Full and has no separate control. Counts are local observations, with no inference about paid tokens, model quality or latency.
