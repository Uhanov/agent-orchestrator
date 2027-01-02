import { tokenBudgetConfig } from './tokenUsage.mjs';
import { mkdir, readFile, writeFile, rename, readdir, open, unlink, realpath, lstat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve, isAbsolute, relative } from 'node:path';
import { git, execute, passed } from './process.mjs';
import { randomUUID } from 'node:crypto';
import { adapterCapabilities,providerModels,validateProvider } from './providers.mjs';
import { validateParallel } from './scheduler.mjs';
import { supervisionConfig } from './supervisor.mjs';
import { validateQA } from './qa.mjs';
import { validateQuality } from './quality.mjs';
import { resourceConfig } from './resources.mjs';
import { detectProject } from './detect.mjs';
import { verificationConfig } from './verification.mjs';

import { WorkspaceError } from './workspace.mjs';
import { skillsConfig } from './skills.mjs';

export const STANDARD_CONTEXT_FILES = ['AGENTS.md', '.autodev/product.md', '.autodev/rules.md', '.autodev/architecture.md', '.autodev/decisions.md', '.autodev/roadmap.md', '.autodev/regressions.md', '.autodev/lessons.md'];
export const MANAGED_DEFAULTS = {
  version: 1,
  contextFiles: STANDARD_CONTEXT_FILES,
  setup: [],
  checks: { task: [], final: [] },
  limits: { maxTasks: 5, maxAttemptsPerTask: 2, maxAgentCalls: 15, maxMinutes: 45, maxReportedTokens: 300000, commandTimeoutSeconds: 300 },
  adaptation: { enabled: true },
  protectedPaths: ['.autodev', 'AGENTS.md', '.gitmodules', '.github/workflows', 'tools/agent-orchestrator', 'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', '.env', '.env.production']
};
export const DEFAULT_CONFIG = {...MANAGED_DEFAULTS,codex:{command:['codex'],models:{}}};
export const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
export async function atomicJson(path, data, compact=false) {
  const tmp = path + '.' + randomUUID() + '.tmp';
  const body=JSON.stringify(data,null,compact?0:2)+'\n';
  await writeFile(tmp, body, { mode: 0o600 });
  await rename(tmp, path);
  return Buffer.byteLength(body);
}
export function validateConfig(c) {
  if (!c || c.version !== 1) throw new Error('Unsupported or missing config version');
  if(c.adaptation!==undefined&&(!c.adaptation||typeof c.adaptation!=='object'||Array.isArray(c.adaptation)||Object.keys(c.adaptation).some(k=>k!=='enabled')||typeof c.adaptation.enabled!=='boolean'))
    throw new Error('Invalid adaptation setting; use {"enabled":true|false}.');
  const limits = c.limits;
  for (const key of Object.keys(DEFAULT_CONFIG.limits)) {
    if (!Number.isSafeInteger(limits?.[key]) || limits[key] < 1) throw new Error('Invalid limit: ' + key);
  }
  const argv = a => Array.isArray(a) && a.length > 0 && a.every(x => typeof x === 'string' && x.length > 0 && !x.includes('\0'));
  if (c.provider?.kind!=='json-cli'&&!argv(c.codex?.command)) throw new Error('Invalid codex.command');
  const validCommands = a => Array.isArray(a) && a.every(argv);
  if (!validCommands(c.setup) || !validCommands(c.checks?.task) || !validCommands(c.checks?.final) || !c.checks.final.length) throw new Error('Configure setup/checks and at least one final check before running');
  const models=providerModels(c);
  if (typeof models!=='object'||Array.isArray(models)||Object.values(models).some(x => typeof x !== 'string' || !x.trim())) throw new Error('Invalid provider models');
  const paths = a => Array.isArray(a) && a.every(p => typeof p === 'string' && p.length && !isAbsolute(p) && !p.split(/[\\/]/).includes('..'));
  if (!paths(c.contextFiles) || !paths(c.protectedPaths)) throw new Error('Paths must be relative to repository root');
  validateQuality(c.quality, argv, paths);
  verificationConfig(c.verification);
  validateQA(c.qa, argv);
  const runtimeGates = c.quality?.gates?.filter(g=>g.runtime) || [];
  if (runtimeGates.length && !c.qa) throw new Error('Runtime gates require qa configuration');
  if (c.qa?.baseline && !runtimeGates.length) throw new Error('QA baseline requires runtime gates');
  supervisionConfig(c.supervision);
  validateParallel(c.parallel);
  if(c.parallel&&!adapterCapabilities(c).parallel) throw Error('Provider must declare parallel capability');
  validateProvider(c.provider,argv);
  resourceConfig(c.resources);
  tokenBudgetConfig(c.tokenBudget);
  skillsConfig(c.skills);
  return c;
}
export async function projectRoot(path) {
  try {
    return await realpath(await git(resolve(path), 'rev-parse', '--show-toplevel'));
  } catch (error) {
    throw new WorkspaceError('Cannot resolve project root', 'Open a readable Git checkout or specify --project DIR.', error);
  }
}

