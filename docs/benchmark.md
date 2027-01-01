# Orchestrator Benchmark Suite

The comparison unit is one scenario in one round. The runner uses Node 22+, Git and the existing Codex adapter. Planning requires no provider. It does not import historical pilots or observer sessions.

| Suite | Scenarios | Rounds by default | Attempts |
|---|---|---:|---:|
| quick | Store price formatting | 1 | 3 |
| standard | Quick plus cart totals | 3 | 18 |
| full | Standard plus transactional stock and idempotent checkout | 6 | 54 |

Every round runs all three modes. The first three rounds rotate the first mode and the next three reverse the order. Full covers all six permutations per case. Quick is a smoke comparison. Use `--rounds N` to change replication. Suites select the first one, first two or all scenarios in manifest order.

## Plan and approve

```sh
npm run benchmark -- --dry-run --suite quick --model MODEL_ID --effort low --tokens 60000 --budget 180000 --minutes 5 --calls 6 --estimate 30000
```

Replace MODEL_ID with an available model. Values above illustrate planning only. Use `--rates U,C,O` for uncached input, cached input and output prices in a single currency per million tokens. Supply the actual provider rates. The optional `--spend AMOUNT` reserves an entire arm at the highest supplied rate before dispatch. Planning multiplies estimated tokens per arm by scheduled attempts and the cheapest and highest rates. Without an estimate it uses the per-arm token allowance. Unknown pricing stays null. No pricing service is contacted.

Review the manifest, check programs, number of attempts, model, limits and schedule. After obtaining budget authorization, repeat the same command with `--confirm PLAN_ID` in place of `--dry-run`. Explicit model and suite token budget are required for execution. Changing the source, acceptance program, scenario, model, limits or README option changes the plan ID. Keep the runner revision fixed. Omitted confirmation defaults to planning. An explicit dry run always wins.

- `--tokens` and `--calls` cap admission per arm. `--budget` is the total token allowance. Each remaining arm must fit its full token allowance. Unknown usage or a reported overrun stops further dispatch. Calls are coding-agent invocations. Internal provider requests and internal retries may be invisible.
- `--minutes` is the per-arm execution window. Workspace creation, preflight, cleanup and report generation are outside it. Verification uses remaining time. Timeout, missing checks and ambiguous results cannot pass. Provider totals arrive after a turn. A final response can exceed an allowance. Neither token nor price caps guarantee a billing ceiling. Rates exclude tool charges and any provider-specific discounts or fees.
- The harness runs unattended with zero human follow-ups and no automatic rerun. Failed attempts stay in the report. An interrupted or unmetered provider may leave costs unknown. A failed or partial suite exits nonzero. A new suite needs fresh authorization. Use a new `--out DIRECTORY` or the default timestamped directory.

## Controls

Each arm gets a new temporary Git repository, identical source bytes, model and reasoning settings, task text, public check, workspace-write sandbox and approval policy never. The runner checks the Git tree against the preflight snapshot. It removes only its disposable checkout after measuring. Avoid external worktree overrides. Run in an isolated trusted environment with the same Codex settings and tool access for all modes. Filesystem copies do not isolate host credentials, installed native Skills, network access or model caches.

- Baseline sends the complete task to ordinary Codex exec over stdin. The agent can inspect, edit, run tools and self-correct within its turn. No role prompt or response schema is added.
- Orchestrator uses the existing managed engine, automatic routing, role permission limits, verification and telemetry. The experiment disables additional Skill guidance for this arm.
- Orchestrator + Skills uses the same engine with local registry selection enabled. The files are present in every arm. Supplied guidance and provider-confirmed use remain separate. Native discovery may occur in all arms.

Managed roles share the invocation allowance and use the same requested model. Read-only roles retain their restrictions. The engine allows one implementation attempt per task. The harness neither forces a mode nor asks for extra review. Managed internal checks and handoffs count toward time and cost. The final external evaluation runs identically for each arm. Success requires a ready result, in-scope edits, metered usage within limits and both verification results. Inspect external acceptance separately when a technically correct implementation was blocked by the engine. Check results establish technical quality only. Record user acceptance outside this automated comparison.

## Custom projects

Copy [suite.json](../scripts/benchmark/suite.json) and point `--manifest PATH` at the copy. Relative paths resolve from the manifest. Use an explicit allowlist of regular project files, including necessary test inputs. Hidden paths, symlinks, parent traversal and the injected Skill registry are excluded. This is a self-contained snapshot. No dependency installation, Git history, live project configuration or external services are copied. The runner supplies its own benchmark config. Include applicable AGENTS.md rules. Check that the benchmark permissions and selected files respect project policy.

Each case has a unique ID, task text and editable file list. The prompt appends permitted paths, no commit/push and public check argv. The trusted check array must pass on the starting snapshot without arguments and fail with the case ID appended. This gives both arms a reproducible public regression. The separate `accept` Node module receives the case ID and reads the candidate from its current working directory. It must fail on the starting snapshot and pass on a correct solution. Exit 0 means pass and 1 means failure. Provide a standalone module using Node built-ins. Source execution is local, so use only trusted projects, scenarios and test programs. The isolated judge copies permitted edited files and restores all other inputs from the frozen source. The Skill string contains relevant guidance shared across cases. Keep solutions and private test expectations out of it.

## Interpreting evidence

The runner checkpoints report.json, report.md and report.html after each arm. JSON contains per-attempt receipts, input and cached subsets, uncached input, output, total, estimated price, timing, call counts, retries, interventions, scope, verification, group distributions and matched deltas. Time includes dispatch and external checks. Managed CPU and prompt bytes are diagnostics. Baseline prompt overhead cannot be inferred by converting bytes to tokens.

Distributions report median, minimum, maximum and known sample size. Aggregate tokens and estimated cost per success include failed attempts in the numerator. Missing costs or zero successes yield null. Matched deltas use all-pass triples only. Review all failures, incomplete schedules and per-case outcomes before interpreting those deltas. Do not infer savings from one run, mixed tasks or mock output.

Include `--readme` in the approved plan to regenerate the bounded README section after a complete metered run with acceptance receipts, including negative outcomes. Use the real authenticated CLI for publication. The runner trusts the local provider executable and cannot attest its identity. Tests never request publication. Keep the generated reports with the code revision and applicable rate schedule.
