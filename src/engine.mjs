import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execute, git, passed } from './process.mjs';
import { atomicJson, readJson, validateConfig, getContext, selectGoal, runDir, acquireLock } from './project.mjs';
import { callCodex, rolePrompt, COMMIT_KINDS } from './roles.mjs';
import { applyPreferences } from './preferences.mjs';

class Blocked extends Error {}
const assert = (condition, message) => { if (!condition) throw new Blocked(message); };
const now = () => new Date().toISOString();
const clean = async cwd => (await git(cwd, 'status', '--porcelain', '--untracked-files=normal')).length === 0;
const zeroPaths = data => data.split('\0').filter(Boolean);

export async function changedPaths(cwd, base = 'HEAD') {
  return [...new Set([...zeroPaths(await git(cwd, 'diff', '--name-only', '--no-renames', '-z', base, '--')), ...zeroPaths(await git(cwd, 'ls-files', '--others', '--exclude-standard', '-z'))])];
}
export function protectedChanges(paths, config) {
  const builtIn = ['.autodev', '.gitmodules', 'AGENTS.md', 'tools/agent-orchestrator'];
  const manifests = new Set(['package.json','package-lock.json','npm-shrinkwrap.json','pnpm-lock.yaml','yarn.lock','bun.lock','bun.lockb','Cargo.toml','Cargo.lock','go.mod','go.sum','pyproject.toml','poetry.lock','uv.lock','Pipfile','Pipfile.lock','Gemfile','Gemfile.lock']);
  return paths.filter(path => [...builtIn, ...config.protectedPaths].some(p => path === p || path.startsWith(p + '/')) || path.split('/').some(s => s === 'AGENTS.md' || s === '.git' || s.startsWith('.env') || manifests.has(s) || /^requirements.*\.txt$/.test(s)));
}
async function assertBranch(state) {
  assert(await git(state.worktree, 'rev-parse', 'HEAD') === state.expectedHead, 'Worktree HEAD changed outside orchestrator; inspect before proceeding.');
  assert(await git(state.worktree, 'branch', '--show-current') === state.branch, 'Worktree branch changed outside orchestrator.');
}
async function assertAllowed(state) {
  await assertBranch(state);
  const violations = protectedChanges(await changedPaths(state.worktree), state.config);
  assert(!violations.length, 'Protected changes require owner intervention: ' + violations.join(', '));
}
async function assertSnapshot(state, tree) {
  await assertAllowed(state);
  const unstaged = await git(state.worktree, 'diff', '--name-only', '-z');
  const untracked = await git(state.worktree, 'ls-files', '--others', '--exclude-standard', '-z');
  assert(!unstaged && !untracked && await git(state.worktree, 'write-tree') === tree, 'Worktree changed during checks or review; refusing to accept stale evidence.');
}

