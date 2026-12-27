# Contributing

Run `npm run check` and `npm test` before submitting changes. Use focused tests and deterministic fake adapters; tests must not spend live model usage. Describe the affected behavior, acceptance criteria, security implications and relevant evidence. Use Conventional Commits.

Keep the orchestrator dependency-free unless an essential use case justifies review. Provider adapters must report actual usage and failure modes rather than silently claiming support. Never weaken acceptance gates, branch safety, or budget control to make a task pass.
