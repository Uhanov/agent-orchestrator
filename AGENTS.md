# Development rules for agent-orchestrator

- Keep runtime dependency-free on Node.js 22+ unless a concrete need is discussed.
- The orchestrator owns the state machine, budgets, branch, commits and required gates; agents cannot declare acceptance.
- Use argv arrays without shell interpolation. Keep writes scoped to candidate worktrees; protect project control files.
- Keep provider implementations interchangeable. Codex is the initial adapter; do not make unsupported claims about other agents.
- Reproduce failures using the local fake-agent fixture; do not spend live model tokens in tests.
- Fail closed on missing required verification, unknown model usage, branch changes or ambiguous command outcomes.
- Preserve user work and never push, merge, delete branches or deploy by default.
- Run npm run check and npm test before changes are accepted.
