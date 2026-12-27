// Baseline is shipped with Autodev so it cannot be removed by editing a target prompt.
export const ENGINEERING_POLICY = `Engineering quality baseline:
- Before adding code, search for existing implementations, shared utilities, types, components, services and state. Reuse appropriate existing abstractions; avoid duplicated business rules and competing sources of truth.
- Keep the solution small and readable (KISS/YAGNI). Apply DRY and SOLID pragmatically, not by introducing premature abstractions or needless layers.
- Avoid hard-coded environment-specific values, credentials, magic strings/numbers and ad-hoc configuration. Use the project's established configuration, constants, types and validation patterns. Simple self-explanatory literals are fine.
- Prefer existing dependencies and platform APIs. Do not introduce a library merely for convenience. New dependencies or protected configuration changes require an explicit owner decision and justified trade-offs.
- Preserve established architecture, conventions, public contracts, behavior, migration compatibility and accessibility where applicable. Do not refactor unrelated code.
- Handle failures at the appropriate boundary. Do not swallow errors, disable lint/type checks, loosen assertions, add broad mocks, or modify tests just to obtain a pass.
- Remove temporary debug code, dead imports, abandoned branches and scaffolding introduced by the task. Avoid unsupported placeholders or claims of completeness.
- Add meaningful focused tests for changed behavior and known regressions; use existing test infrastructure. Do not repeat expensive full suites on every small edit when a configured targeted gate is sufficient.
- Consider privacy, authorization, security, performance, responsive behavior and accessibility proportionately to the change.
- Explain any unavoidable exception with evidence. Project-specific rules may add stricter requirements, never authorize bypass of the orchestrator's scope, budgets or acceptance gates.`;

const DOMAIN_POLICY = {
  ui: 'Use existing design tokens, components, accessible controls and locale keys. Verify real user journeys, responsive layout, loading/empty/error/retry states and keyboard access. Do not simulate working actions or silently change approved design.',
  security: 'Check authorization server-side at every boundary, validate untrusted input, minimize returned data, avoid leaking secrets and test denied access.',
  data: 'Keep a single state owner, enforce constraints and transactionality, test fresh installation and upgrade, rollback/recovery and preservation of existing data.',
  integration: 'Check contracts, errors, retries, timeouts, idempotency and duplicate events. Use isolated fixtures; distinguish mock from live evidence and never change external services.',
  release: 'Check reproducible configuration, environment isolation and compatibility. Use the same candidate SHA for release evidence; do not deploy, migrate production or publish.',
  core: 'Trace requirements to implementation and verification. Inspect callers and affected invariants; distinguish unit, integration, browser, production-like and external evidence. Missing evidence is not success.',
  docs: 'Update the canonical documentation and roadmap when behavior changes; do not duplicate or silently alter owner-approved decisions.'
};
export function domainPolicy(domains) {
  return domains.map(d => DOMAIN_POLICY[d]).filter(Boolean).join('\n');
}