export async function openProject(path) {
  const root = await projectRoot(path);
  const common = await realpath(await git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
  const dir = join(common, 'autodev');
  try {
    for (const target of [dir,join(dir,'runs')]) {
      try { await mkdir(target,{mode:0o700}); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      const metadata = await lstat(target);
      if (!metadata.isDirectory()) throw new Error('Redirected run metadata');
      if (process.platform !== 'win32' && target === dir && (metadata.mode & 0o077)) {
        throw new WorkspaceError('Run storage is not private', 'Restrict the Git autodev directory to its owner.');
      }
    }
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    throw new WorkspaceError('Cannot open private run storage', 'Inspect Git metadata access and any symlink at autodev or runs.',error);
  }
  return { root, dir };
}
export async function initProject(path, preset) {
  const root = await projectRoot(path), dir = join(root, '.autodev');
  await mkdir(dir, { recursive: true });
  const detected = preset === 'generic' ? { setup: [], checks: { task: [], final: [] } } : await detectProject(root);
  const config = { ...DEFAULT_CONFIG, ...(detected.quality ? { quality: detected.quality } : {}), ...(detected.qa ? { qa: detected.qa } : {}), verification: { mode: 'adaptive' }, setup: detected.setup, checks: detected.checks };
  const files = {
    'config.json': JSON.stringify(config, null, 2) + '\n',
    'product.md': '# Product specification\n\nDocument user-visible behavior, constraints, non-goals and decisions here. Existing AGENTS.md remains authoritative.\n',
    'rules.md': '# Project-specific engineering rules\n\nExtend the built-in quality policy with stack-specific conventions, naming, architecture, approved dependencies and test strategy.\n',
    'architecture.md': '# Architecture\n\nDescribe boundaries, modules, dependencies, state ownership and integration points.\n',
    'decisions.md': '# Decision log\n\nRecord important decisions, alternatives, rationale and date.\n',
    'roadmap.md': '# Roadmap\n\nDescribe milestones and intended outcomes. Approved executable goals belong in backlog.json.\n',
    'lessons.md': '# Lessons learned\n\nRecord confirmed recurring failure patterns and prevention strategies. Review run reports before adding new lessons.\n',
    'regressions.md': '# Regression registry\n\nList invariants and reproducible scenarios that must remain working. Link each scenario to a test where possible.\n',
    'backlog.json': JSON.stringify({ version: 1, goals: [] }, null, 2) + '\n'
  };
  const created = [];
  for (const [file, contents] of Object.entries(files)) {
    try { await writeFile(join(dir, file), contents, { flag: 'wx' }); created.push('.autodev/' + file); }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  return created;
}
export async function acquireLock(project) {
  const file = join(project.dir, 'run.lock');
  let handle;
  try { handle = await open(file, 'wx', 0o600); }
  catch (e) { if (e.code === 'EEXIST') throw new Error('Another run holds the project lock. If its process is definitely stopped, use unlock.'); throw e; }
  try {
    const owned = await handle.stat();
    const contents = JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString(), nonce: randomUUID() });
    await handle.writeFile(contents);
    return async () => {
      const current = await lstat(file);
      if (current.dev !== owned.dev || current.ino !== owned.ino || await readFile(file,'utf8') !== contents) {
        throw new WorkspaceError('Run lock replaced', 'Inspect the current lock owner before continuing.');
      }
      await unlink(file);
    };
  } finally { await handle.close(); }
}
export async function unlock(project) {
  const file = join(project.dir, 'run.lock'), lock = await readJson(file);
  if (!Number.isInteger(lock.pid) || lock.pid < 1) throw new Error('Invalid lock; inspect manually');
  try { process.kill(lock.pid, 0); throw new Error('Lock owner process is still alive'); }
  catch (e) { if (e.code !== 'ESRCH') throw e; }
  await unlink(file);
}
export async function listRuns(project) {
  const out = [];
  for (const id of await readdir(join(project.dir, 'runs'))) {
    const file = join(project.dir, 'runs', id, 'state.json');
    if (existsSync(file)) out.push(await readJson(file));
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export function runDir(project, id) {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) throw new Error('Invalid run ID');
  return join(project.dir, 'runs', id);
}
export async function getContext(root, files, { compact = false } = {}) {
  let context = '';
  const seen = new Set();
  for (const name of [...new Set([...STANDARD_CONTEXT_FILES, ...files])]) {
    if (compact && ['.autodev/roadmap.md', '.autodev/lessons.md'].includes(name)) continue;
    const path = resolve(root, name);
    if (!existsSync(path)) continue;
    const resolved = await realpath(path);
    if (relative(root, resolved).startsWith('..')) throw new Error('Context file escapes repository: ' + name);
    const content = await readFile(resolved, 'utf8');
    if (content.length > 100_000) throw new Error('Context file too large: ' + name);
    if (seen.has(content)) continue;
    seen.add(content);
    context += '\n--- ' + name + ' ---\n' + content + '\n';
    if (context.length > 200_000) throw new Error('Combined context exceeds 200,000 characters; condense project memory.');
  }
  return context;
}
export async function selectGoal(project, explicit) {
  if (typeof explicit === 'string' && explicit.trim()) return { id: null, title: explicit.trim(), acceptance: [] };
  if (explicit && typeof explicit === 'object') {
    if (typeof explicit.title !== 'string' || !explicit.title.trim() || !Array.isArray(explicit.acceptance) || !explicit.acceptance.every(x=>typeof x==='string' && x.trim())) throw new Error('Invalid interactive goal');
    if (explicit.id != null) {
      const current = await selectGoal(project);
      if (current.id !== explicit.id || current.title !== explicit.title || JSON.stringify(current.acceptance)!==JSON.stringify(explicit.acceptance)) throw new Error('Backlog changed after confirmation; run chat again.');
      return current;
    }
    return { id:null, title:explicit.title.trim(), acceptance:explicit.acceptance };
  }
  const rows = await backlogQueue(project);
  const goal = rows.find(g=>g.status === 'eligible');
  if (!goal) throw new Error('No new approved backlog goal; use --goal or resume an existing run. Inspect queue for dependency blockers.');
  return {id:goal.id,title:goal.title,acceptance:goal.acceptance};
}
export async function backlogQueue(project) {
  const backlog = await readJson(join(project.root, '.autodev', 'backlog.json'));
  if (backlog.version !== 1 || !Array.isArray(backlog.goals)) throw new Error('Invalid backlog');
  const ids = new Map();
  for (const goal of backlog.goals) {
    if (typeof goal.id !== 'string' || !goal.id || ids.has(goal.id) || typeof goal.title !== 'string' || !goal.title || typeof goal.approved !== 'boolean' || !Number.isFinite(goal.priority) || !Array.isArray(goal.acceptance) || !goal.acceptance.every(x => typeof x === 'string' && x.trim()) || (goal.dependsOn !== undefined && (!Array.isArray(goal.dependsOn) || goal.dependsOn.some(x=>typeof x !== 'string' || !x) || new Set(goal.dependsOn).size !== goal.dependsOn.length))) throw new Error('Invalid/duplicate backlog goal');
    ids.set(goal.id,goal);
  }
  const visiting = new Set(), visited = new Set();
  function visit(id) {
    if (visiting.has(id)) throw new Error('Cyclic backlog dependency: '+id);
    if (visited.has(id)) return;
    if (!ids.has(id)) throw new Error('Unknown backlog dependency: '+id);
    visiting.add(id);
    for (const dependency of ids.get(id).dependsOn || []) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of ids.keys()) visit(id);
  const runs = await listRuns(project);
  const processed = new Set(runs.filter(r => r.goal.id !== null).map(r => r.goal.id));
  const dependencies = new Set(backlog.goals.flatMap(g=>g.dependsOn || []));
  const integrated = new Set();
  // A ready candidate is not an integrated dependency. Require its exact commit
  // to be present in the current target branch (no automatic merge/cherry-pick).
  for (const r of runs) {
    const g=ids.get(r.goal.id);
    if (!g || !dependencies.has(g.id) || integrated.has(g.id) || r.status !== 'ready' || r.goal.title !== g.title || JSON.stringify(r.goal.acceptance)!==JSON.stringify(g.acceptance) || !/^[0-9a-f]{40,64}$/.test(r.expectedHead)) continue;
    const result = await execute(['git','merge-base','--is-ancestor',r.expectedHead,'HEAD'],{cwd:project.root});
    if (passed(result)) integrated.add(g.id);
    else if (result.code !== 1 || result.timedOut || result.interrupted || result.overflow) throw new Error('Cannot verify backlog dependency commit: '+g.id);
  }
  return backlog.goals.map(g=>{
    const blockers = (g.dependsOn || []).filter(id=>!integrated.has(id));
    const latest = runs.find(r=>r.goal.id===g.id);
    return {...g,blockers,latestRun:latest?{id:latest.id,status:latest.status,branch:latest.branch}:null,status:!g.approved?'unapproved':processed.has(g.id)?'started':blockers.length?'waiting':'eligible'};
  }).sort((a,b)=>b.priority-a.priority || a.id.localeCompare(b.id));
}
