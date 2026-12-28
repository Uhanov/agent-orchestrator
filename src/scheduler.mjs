import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { execute, git, passed } from './process.mjs';

export function validateParallel(value) {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(k=>!['maxWorkers','tokenReservePerWorker'].includes(k)) ||
      !Number.isSafeInteger(value.maxWorkers) || value.maxWorkers<2 || value.maxWorkers>4 ||
      !Number.isSafeInteger(value.tokenReservePerWorker) || value.tokenReservePerWorker<1)
    throw new Error('Invalid parallel configuration: maxWorkers 2–4 and positive tokenReservePerWorker required');
}
function validPath(p) {
  return typeof p==='string' && p.length<=240 && !/[:\\\0\r\n]/.test(p) &&
    p.split('/').every(part=>part && part!=='.' && part!=='..' && part.toLowerCase()!=='.git');
}
export function validateGraph(tasks) {
  for (const [index,t] of tasks.entries()) {
    if (!Array.isArray(t.dependsOn) || new Set(t.dependsOn).size!==t.dependsOn.length ||
        t.dependsOn.some(i=>!Number.isSafeInteger(i) || i<1 || i>index) ||
        !Array.isArray(t.paths) || t.paths.length>30 || new Set(t.paths).size!==t.paths.length ||
        !t.paths.every(validPath)) throw new Error('Invalid task dependency or path scope: '+t.title);
  }
  return tasks;
}
const matches = (file,prefix) => file===prefix || file.startsWith(prefix+'/');
const overlap = (a,b) => matches(a.toLowerCase(),b.toLowerCase()) || matches(b.toLowerCase(),a.toLowerCase());
export function assertPathScope(task,paths) {
  if (!task.paths?.length) return; // Empty scope requests sequential execution.
  const outside=paths.filter(p=>!task.paths.some(s=>matches(p,s)));
  if(outside.length) throw new Error('Changes outside declared task path scope: '+outside.join(', '));
}
// Stable topological plan order, contiguous waves, no competing path claims.
// Missing scope or a dependency on an unaccepted task makes the next task serial.
export function chooseWave(state) {
  const cfg=state.config.parallel;
  if (!cfg || state.parallel?.disabled || state.attempt || state.feedback) return [];
  const remainingCalls=state.config.limits.maxAgentCalls-state.agentCalls;
  const remainingTokens=state.config.limits.maxReportedTokens-(state.budgetTokens ?? state.reportedTokens);
  // Leave one call per task for review, plus a final reviewer. Token reserve is
  // an admission estimate, not a provider-enforced hard token limit.
  const slots=Math.min(cfg.maxWorkers,Math.floor((remainingCalls-1)/2),Math.floor(remainingTokens/cfg.tokenReservePerWorker));
  const indices=[], scopes=[];
  for(let i=state.taskIndex;i<state.tasks.length && indices.length<slots;i++){
    const t=state.tasks[i];
    if(!t.paths?.length || !Array.isArray(t.dependsOn) || t.dependsOn.some(n=>n>state.taskIndex) ||
       t.paths.some(p=>scopes.some(q=>overlap(p,q)))) break;
    indices.push(i);
    scopes.push(...t.paths);
  }
  return indices.length>1 ? indices : [];
}
const hash=data=>createHash('sha256').update(data).digest('hex');
export async function makePatch(worktree,path) {
  const r=await execute(['git','diff','--cached','--binary','--full-index','--no-ext-diff','--no-textconv','HEAD','--'],{cwd:worktree});
  if(!passed(r)) throw new Error('Unable to capture complete worker patch');
  await writeFile(path,r.stdout,{mode:0o600,flag:'wx'});
  return {patch:path,sha256:hash(r.stdout)};
}
export async function verifyPatch(worker) {
  const content=await readFile(worker.patch);
  if(hash(content)!==worker.sha256) throw new Error('Worker patch integrity changed');
}
// Call only after the parent has persisted its in-flight integration marker.
export async function applyPatch(cwd,worker) {
  await verifyPatch(worker);
  if(!worker.paths.length) return;
  await git(cwd,'apply','--index','--check','--',worker.patch);
  await git(cwd,'apply','--index','--binary','--',worker.patch);
  const tree=await git(cwd,'write-tree');
  if(await git(cwd,'diff','--name-only','-z',worker.tree,tree,'--',...worker.paths.map(p=>':(literal)'+p))) throw new Error('Integrated paths differ from the worker snapshot');
}
