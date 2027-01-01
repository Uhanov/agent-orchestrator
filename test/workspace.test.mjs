import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { git } from '../src/process.mjs';
import { acquireLock, DEFAULT_CONFIG, initProject, listRuns, openProject, readJson, runDir } from '../src/project.mjs';
import { startRun, resumeRun } from '../src/engine.mjs';
import { diagnoseProject } from '../src/doctor.mjs';
import { addCandidate, checkRoleAccess, inspectWorkspace } from '../src/workspace.mjs';

const root = await realpath(await mkdtemp(join(tmpdir(),'autodev workspace-')));
const fixture = fileURLToPath(new URL('./fixtures/fake-codex.mjs',import.meta.url));
delete process.env.AUTODEV_WORKTREE_ROOT;
test.after(() => rm(root,{recursive:true,force:true}));

async function project(scenario = 'workspace-access', command = [process.execPath,fixture]) {
  const repo = await mkdtemp(join(root,'project '));
  await git(repo,'init','-b','main');
  await git(repo,'config','user.name','Test');
  await git(repo,'config','user.email','test@example.invalid');
  await initProject(repo,'generic');
  const config = {...DEFAULT_CONFIG,codex:{command,models:{}},checks:{task:[],final:[[process.execPath,'-e',
    "if(require('fs').readFileSync('feature.txt','utf8')!=='ok')process.exit(1)"]]}};
  await writeFile(join(repo,'.autodev/config.json'), JSON.stringify(config));
  await writeFile(join(repo,'scenario.json'),JSON.stringify({scenario}));
  await writeFile(join(repo,'feature.txt'),'old');
  await git(repo,'add','-A');
  await git(repo,'commit','-m','fixture');
  await mkdir(join(repo,'nested'));
  return openProject(join(repo,'nested'));
}

test('nested launch picks a clean project-local candidate and passes canonical cwd to all roles',async()=>{
  const p = await project();
  const state = await startRun(p,'Fix feature');
  assert.equal(state.status,'ready',state.question);
  assert.ok(!relative(p.root,state.worktree).startsWith('..'));
  assert.equal(await git(p.root,'status','--porcelain'),'');
  assert.equal(await readFile(join(p.root,'feature.txt'),'utf8'),'old');
  assert.equal(await readFile(join(state.worktree,'feature.txt'),'utf8'),'ok');
  for (const {n,role} of state.agentUsage) {
    const invocation = await readJson(join(runDir(p,state.id),'logs',String(n).padStart(3,'0')+'-'+role,'invocation.json'));
    assert.equal(invocation.cwd,state.worktree);
    assert.equal(invocation.sandbox,role==='developer'?'workspace-write':'read-only');
  }
  const diagnosis = await diagnoseProject(p.root);
  assert.equal(diagnosis.exitCode,0);
  assert.equal(diagnosis.execution.previousRun,state.id);
  assert.equal(diagnosis.execution.status,'unverified');
  await writeFile(join(state.worktree,'owner.txt'),'user edit');
  assert.equal((await diagnoseProject(p.root)).execution.previousRun,null);
});

test('dirty project and redirected worktree overrides fail before dispatch',async()=>{
  const p = await project();
  const link = join(root,'redirect');
  await symlink(root,link);
  const diagnosis = await diagnoseProject(p.root,{env:{...process.env,AUTODEV_WORKTREE_ROOT:link}});
  assert.equal(diagnosis.exitCode,1);
  assert.equal(diagnosis.validation.passed,true);
  assert.match(diagnosis.workspace.reason,/symlink/);
  await assert.rejects(inspectWorkspace(p.root,{AUTODEV_WORKTREE_ROOT:join(p.root,'.git','test')}),/overlaps/);
  await writeFile(join(p.root,'feature.txt'),'mine');
  assert.equal((await diagnoseProject(p.root)).workspace.status,'blocked');
  await assert.rejects(startRun(p,'Fix feature'),/clean committed/);
  assert.deepEqual(await listRuns(p),[]);
});