function session(project, state) {
  const directory = runDir(project, state.id), save = () => atomicJson(join(directory, 'state.json'), state);
  const remaining = () => new Date(state.deadlineAt).getTime() - Date.now();
  function budget() {
    assert(remaining() > 0, 'Run time budget exhausted.');
    assert(state.reportedTokens < state.config.limits.maxReportedTokens, 'Reported token budget reached.');
  }
  async function agent(role, params) {
    budget();
    assert(state.agentCalls < state.config.limits.maxAgentCalls, 'Agent call limit reached.');
    const n = ++state.agentCalls;
    state.inFlight = role;
    await save();
    const res = await callCodex({
      role, config: state.config, cwd: state.worktree,
      directory: join(directory, 'logs', String(n).padStart(3, '0') + '-' + role),
      prompt: rolePrompt(role, params), timeoutMs: Math.min(remaining(), state.config.limits.commandTimeoutSeconds * 1000)
    });
    state.inFlight = null;
    state.reportedTokens += res.usage.tokens;
    if (!res.usage.known) state.unknownUsageCalls++;
    await save();
    assert(!res.error, res.error);
    assert(res.usage.known, 'Agent usage was missing; stopped to avoid unmetered continuation.');
    budget();
    return res.value;
  }
  async function commands(kind, list) {
    const results = [];
    for (const argv of list) {
      budget();
      const seq = ++state.commandCount;
      state.inFlight = kind;
      await save();
      const result = await execute(argv, {
        cwd: state.worktree, timeoutMs: Math.min(remaining(), state.config.limits.commandTimeoutSeconds * 1000),
        log: join(directory, 'logs', String(seq).padStart(3,'0') + '-check-' + kind + '.json')
      });
      state.inFlight = null;
      await save();
      results.push({ argv, passed: passed(result), code: result.code, timedOut: result.timedOut, output: (result.stdout + '\n' + result.stderr).slice(-6000) });
      if (!passed(result)) break;
    }
    return results;
  }
  function incident(kind,message) {
    (state.incidents ||= []).push({kind,message:String(message).slice(0,2000),at:now()});
  }
  const failEvidence = results => results.filter(r => !r.passed).map(r => JSON.stringify(r)).join('\n');
  async function processTasks() {
    while (state.taskIndex < state.tasks.length) {
      const current = state.tasks[state.taskIndex];
      state.phase = 'task:' + current.title;
      await save();
      console.log('Task:', current.title);
      while (true) {
        assert(state.attempt < state.config.limits.maxAttemptsPerTask, 'Repair limit reached for task: ' + current.title);
        await assertAllowed(state);
        state.attempt++;
        await save();
        const implementation = await agent('developer', { goal: state.goal, context: state.context, task: current, feedback: state.feedback });
        await assertAllowed(state);
        if (implementation.status === 'blocked') throw new Blocked(implementation.question);
        const paths = await changedPaths(state.worktree);
        // No-op tasks can be legitimate, but still must pass gates and an independent reviewer.
        await git(state.worktree, 'add', '-A');
        const tree = await git(state.worktree, 'write-tree');
        const checks = await commands('task', state.config.checks.task);
        await assertSnapshot(state, tree);
        if (checks.some(r => !r.passed)) {
          state.feedback = 'Required check failed. Fix root cause without weakening tests. ' + failEvidence(checks);
          incident('task-check',state.feedback);
          await save();
          continue;
        }
        const review = await agent('reviewer', { goal: state.goal, context: state.context, task: current, checks });
        await assertSnapshot(state, tree);
        if (review.verdict === 'blocked') throw new Blocked(review.findings.join('\n'));
        if (review.verdict === 'fail') {
          state.feedback = 'Independent review rejected the change: ' + review.findings.join('\n');
          incident('task-review',state.feedback);
          await save();
          continue;
        }
        if (paths.length) {
          state.inFlight = 'commit';
          await save();
          await git(state.worktree, 'commit', '-m', (COMMIT_KINDS.includes(current.kind) ? current.kind : 'chore') + ': ' + current.title.replace(/[\r\n]/g, ' ').slice(0, 100));
          state.expectedHead = await git(state.worktree, 'rev-parse', 'HEAD');
          assert(await clean(state.worktree), 'Commit hook changed the worktree; inspect manually.');
          state.inFlight = null;
        }
        state.completed.push({ title: current.title, commit: state.expectedHead, evidence: review.evidence, noChanges: !paths.length });
        state.taskIndex++;
        state.attempt = 0;
        state.feedback = '';
        await save();
        break;
      }
    }
  }
  async function finalGate() {
    state.phase = 'final';
    await save();
    await assertBranch(state);
    assert(await clean(state.worktree), 'Final gate requires a clean candidate.');
    const baseDiff = await changedPaths(state.worktree, state.base);
    assert(!protectedChanges(baseDiff, state.config).length, 'Final branch contains protected changes.');
    const tree = await git(state.worktree, 'write-tree');
    const checks = await commands('final', state.config.checks.final);
    await assertSnapshot(state, tree);
    if (checks.some(r => !r.passed)) { const message='Final check failed: ' + failEvidence(checks); incident('final-check',message); return message; }
    const review = await agent('reviewer', {
      goal: state.goal, context: state.context, final: true,
      task: { baseCommit: state.base, candidateCommit: state.expectedHead, plannedTasks: state.tasks, completed: state.completed }, checks
    });
    await assertSnapshot(state, tree);
    if (review.verdict === 'blocked') throw new Blocked(review.findings.join('\n'));
    if (review.verdict === 'fail') { const message='Final independent review failed: ' + review.findings.join('\n'); incident('final-review',message); return message; }
    state.finalEvidence = review.evidence;
    return null;
  }
  async function run() {
    try {
      state.status = 'running';
      state.question = null;
      await save();
      await assertBranch(state);
      if (!state.setupDone) {
        state.phase = 'setup';
        await save();
        const results = await commands('setup', state.config.setup);
        assert(results.every(p => p.passed), 'Setup failed: ' + failEvidence(results));
        assert(await clean(state.worktree), 'Setup changed tracked or untracked project files.');
        state.setupDone = true;
        await save();
      }
      if (!state.tasks.length) {
        state.phase = 'planning';
        await save();
        const plan = await agent('planner', { goal: state.goal, context: state.context, maxTasks: state.config.limits.maxTasks, feedback: state.feedback });
        await assertBranch(state);
        assert(await clean(state.worktree), 'Read-only planner changed the worktree.');
        if (plan.status === 'blocked') throw new Blocked(plan.question);
        assert(plan.tasks.length <= state.config.limits.maxTasks, 'Plan exceeds configured task cap; narrow the goal.');
        state.tasks = plan.tasks;
        state.feedback = '';
        await save();
      }
      while (true) {
        await processTasks();
        const failure = await finalGate();
        if (!failure) break;
        assert(state.tasks.length < state.config.limits.maxTasks, failure + '\nTask budget exhausted.');
        state.tasks.push({ title: 'Repair final acceptance failure ' + (state.tasks.length + 1), description: failure, kind: 'fix', acceptance: ['Resolve the reported failure without weakening checks or changing unrelated behavior.'] });
        state.feedback = failure;
        await save();
      }
      state.status = 'ready';
      state.phase = 'complete';
      state.completedAt = now();
      await save();
    } catch (error) {
      state.status = 'blocked';
      state.question = error instanceof Error ? error.message : String(error);
      await save();
    }
    return state;
  }
  return { run, save };
}

