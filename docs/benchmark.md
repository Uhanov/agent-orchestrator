# Orchestrator Benchmark Suite

## Scope and evidence

Version 2 uses one independent checkout per scenario, round and mode. No historical session totals enter a comparison. The measured outcome is a verified implementation under the configured limits. A live result is still pending. The tests exercise the engine against a local provider double and execute real assertions against broken and repaired snapshots.

| Suite | Coverage | Default rounds | Three-mode attempts |
|---|---|---:|---:|
| quick | Price | 1 | 3 |
| standard | Through refactoring in the table below | 3 | 63 |
| full | All eleven | 6 | 198 |

| Scenario | Contract and hidden checks |
|---|---|
| price | Currency presentation, zero and fractional dollar amounts |
| cart | Quantities, duplicates, empty carts and immutable inputs |
| stock | Atomic rejection, invalid quantities and replayed orders |
| bug | Tenant key collisions, partial payments and refunds |
| stack | Frontend search client, URL encoding, backend handler, JSON contract and errors using an in-process transport |
| panel | Real headless Chromium at 360 and 1280 CSS pixels, overflow, disclosure clicks, Escape, focus, errors and rejected promises |
| refactor | Tax policy extraction, rounding boundaries, preserved outputs and substitution of the policy module |
| parallel | Independent CSV escaping and shipping thresholds, disjoint unit gates and optional two-worker execution |
| large | Snapshot of the runner's actual src modules. Extend token budgeting without breaking callers or cache handling. It represents a multi-module repository, not a monorepo-scale workload. |
| performance | Lookup correctness, duplicate IDs and order on 4,000 items and 2,000 queries. Count ID reads against a 12,000-read ceiling. This measures algorithmic work independently of machine speed. |
| recovery | Repair an existing failed deduplication patch. Preserve distinct payments, reject duplicate notifications and allow pending-to-posted transitions. No artificial outage or chargeable retry. |

Use `--scenario ID` to select one task, `--modes baseline,orchestrator,skills` for any ordered subset and `--rounds N` to repeat. The first three rounds rotate all three modes. The next three reverse the order. A two-arm comparison alternates the starting arm. Each scenario offsets the starting order. This reduces order bias. Upstream cache warmth and model sampling remain uncontrolled.

## Reproduce a small comparison

Plan locally with `npm run benchmark -- --dry-run`. Planning reads inputs and Git revision metadata only. Local tests require Node 22+, Git and a Chromium executable for the panel case. On macOS Chrome uses its standard path. Set BENCH_CHROME to the absolute Chromium executable on other systems. If unavailable, the live panel preflight fails closed. For the test suite the panel test requires macOS Chrome or an explicit BENCH_CHROME.

## Provider selection