test('read-only roles need no write probe, Developer requires a writable scope and leaves no probe',async()=>{
  const p = await project();
  const scope = join(p.root,'scope');
  await mkdir(scope);
  await writeFile(join(scope,'.autodev-probe-owner'),'mine');
  await checkRoleAccess(p.root,'developer',['scope/new.txt']);
  assert.deepEqual(await readdir(scope),['.autodev-probe-owner']);
  await symlink(root,join(scope,'outside'));
  await assert.rejects(checkRoleAccess(p.root,'developer',['scope/outside/edit']),/read\/write/);
  await chmod(scope,0o555);
  try {
    await checkRoleAccess(p.root,'planner',['scope']);
    await checkRoleAccess(p.root,'reviewer',['scope']);
    if (process.getuid?.() !== 0) await assert.rejects(checkRoleAccess(p.root,'developer',['scope']),/read\/write/);
  } finally { await chmod(scope,0o755); }
});

test('missing provider in checkout blocks with zero calls and a recoverable diagnostic',async()=>{
  const p = await project('happy',['./missing-provider']);
  const state = await startRun(p,'Fix feature');
  assert.equal(state.status,'blocked');
  assert.equal(state.agentCalls,0);
  assert.equal(state.inFlight,null);
  assert.match(state.workspaceIssue,/executable unavailable.*PATH/);
});

test('existing candidate path and interrupted run edits are preserved',async()=>{
  const p = await project('decision');
  const state = await startRun(p,'Plan first. Fix feature');
  assert.equal(state.status,'blocked');
  const path = join(state.worktree,'local.txt');
  await writeFile(path,'owner');
  await assert.rejects(addCandidate(p.root,state),/Cannot create/);
  await assert.rejects(resumeRun(p,state.id,'approved detail'),/Unverified candidate edits/);
  assert.equal(await readFile(path,'utf8'),'owner');
  assert.equal((await listRuns(p))[0].agentCalls,1);
  assert.ok(!(await readdir(dirname(state.worktree))).some(name=>name.startsWith('.autodev-probe-')));
});

test('interrupted Git operation and missing candidate stop dispatch without recreation', async () => {
  const p = await project('decision');
  const state = await startRun(p,'Plan first. Fix feature');
  const lock = join(p.root,'.git','index.lock');
  await writeFile(lock,'owner lock');
  await assert.rejects(startRun(p,'Fix feature'),/index.lock/);
  assert.equal(await readFile(lock,'utf8'),'owner lock');
  await git(p.root,'worktree','move',state.worktree,join(root,'moved candidate'));
  await assert.rejects(resumeRun(p,state.id,'approved detail'),/Candidate missing/);
  assert.equal((await listRuns(p))[0].agentCalls,1);
  assert.equal(await readFile(join(root,'moved candidate','feature.txt'),'utf8'),'old');
});

test('read-only worktree parent cannot consume a planner call', {skip: process.getuid?.() === 0 || process.platform === 'win32'}, async () => {
  const p = await project();
  const blocked = await mkdtemp(join(root,'denied-'));
  await chmod(blocked,0o555);
  try {
    process.env.AUTODEV_WORKTREE_ROOT = blocked;
    await assert.rejects(startRun(p,'Fix feature'),/parent is not writable/);
    assert.deepEqual(await listRuns(p),[]);
    assert.deepEqual(await readdir(blocked),[]);
  } finally {
    delete process.env.AUTODEV_WORKTREE_ROOT;
    await chmod(blocked,0o755);
  }
});

test('setup leaving an inaccessible candidate cannot reach Planner', {skip:process.getuid?.() === 0 || process.platform === 'win32'}, async () => {
  const p = await project();
  const configPath = join(p.root,'.autodev','config.json');
  const config = await readJson(configPath);
  config.setup = [[process.execPath,'-e',"require('fs').chmodSync('.',0o555)"]];
  await writeFile(configPath,JSON.stringify(config));
  await git(p.root,'commit','-am','simulate inaccessible candidate');
  const state = await startRun(p,'Fix feature');
  try {
    assert.equal(state.status,'blocked');
    assert.equal(state.agentCalls,0);
    assert.match(state.question,/developer candidate read\/write/);
  } finally { await chmod(state.worktree,0o755); }
});

test('cleanup preserves a replaced project lock', async () => {
  const p = await project();
  const release = await acquireLock(p);
  const lock = join(p.dir,'run.lock');
  await writeFile(lock,'replacement');
  await assert.rejects(release(),/Run lock replaced/);
  assert.equal(await readFile(lock,'utf8'),'replacement');
  assert.match((await diagnoseProject(p.root)).workspace.reason,/lock exists/);
});
