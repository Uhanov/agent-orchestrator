import { normalizeTasks, roleContract } from './contracts.mjs';
import { isDeepStrictEqual } from 'node:util';

// Only a terminal admission denial with no model output or tool activity is recoverable.
// A timeout, partial turn, or ambiguous provider error remains an unknown-usage failure.
export function rateLimitDenial(result) {
  if (result.code !== 1 || result.timedOut || result.overflow || result.interrupted) return null;
  let events;
  try { events = result.stdout.split('\n').filter(Boolean).map(line => JSON.parse(line)); }
  catch { return null; }
  if (events.length !== 4 || events[0].type !== 'thread.started' || events[1].type !== 'turn.started' ||
      events[2].type !== 'error' || events[3].type !== 'turn.failed') return null;
  const message = events[2].message;
  if (typeof message !== 'string' || events[3].error?.message !== message ||
      !/^(?:You[’']ve hit your usage limit\b|Rate limit exceeded\b|Too many requests\b)/i.test(message)) return null;
  return { message };
}

export function recoverableProviderPause(state, receipt, plan, invocation) {
  const denial = rateLimitDenial(receipt);
  const call = state.agentUsage?.at(-1);
  const role = call?.role;
  if (!denial || state.status !== 'blocked' || state.inFlight || state.unknownUsageCalls !== 1 ||
      state.parallel?.activeWave != null || call?.known !== false || call.n !== state.agentCalls ||
      invocation?.role !== role || invocation.cwd !== state.worktree ||
      invocation.sandbox !== roleContract(role).sandbox) return null;
  if (role === 'planner' && state.phase === 'planning' && !state.tasks.length) return {...denial,role};
  if (plan?.status !== 'ready' || !isDeepStrictEqual(normalizeTasks(state.goal,plan.tasks),state.tasks) || state.completed.length !== state.taskIndex) return null;
  if (role === 'developer' && state.phase.startsWith('task:') && state.attempt >= 1 && state.taskIndex < state.tasks.length) return {...denial,role};
  if (role === 'reviewer') {
    const stage = state.phase === 'final' ? 'final' : state.phase.startsWith('task:') ? 'task' : null;
    const gate = state.gateHistory?.at(-1);
    if (stage && gate?.stage === stage && gate.tree && gate.checks.every(check=>check.passed)) return {...denial,role,reviewStage:stage,tree:gate.tree};
  }
  return null;
}
