import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, execute, passed } from '../src/process.mjs';
import { initProject, openProject, readJson, validateConfig, DEFAULT_CONFIG, selectGoal, listRuns } from '../src/project.mjs';
import { startRun, resumeRun, protectedChanges } from '../src/engine.mjs';
import { usageFor, validateResponse } from '../src/roles.mjs';

const fixture = fileURLToPath(new URL('./fixtures/fake-codex.mjs', import.meta.url));
const root = await mkdtemp(join(tmpdir(), 'autodev-test-'));
process.env.AUTODEV_WORKTREE_ROOT = join(root, 'worktrees');
const check = [process.execPath, '-e', "if(require('fs').readFileSync('feature.txt','utf8')!=='ok')process.exit(1)"];
async function setup(scenario, mutate = c => c) {
  const p = await mkdtemp(join(root, 'repo-'));
  await git(p, 'init', '-b', 'main');
  await git(p,'config','user.email','test@example.invalid');
  await git(p,'config','user.name','Test');
  await initProject(p);
  const c = mutate({ ...DEFAULT_CONFIG, codex: { command:[process.execPath,fixture], models:{} }, checks:{ task:[check], final:[check] }, limits:{ ...DEFAULT_CONFIG.limits, maxMinutes:2, commandTimeoutSeconds:15 } });
  await writeFile(join(p, '.autodev/config.json'), JSON.stringify(c));
  await writeFile(join(p, 'feature.txt'), 'old');
  await writeFile(join(p,'scenario.json'), JSON.stringify({ scenario }));
  await git(p,'add','-A'); await git(p,'commit','-m','fixture');
  return openProject(p);
}
test.after(async () => { await rm(root,{recursive:true,force:true}); });
test('config rejects no final checks; protected paths include nested env files', () => {
  assert.throws(() => validateConfig(DEFAULT_CONFIG), /final check/);
  assert.deepEqual(protectedChanges(['src/x.js','nested/.env.local','AGENTS.md','.autodev/config.json','packages/server/package.json','services/rust/Cargo.toml'],DEFAULT_CONFIG), ['nested/.env.local','AGENTS.md','.autodev/config.json','packages/server/package.json','services/rust/Cargo.toml']);
});
test('response validation and reported token accounting', () => {
  assert.throws(() => validateResponse('reviewer',{verdict:'pass', findings:['bad'], evidence:[]}));
  assert.deepEqual(usageFor('noise\n{"type":"turn.completed","usage":{"input_tokens":20,"output_tokens":5,"cached_input_tokens":10}}'),{tokens:25,known:true});
});
test('runner enforces timeouts', async () => {
  const r = await execute([process.execPath,'-e','setTimeout(()=>{},5000)'], { timeoutMs:40 });
  assert.equal(r.timedOut,true); assert.equal(passed(r),false);
});
test('complete bounded goal on candidate branch, independent final review, main unchanged', async () => {
  const p = await setup('happy'), base = await git(p.root,'rev-parse','HEAD');
  const s = await startRun(p,'Fix feature');
  assert.equal(s.status,'ready',s.question);
  assert.equal(s.agentCalls,4);
  assert.equal(s.reportedTokens,60);
  assert.equal(s.completed.length,1);
  assert.match(await git(s.worktree,'log','-1','--format=%s'),/^fix:/);
  assert.equal(await git(p.root,'rev-parse','HEAD'),base);
  assert.equal(await readFile(join(p.root,'feature.txt'),'utf8'),'old');
  assert.equal(await readFile(join(s.worktree,'feature.txt'),'utf8'),'ok');
  assert.equal(await git(s.worktree,'status','--porcelain'),'');
  assert.equal((await listRuns(p))[0].status,'ready');
});
test('task check failure repairs automatically before accepting', async () => {
  const p = await setup('repair');
  const s = await startRun(p,'Fix feature');
  assert.equal(s.status,'ready',s.question); assert.equal(s.agentCalls,5);
  assert.equal(s.incidents[0].kind,'task-check');
});
test('final check failure creates bounded repair task', async () => {
  const p = await setup('repair', c => ({ ...c, checks:{task:[],final:[check]} }));
  const s = await startRun(p,'Fix feature');
  assert.equal(s.status,'ready',s.question); assert.equal(s.completed.length,2);
});
test('repeated failure blocks without committing failed task', async () => {
  const p = await setup('always-fail');
  const s = await startRun(p,'Fix feature');
  assert.equal(s.status,'blocked'); assert.match(s.question,/Repair limit/);
  assert.equal(s.completed.length,0); assert.equal(s.expectedHead,s.base);
});
test('protected files block run before review/commit', async () => {
  const p = await setup('protected');
  const s = await startRun(p,'Fix feature');
  assert.equal(s.status,'blocked'); assert.match(s.question,/Protected/); assert.equal(s.completed.length,0);
});
test('review rejection is not accepted merely because checks pass', async () => {
  const p = await setup('review-reject');
  const s = await startRun(p,'Fix feature');
  assert.equal(s.status,'blocked'); assert.equal(s.completed.length,0);
});
test('budget caps stop further agent calls', async () => {
  const p = await setup('happy', c => ({...c, limits:{...c.limits,maxAgentCalls:1}}));
  const s = await startRun(p,'Fix feature');
  assert.equal(s.status,'blocked'); assert.equal(s.agentCalls,1);
});
test('missing usage blocks before continuing', async () => {
  const p = await setup('no-usage'); const s = await startRun(p,'Fix feature');
  assert.equal(s.status,'blocked'); assert.equal(s.unknownUsageCalls,1);
});
test('decision pauses and owner guidance resumes same branch', async () => {
  const p = await setup('decision'); const s = await startRun(p,'Fix feature');
  assert.equal(s.status,'blocked'); assert.match(s.question,/Need detail/);
  const resumed = await resumeRun(p,s.id,'approved detail');
  assert.equal(resumed.status,'ready',resumed.question); assert.equal(resumed.id,s.id);
});
test('backlog selects highest-priority approved goal, not unapproved goals', async () => {
  const p = await setup('happy');
  await writeFile(join(p.root,'.autodev/backlog.json'), JSON.stringify({version:1,goals:[
    {id:'a',title:'Unapproved',priority:100,approved:false,acceptance:[]},
    {id:'b',title:'Low',priority:1,approved:true,acceptance:[]},
    {id:'c',title:'High',priority:3,approved:true,acceptance:['feature equals ok']}
  ]}));
  assert.equal((await selectGoal(p)).id,'c');
  await git(p.root,'add','-A'); await git(p.root,'commit','-m','backlog');
  const s = await startRun(p);
  assert.equal(s.status,'ready',s.question); assert.equal(s.goal.id,'c');
  assert.equal((await selectGoal(p)).id,'b');
});
test('init is non-destructive and refuses to run on dirty target', async () => {
  const p = await setup('happy');
  const before = await readJson(join(p.root,'.autodev/config.json'));
  assert.deepEqual(await initProject(p.root,'generic'),[]);
  assert.deepEqual(await readJson(join(p.root,'.autodev/config.json')),before);
  await writeFile(join(p.root,'feature.txt'),'owner work');
  await assert.rejects(startRun(p,'Fix feature'),/clean committed/);
  assert.equal(await readFile(join(p.root,'feature.txt'),'utf8'),'owner work');
});
