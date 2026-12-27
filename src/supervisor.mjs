import { git } from './process.mjs';

export const DEFAULT_SUPERVISION = Object.freeze({maxFindings:10,maxReplans:2});
export function supervisionConfig(value) {
  if (value === undefined) return {...DEFAULT_SUPERVISION};
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k=>!Object.hasOwn(DEFAULT_SUPERVISION,k))) throw new Error('Invalid supervision configuration');
  const limits = {...DEFAULT_SUPERVISION,...value};
  for (const [k,v] of Object.entries(limits)) {
    if (!Number.isSafeInteger(v) || v < 1 || v > 50) throw new Error('Invalid supervision limit: '+k);
  }
  return limits;
}
export function validFinding(f) {
  return f && typeof f.title === 'string' && f.title.trim() && f.title.length <= 160 &&
    typeof f.path === 'string' && f.path.length <= 300 && !/[:\\\0\r\n]/.test(f.path) && f.path.split('/').every(p=>p && p!=='.' && p!=='..' && p!=='.git') &&
    typeof f.excerpt === 'string' && f.excerpt.trim() && f.excerpt.length <= 500 &&
    typeof f.rationale === 'string' && f.rationale.trim() && f.rationale.length <= 1000 &&
    ['bug','regression','security','performance','duplication','missing-test','docs','architecture'].includes(f.category) &&
    ['in-scope','out-of-scope','owner-required'].includes(f.disposition);
}
// The source excerpt must actually occur in the committed snapshot. This is
// provenance, not proof the agent's diagnosis is correct.
export async function verifyFindings(state, findings, protectedChanges, budget = () => {}) {
  if (findings.length > state.supervision.limits.maxFindings) throw new Error('Discovery finding limit exceeded');
  const unique = new Set(), result = [];
  for (const f of findings) {
    budget();
    if (!validFinding(f) || protectedChanges([f.path],state.config).length) throw new Error('Invalid or protected discovery evidence path');
    const entry = await git(state.worktree,'ls-tree','-r','--full-tree',state.expectedHead,'--',':(literal)'+f.path);
    if (!/^100(?:644|755) blob [0-9a-f]+\t/.test(entry) || entry.includes('\n') || entry.split('\t')[1] !== f.path) throw new Error('Discovery evidence must reference a tracked regular file: '+f.path);
    const source = await git(state.worktree,'show',state.expectedHead+':'+f.path);
    if (!source.includes(f.excerpt.trim())) throw new Error('Unsubstantiated discovery excerpt: '+f.path);
    const key = JSON.stringify([f.category,f.path,f.excerpt.trim()]);
    if (unique.has(key)) continue;
    unique.add(key);
    result.push({...f,id:'finding-'+(result.length+1),commit:state.expectedHead});
  }
  return result;
}
export function validateExtension(state, tasks) {
  if (state.tasks.length+tasks.length > state.config.limits.maxTasks) throw new Error('Additional required work exceeds task budget; ask the owner to narrow the goal.');
  const titles = new Set(state.tasks.map(t=>t.title.trim().toLowerCase()));
  for (const task of tasks) {
    const title = task.title.trim().toLowerCase();
    if (titles.has(title)) throw new Error('Supervisor proposed duplicate work: '+task.title);
    if (state.goal.acceptance.length && !task.goalCriteria.length) throw new Error('Additional task must link to an owner criterion');
    if (task.goalCriteria.some(i=>i>state.goal.acceptance.length)) throw new Error('Supervisor referenced unknown owner criterion');
    titles.add(title);
  }
}