Use the same [JSON CLI v1](../README.md#provider-adapter-contract) as managed execution. Pass `--adapter /path/provider.json` with the inner provider object alone. For example, a wrapper installed inside your image might declare

```json
{"kind":"json-cli","name":"team-cli","command":["/opt/agent-wrapper"],"trustedAdapter":true,
 "capabilities":["read-only","workspace-write","structured-output","usage-reporting","direct","model-selection"]}
```

Run `npm run benchmark -- --dry-run --adapter /path/provider.json --model vendor/model`. Use a real supported ID. Omit effort unless the wrapper declares `reasoning-effort`. Parallel scenarios require `parallel`. The plan binds the adapter configuration hash and credential variable names. Rates are optional. Missing cache attribution leaves split pricing unknown.

For Baseline, handle `operation: "direct"` with developer permissions, the unmodified task and a null schema. Invoke the ordinary agent without role instructions. Report `value.status` as `completed` on successful process completion with actual v1 usage. Independent checks decide acceptance. Both managed arms use the usual role schemas. The Skills arm additionally supplies scenario guidance.

Real runs require local Docker and a trusted Linux image containing Node, Git, the selected agent and its wrapper if applicable. Its configured command must print a short plain version with `--version` offline. No local profile is mounted. Use noninteractive authentication available inside isolation or opt in to forwarding named credentials with `--auth-env TEAM_TOKEN` (comma-separated uppercase names ending in _KEY, _TOKEN, _PASSWORD or _CREDENTIALS). Values are visible to container processes. Use limited credentials on a trusted host. If login requires copying a personal profile, skip the real benchmark.

### Built-in Codex example

Omit the adapter flag for the legacy default. Keep credentials out of manifests, image layers and shell arguments. Coding-agent sandbox support must work inside the image. No privileged mode or host fallback is used. Docker is optional for the rest of Orchestrator. Build only after deciding on an approved CLI version. The build uses an empty context so no project code or solutions enter the image.

```sh
CODEX_VERSION="$(codex --version | awk '{print $NF}')"
docker build --build-arg CODEX_VERSION="$CODEX_VERSION" -t ao-bench:local - < scripts/benchmark/Dockerfile
IMAGE="$(docker image inspect ao-bench:local --format '{{.Id}}')"
MODEL=gpt-6-luna
bench=(--auth-env CODEX_API_KEY --suite quick --scenario price --modes baseline,orchestrator --rounds 1 --image "$IMAGE" --model "$MODEL" --effort low --tokens 80000 --budget 160000 --estimate 55000 --calls 1 --minutes 5)
npm run benchmark -- "${bench[@]}" --dry-run
```

The example targets Bash or zsh and uses the previous pilot's model only if available to the account. A one-call cap measures single-call capability and blocks any additional role. Increase the cap in a separate approved plan for multi-role evaluation. The archived Checkout pair motivates a rough planning assumption of 55,000 tokens per arm. Different prompts and caches can change this substantially.

After separate authorization, set PLAN_ID to the exact dry-run plan.id. Keep all options unchanged.

```sh
npm run benchmark -- "${bench[@]}" --confirm "$PLAN_ID"
```

Use `--rates U,C,O` for uncached input, cached input and output prices in a single currency per million tokens. Supply the actual provider rates. The optional `--spend AMOUNT` reserves an entire arm at the highest supplied rate before dispatch. Planning multiplies estimated tokens per arm by scheduled attempts and the cheapest and highest rates. Without an estimate it uses the per-arm token allowance. Unknown pricing stays null. No pricing service is contacted.

Review the manifest, check programs, number of attempts, model, limits and schedule. After obtaining budget authorization, repeat the same command with `--confirm PLAN_ID` in place of `--dry-run`. Explicit model and suite token budget are required for execution. Changing the source, acceptance program, scenario, model, limits or README option changes the plan ID. Keep the runner revision fixed. Omitted confirmation defaults to planning. An explicit dry run always wins.

- `--tokens` and `--calls` cap admission per arm. `--budget` is the total token allowance. Each remaining arm must fit its full token allowance. Unknown usage or a reported overrun stops further dispatch. Calls are coding-agent invocations. Internal provider requests and internal retries may be invisible.
- `--minutes` is the per-arm execution window. The window includes workspace preparation, provider execution and external evaluation. One-time suite preflight, cleanup and report generation are separate. Verification uses remaining time. Timeout, missing checks and ambiguous results cannot pass. Provider totals arrive after a turn. A final response can exceed an allowance. Neither token nor price caps guarantee a billing ceiling. Rates exclude tool charges and any provider-specific discounts or fees.
- The harness runs unattended with zero human follow-ups and no automatic rerun. Failed attempts stay in the report. An interrupted or unmetered provider may leave costs unknown. A failed or partial suite exits nonzero. A new suite needs fresh authorization. Use a new `--out DIRECTORY` or the default timestamped directory.

## Controls

Each arm gets a new temporary Git repository, identical source bytes, model and reasoning settings, task text, public check, workspace-write sandbox and approval policy never. The runner checks the Git tree against the preflight snapshot. It removes only its disposable checkout after measuring. Avoid external worktree overrides. Run in an isolated trusted environment with the same agent settings and tool access for all modes. The model runs inside a fresh container with the current arm and read-only runner code mounted. The original source checkout, solution fixtures, acceptance program, host chat history and previous outputs are outside those mounts. The judge program is materialized in a sibling directory only after dispatch ends. Each worker gets a new HOME. Use a clean image without bundled task solutions or user history. This does not isolate remote service caches or prevent access to public information over the network. The independent judge executes candidate code on the local host. Use a disposable trusted test machine without personal data, credentials or sensitive network access.

- Baseline sends the complete task to the selected agent through its direct adapter path. The agent can inspect, edit, run tools and self-correct within its turn. No role prompt or response schema is added.
- Orchestrator uses the existing managed engine, automatic routing, role permission limits, verification and telemetry. The experiment disables additional Skill guidance for this arm.
- Orchestrator + Skills uses the same engine with local registry selection enabled. The files are present in every arm. Supplied guidance and provider-confirmed use remain separate. Native discovery may occur in all arms.

Managed roles share the invocation allowance and use the same requested model. Read-only roles retain their restrictions. The engine allows one implementation attempt per task. The parallel scenario permits temporary local commits in every arm for integration. It requests independent work explicitly. Use actual parallelism receipts to check whether the scheduler ran concurrently. The harness neither forces a mode nor asks for extra review. Managed internal checks and handoffs count toward time and cost. The final external evaluation runs identically for each arm. Success requires a ready result, in-scope edits, metered usage within limits and both verification results. Inspect external acceptance separately when a technically correct implementation was blocked by the engine. Check results establish technical quality only. Record user acceptance outside this automated comparison.

## Custom projects

Copy [suite.json](../scripts/benchmark/suite.json) and point `--manifest PATH` at the copy. Relative paths resolve from the manifest. Use an explicit allowlist of regular project files, including necessary test inputs. Hidden paths, symlinks, parent traversal and the injected Skill registry are excluded. This is a self-contained snapshot. No dependency installation, Git history, live project configuration or external services are copied. The runner supplies its own benchmark config. Include applicable AGENTS.md rules. Check that the benchmark permissions and selected files respect project policy.

For custom manifests, Quick selects the first case, Standard selects the first two and Full selects all cases. Provide optional numeric version and skillVersion and hexadecimal skillCommit when supplying guidance from an external release. No external Skills library is required. Each case has a unique ID, task text and editable file list. The prompt appends permitted paths, no commit/push and public check argv. The trusted check array must pass on the starting snapshot without arguments and fail with the case ID appended. This gives both arms a reproducible public regression. The separate `accept` Node module receives the case ID and reads the candidate from its current working directory. It must fail on the starting snapshot and pass on a correct solution. Exit 0 means pass and 1 means failure. Provide a standalone module using Node built-ins. Source execution is local, so use only trusted projects, scenarios and test programs. The isolated judge copies permitted edited files and restores all other inputs from the frozen source. The Skill string contains relevant guidance shared across cases. Keep solutions and private test expectations out of it.

## Interpreting evidence

The runner checkpoints report.json, report.md and report.html after each arm. JSON contains per-attempt receipts, input and cached subsets, uncached input, output, total, estimated price, timing, call counts, retries, interventions, scope, verification, group distributions and matched deltas. Time includes dispatch and external checks. Managed CPU and prompt bytes are diagnostics. Baseline prompt overhead cannot be inferred by converting bytes to tokens.

Distributions report median, minimum, maximum and known sample size. Aggregate tokens and estimated cost per success include failed attempts in the numerator. Missing costs or zero successes yield null. Each pair is matched independently by scenario, round, source tree and task digest. Report raw differences even for failures. Token savings percentages require both arms to pass. Baseline to Orchestrator isolates the managed workflow. Orchestrator to Skills measures the incremental guidance effect. Review all failures, incomplete schedules and per-case outcomes before interpreting those deltas. Do not infer savings from one run, mixed tasks or mock output.

For the built-in suite only, include `--readme` in the approved plan to regenerate the bounded README section after a complete metered run with acceptance receipts, including negative outcomes. Use the real authenticated CLI for publication. The generated section links to docs/benchmark-results.json. Reproduce from the recorded commit, clean image ID and command. Custom reports use a MANIFEST_PATH placeholder to avoid disclosing local paths. Skills guidance is identified by its digest when no external release is supplied. Human active time, unreported usage and subscription charges stay unknown. The runner trusts the local provider executable and cannot attest its identity. Tests never request publication. Keep the generated reports with the code revision and applicable rate schedule.
