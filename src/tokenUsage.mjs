const count = value => Number.isSafeInteger(value) && value >= 0;

export function tokenBudgetConfig(value) {
  if (value === undefined) return { cachedInputWeight: 1 };
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => key !== 'cachedInputWeight') ||
      !Number.isFinite(value.cachedInputWeight) || value.cachedInputWeight <= 0 || value.cachedInputWeight > 1) {
    throw new Error('Invalid tokenBudget.cachedInputWeight (must be greater than 0 and at most 1)');
  }
  return value;
}

// Cached input and reasoning output are subsets of their respective totals.
// A provider with missing cache accounting receives no discount.
export function budgetTokens(usage, details, policy) {
  const { cachedInputWeight } = tokenBudgetConfig(policy);
  const cached = details?.cachedInputTokens;
  if (!usage.known || !count(cached) || !count(details?.inputTokens) || cached > details.inputTokens) return usage.tokens;
  return Math.ceil(usage.tokens - cached * (1 - cachedInputWeight));
}

// Codex exec is a single-turn invocation. Only the terminal turn receipt is
// authoritative; intermediate token_count/usage snapshots can be cumulative.
// Multiple distinct terminal receipts are ambiguous for this adapter.
export function codexUsage(stdout,onEvent) {
  const terminal = new Map();
  const tools = new Set();
  const skillsUsed = new Set();
  const legacyTools = new Set();

  for (const line of stdout.split('\n')) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    onEvent?.(event);
    if (event.type==='skill.used' && typeof event.id==='string') skillsUsed.add(event.id);
    if (event.type === 'item.started' && event.item?.type === 'tool_call') tools.add(event.item.id ?? `anonymous-${tools.size}`);
    if (event.type === 'item.started' && ['command_execution','file_change','mcp_tool_call','web_search'].includes(event.item?.type)) legacyTools.add(event.item.id ?? `anonymous-${legacyTools.size}`);
    if (event.type !== 'turn.completed') continue;
    // One invocation has one terminal turn. Identical anonymous replays
    // are harmless, conflicting receipts still invalidate accounting.
    const id = event.turn_id == null ? null : String(event.turn_id);
    const previous = terminal.get(id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(event.usage)) terminal.set(id, null);
    else if (!terminal.has(id)) terminal.set(id, event.usage);
  }
  const u = terminal.size === 1 ? terminal.values().next().value : null;
  const known = !!u && count(u.input_tokens) && count(u.output_tokens) && count(u.input_tokens + u.output_tokens) &&
    (u.cached_input_tokens === undefined || (count(u.cached_input_tokens) && u.cached_input_tokens <= u.input_tokens)) &&
    (u.reasoning_output_tokens === undefined || (count(u.reasoning_output_tokens) && u.reasoning_output_tokens <= u.output_tokens));
  const details = known ? { inputTokens: u.input_tokens, outputTokens: u.output_tokens } : {};
  if (known && u.cached_input_tokens !== undefined) details.cachedInputTokens = u.cached_input_tokens;
  if (known && u.reasoning_output_tokens !== undefined) details.reasoningOutputTokens = u.reasoning_output_tokens;
  return { ...(skillsUsed.size?{skillsUsed:[...skillsUsed]}:{}), usage: { tokens: known ? u.input_tokens + u.output_tokens : 0, known }, details, toolCalls: tools.size || legacyTools.size };
}

export function usageTotals(calls=[]) {
  const measured=calls.filter(c=>!c.admissionDenied);
  const sum=field=>measured.length && measured.every(c=>c.known && count(c[field]))
    ? measured.reduce((n,c)=>n+c[field],0) : null;
  return {input:sum('inputTokens'),cached:sum('cachedInputTokens'),output:sum('outputTokens')};
}