export async function startRun(project, explicitGoal, preferences = {}) {
  const release = await acquireLock(project);
  try {
    assert(await clean(project.root), 'Project must have a clean committed working tree. Commit config and changes first.');
    const config = applyPreferences(validateConfig(await readJson(join(project.root, '.autodev', 'config.json'))), preferences);
    const goal = await selectGoal(project, explicitGoal);
    const context = await getContext(project.root, config.contextFiles);
    const base = await git(project.root, 'rev-parse', 'HEAD');
    const id = new Date().toISOString().replace(/[^0-9]/g, '').slice(0,14) + '-' + randomUUID().slice(0,8);
    const directory = runDir(project, id);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const worktreeRoot = resolve(process.env.AUTODEV_WORKTREE_ROOT || join(homedir(), '.agent-orchestrator', 'worktrees'));
    await mkdir(worktreeRoot, { recursive: true, mode: 0o700 });
    const worktree = join(worktreeRoot, id);
    const branch = 'autodev/' + id;
    await git(project.root, 'worktree', 'add', '-b', branch, worktree, base);
    const state = {
      version: 1, id, goal, config, context, base, expectedHead: base, worktree, branch,
      createdAt: now(), deadlineAt: new Date(Date.now() + config.limits.maxMinutes * 60_000).toISOString(),
      status: 'running', phase: 'setup', setupDone: false, tasks: [], completed: [], taskIndex: 0, attempt: 0, agentCalls: 0, reportedTokens: 0, unknownUsageCalls: 0, commandCount: 0, inFlight: null, feedback: '', question: null, incidents: []
    };
    const s = session(project, state);
    await s.save();
    return await s.run();
  } finally { await release(); }
}
export async function resumeRun(project, id, answer) {
  const release = await acquireLock(project);
  try {
    const state = await readJson(join(runDir(project, id), 'state.json'));
    assert(state.status !== 'ready', 'Run already accepted.');
    assert(!state.inFlight, 'Previous command outcome is uncertain; inspect worktree and logs. Start a new run from a validated commit if needed.');
    assert(typeof answer === 'string' && answer.trim(), 'Resume requires explicit owner guidance using --answer.');
    const s = session(project, state);
    state.feedback = [state.feedback, state.question, 'Owner guidance: ' + answer].filter(Boolean).join('\n');
    // Never reset cumulative call/token/time/attempt limits silently.
    await s.save();
    return await s.run();
  } finally { await release(); }
}
