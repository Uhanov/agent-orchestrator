import test from 'node:test';
import { appendFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { cp, mkdtemp, writeFile, readFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, execute, passed } from '../src/process.mjs';
import { runDir, initProject, openProject, readJson, validateConfig, DEFAULT_CONFIG, selectGoal, listRuns } from '../src/project.mjs';
import { startRun, resumeRun, protectedChanges } from '../src/engine.mjs';
import { usageFor, validateResponse } from '../src/roles.mjs';
import { renderReport } from '../src/report.mjs';

const fixture = fileURLToPath(new URL('./fixtures/fake-codex.mjs', import.meta.url));
const root = await mkdtemp(join(tmpdir(), 'autodev-test-'));
// Isolate fixture repositories from signing, hooks and user-level Git defaults.
process.env.GIT_CONFIG_GLOBAL=process.platform==='win32'?'NUL':'/dev/null';
process.env.GIT_CONFIG_NOSYSTEM='1';
process.env.AUTODEV_WORKTREE_ROOT = join(root, 'worktrees');
const check = [process.execPath, '-e', "if(require('fs').readFileSync('feature.txt','utf8')!=='ok')process.exit(1)"];
async function setup(scenario, mutate = c => c, prepare) {
  const p = await mkdtemp(join(root, 'repo-'));
  await git(p, 'init', '-b', 'main');
  await git(p,'config','user.email','test@example.invalid');
  await git(p,'config','user.name','Test');
  if (prepare) await prepare(p);
  await initProject(p);
  const detected=await readJson(join(p,'.autodev/config.json'));
  const c = mutate({ ...DEFAULT_CONFIG, codex: { command:[process.execPath,fixture], models:{} }, checks:{ task:[check], final:[check] }, limits:{ ...DEFAULT_CONFIG.limits, maxMinutes:2, commandTimeoutSeconds:15 } },detected);
  await writeFile(join(p, '.autodev/config.json'), JSON.stringify(c));
  await writeFile(join(p, 'feature.txt'), 'old');
  if(scenario.startsWith('parallel-')) await writeFile(join(p,'second.txt'),'old');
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
  assert.equal(usageFor([JSON.stringify({type:'turn.completed',usage:{input_tokens:1,output_tokens:2}}),JSON.stringify({type:'turn.completed'})].join('\n')).known,false);
  assert.deepEqual(usageFor('noise\n{"type":"turn.completed","usage":{"input_tokens":20,"output_tokens":5,"cached_input_tokens":10}}'),{tokens:25,known:true});
});
test('runner enforces timeouts', async () => {
  const r = await execute([process.execPath,'-e','setTimeout(()=>{},5000)'], { timeoutMs:40 });
  assert.equal(r.timedOut,true); assert.equal(passed(r),false);
});
test('complete bounded goal on candidate branch, independent final review, main unchanged', async () => {
  const p = await setup('happy'), base = await git(p.root,'rev-parse','HEAD');
  const s = await startRun(p,'Plan first. Fix feature');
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
  const s = await startRun(p,'Plan first. Fix feature');
  assert.equal(s.status,'ready',s.question); assert.equal(s.agentCalls,5);
  assert.equal(s.incidents[0].kind,'task-check');
  assert.equal(s.incidents[0].resolvedBy,s.expectedHead);
  assert.match(s.incidents[0].learning,/regression assertion/);
});
test('final check failure creates bounded repair task', async () => {
  const p = await setup('repair', c => ({ ...c, checks:{task:[],final:[check]} }));
  const s = await startRun(p,'Fix feature');
  assert.equal(s.status,'ready',s.question); assert.equal(s.completed.length,2);
});
test('full-risk goal with a user no-full constraint skips full checks and blocks acceptance', async()=>{
  const marker=join(root,'full-verification-was-run');
  const fullCheck=[process.execPath,'-e',`require('node:fs').writeFileSync(${JSON.stringify(marker)},'ran')`];
  const p=await setup('happy',c=>({...c,verification:{mode:'adaptive'},checks:{task:[check],final:[fullCheck]}}));
  const s=await startRun(p,'Fix authentication permissions without the full regression test suite');
  assert.equal(s.status,'blocked');
  assert.match(s.question,/Required full verification exceeds the user-authorized standard limit/);
  assert.equal(s.verification.decisions.at(-1).requiredProfile,'full');
  assert.equal(s.verification.decisions.at(-1).selectedProfile,'standard');
  const final=s.gateHistory.findLast(h=>h.stage==='final');
  assert.ok(final.skipped.includes('legacy-final-1'));
  assert.ok(final.skippedReasons['legacy-final-1']);
  const report=renderReport(s);
  assert.match(report,/## Verification profile/);
  assert.match(report,/selected standard; required full/);
  assert.match(report,/legacy-final-1/);
  await assert.rejects(readFile(marker),{code:'ENOENT'});
});
test('repeated failure blocks without committing failed task', async () => {
  const p = await setup('always-fail');
  const s = await startRun(p,'Fix feature');
  assert.equal(s.status,'blocked'); assert.match(s.question,/Repeated failure/);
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
  const p = await setup('decision'); const s = await startRun(p,'Plan first. Fix feature');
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
test('typed receipts are required; invented receipt blocks green checks', async () => {
  const quality = {gates:[{id:'unit-feature',argv:check,scope:'unit',stage:'both',paths:['feature.txt'],cache:true}]};
  const p = await setup('typed',c=>({...c,quality}));
  const s = await startRun(p,'Plan first. Fix feature');
  assert.equal(s.status,'ready',s.question);
  assert.deepEqual(s.gateHistory.map(h=>h.checks.map(c=>c.id)),[['legacy-task-1','unit-feature'],['legacy-final-1','unit-feature']]);
  assert.equal(s.gateHistory[1].checks[1].reused,undefined);
  assert.notEqual(s.gateHistory[0].checks[1].seq,s.gateHistory[1].checks[1].seq);
  const bad = await setup('fake-evidence',c=>({...c,quality}));
  const rejected = await startRun(bad,'Plan first. Fix feature');
  assert.equal(rejected.status,'blocked');
  assert.equal(rejected.completed.length,0);
  assert.match(rejected.incidents[0].message,/mismatched gate receipt/);
});
test('same-tree opt-in cache never skips legacy checks', async () => {
  const p = await setup('review-reject',c=>({...c,quality:{gates:[{id:'cache-unit',argv:check,scope:'unit',stage:'both',cache:true}]}}));
  const s = await startRun(p,'Fix feature');
  assert.equal(s.status,'blocked');
  assert.equal(s.gateHistory.length,2);
  assert.equal(s.gateHistory[1].checks[0].reused,undefined);
  assert.equal(s.gateHistory[1].checks[1].reused,true);
});
test('gate modifying the candidate invalidates its evidence before review', async () => {
  const mutate=[process.execPath,'-e',"require('fs').writeFileSync('feature.txt','mutated')"];
  const p=await setup('happy',c=>({...c,quality:{gates:[{id:'mutation',argv:mutate,scope:'unit',stage:'task'}]}}));
  const s=await startRun(p,'Plan first. Fix feature');
  assert.equal(s.status,'blocked');
  assert.match(s.question,/changed during checks/);
  assert.equal(s.agentCalls,2);
  assert.equal(s.completed.length,0);
});
test('domain context is scoped, deduplicated and absent from planning', async () => {
  const p = await setup('scoped-context',c=>({...c,quality:{contextByDomain:{ui:['docs/ui.md','docs/ui-copy.md'],security:['docs/security.md']}}}));
  await mkdir(join(p.root,'docs'));
  await writeFile(join(p.root,'docs/ui.md'),'UI_CONTEXT_MARKER');
  await writeFile(join(p.root,'docs/ui-copy.md'),'UI_CONTEXT_MARKER');
  await writeFile(join(p.root,'docs/security.md'),'SECURITY_CONTEXT_MARKER');
  await git(p.root,'add','-A'); await git(p.root,'commit','-m','context');
  const s=await startRun(p,'Plan first. Fix feature');
  assert.equal(s.status,'ready',s.question);
});
test('plan missing owner criterion coverage blocks before developer call',async()=>{
  const p=await setup('omit-goal');
  const s=await startRun(p,{title:'Plan first. Fix feature',acceptance:['feature equals ok']});
  assert.equal(s.status,'blocked');
  assert.match(s.question,/does not cover/);
  assert.equal(s.agentCalls,1);
});
test('a commit hook cannot replace the reviewed tree and still pass',async()=>{
  const p=await setup('happy');
  await writeFile(join(p.root,'.git/hooks/pre-commit'),'#!/bin/sh\nprintf tampered > feature.txt\ngit add feature.txt\n',{mode:0o700});
  const s=await startRun(p,'Fix feature');
  assert.equal(s.status,'blocked');
  assert.match(s.question,/Commit differs from reviewed snapshot/);
  assert.equal(s.completed.length,0);
  assert.equal(s.inFlight,'commit');
});
test('unavailable required verification scope blocks before reviewer',async()=>{
  const p=await setup('typed');
  const s=await startRun(p,'Plan first. Fix feature');
  assert.equal(s.status,'blocked');
  assert.match(s.question,/Required verification scope unavailable/);
  assert.equal(s.agentCalls,2);
});
test('supervised goal discovers candidates, appends tasks and still runs independent final gate',async()=>{
  const p=await setup('supervised-extend');
  const s=await startRun(p,'Fix feature',{}, {supervise:true});
  assert.equal(s.status,'ready',s.question);
  assert.equal(s.completed.length,2);
  assert.deepEqual(s.supervision.findings.map(f=>f.disposition),['in-scope','out-of-scope']);
  assert.deepEqual(s.supervision.decisions.map(d=>d.action),['extend','finish']);
  assert.equal(s.agentCalls,9);
  assert.deepEqual(s.finalEvidence.map(e=>e.id),['task-1-1','task-2-1']);
  assert.equal(await git(p.root,'rev-parse','HEAD'),s.base);
});
test('discovery rejects fabricated or protected evidence and modifications',async()=>{
  for (const [scenario,regex] of [['discovery-fake',/Unsubstantiated/],['discovery-protected',/protected discovery/],['discovery-write',/discovery changed/]]) {
    const p=await setup(scenario);
    const s=await startRun(p,'Fix feature',{}, {supervise:true});
    assert.equal(s.status,'blocked'); assert.match(s.question,regex);
    assert.equal(s.agentCalls,1); assert.equal(s.completed.length,0);
  }
});
test('supervisor cannot duplicate tasks, exceed cap, or alter candidate',async()=>{
  for (const [scenario,regex] of [['supervisor-duplicate',/duplicate work/],['supervisor-limit',/task budget/],['supervisor-write',/supervisor changed/]]) {
    const p=await setup(scenario,c=>({...c,limits:{...c.limits,maxTasks:scenario==='supervisor-limit'?1:5}}));
    const s=await startRun(p,'Fix feature',{}, {supervise:true});
    assert.equal(s.status,'blocked'); assert.match(s.question,regex);
    assert.equal(s.completed.length,1); assert.equal(s.tasks.length,1);
    assert.equal(s.finalEvidence,undefined);
  }
});
test('supervisor unresolved decision cannot turn into acceptance on resume when cap is exhausted',async()=>{
  const p=await setup('supervisor-blocked',c=>({...c,supervision:{maxReplans:1}}));
  const s=await startRun(p,'Fix feature',{}, {supervise:true});
  assert.equal(s.status,'blocked'); assert.match(s.question,/Approve expected/);
  const resumed=await resumeRun(p,s.id,'Please continue');
  assert.equal(resumed.status,'blocked'); assert.match(resumed.question,/decision budget exhausted/);
  assert.equal(resumed.agentCalls,s.agentCalls);
});
test('discovery and checkpoint use existing shared agent budget',async()=>{
  const p=await setup('supervised-extend',c=>({...c,limits:{...c.limits,maxAgentCalls:2}}));
  const s=await startRun(p,'Fix feature',{}, {supervise:true});
  assert.equal(s.status,'blocked'); assert.equal(s.agentCalls,2);
  assert.equal(s.completed.length,0);
});
test('backlog dependencies require integrated accepted commits, not just ready candidates',async()=>{
  const p=await setup('happy');
  await writeFile(join(p.root,'.autodev/backlog.json'),JSON.stringify({version:1,goals:[
    {id:'next',title:'Next',priority:10,approved:true,acceptance:[],dependsOn:['first']},
    {id:'first',title:'First',priority:1,approved:true,acceptance:[]}
  ]}));
  await git(p.root,'add','-A'); await git(p.root,'commit','-m','backlog');
  assert.equal((await selectGoal(p)).id,'first');
  const s=await startRun(p);
  assert.equal(s.status,'ready',s.question);
  await assert.rejects(selectGoal(p),/dependency blockers/);
  await git(p.root,'merge','--ff-only',s.branch);
  assert.equal((await selectGoal(p)).id,'next');
});
test('backlog refuses unknown dependencies and cycles',async()=>{
  const p=await setup('happy');
  const write=goals=>writeFile(join(p.root,'.autodev/backlog.json'),JSON.stringify({version:1,goals}));
  const g=(id,dependsOn)=>({id,title:id,priority:1,approved:true,acceptance:[],dependsOn});
  await write([g('a',['b'])]); await assert.rejects(selectGoal(p),/Unknown backlog dependency/);
  await write([g('a',['b']),g('b',['a'])]); await assert.rejects(selectGoal(p),/Cyclic backlog dependency/);
});
test('supervision limits validated; prior unmetered run cannot be resumed',async()=>{
  for (const supervision of [{maxReplans:0},{maxFindings:51},{unrecognized:true}]) {
    assert.throws(()=>validateConfig({...DEFAULT_CONFIG,checks:{task:[],final:[check]},supervision}),/supervision/);
  }
  const p=await setup('no-usage');
  const s=await startRun(p,'Fix feature',{}, {supervise:true});
  assert.equal(s.status,'blocked'); assert.equal(s.unknownUsageCalls,1);
  await assert.rejects(resumeRun(p,s.id,'continue'),/usage is unknown/);
});
test('runtime QA baseline fails on original tree, candidate gates rerun and final receipt is fresh',{skip:process.platform==='win32'},async()=>{
  const server=[process.execPath,'-e',"require('http').createServer((req,res)=>res.end(require('fs').readFileSync('feature.txt'))).listen(Number(process.env.PORT),process.env.HOST)"];
  const scenario=[process.execPath,'-e',"(async()=>{const text=await (await fetch(process.env.AUTODEV_BASE_URL)).text();require('fs').writeFileSync(require('path').join(process.env.AUTODEV_QA_ARTIFACT_DIR,'response.json'),JSON.stringify({text}));if(text!=='ok')process.exit(1)})()"];
  const p=await setup('qa-feature',c=>({...c,qa:{start:server,readyPath:'/health',readyTimeoutSeconds:3,baseline:true},quality:{gates:[{id:'qa-feature',argv:scenario,stage:'both',scope:'integration',runtime:true,artifacts:['response.json']}]}}));
  const events=[];
  const s=await startRun(p,'Plan first. Fix both features',{}, {onEvent:e=>events.push(e)});
  assert.equal(s.status,'ready',s.question);
  assert.equal(events.filter(e=>e.type==='artifact.created').length,3);
  assert.ok(events.at(-1).state.checks.some(h=>h.checks.some(c=>c.artifacts?.length)));
  const [before,task,final]=s.gateHistory;
  assert.equal(before.stage,'baseline');assert.equal(before.checks[0].passed,false);
  assert.equal(task.checks.at(-1).passed,true);assert.equal(final.checks.at(-1).passed,true);
  assert.notEqual(before.tree,final.tree);
  assert.notEqual(task.checks.at(-1).seq,final.checks.at(-1).seq);
  assert.equal(JSON.parse(await readFile(before.checks[0].runtime.artifacts[0].path,'utf8')).text,'old');
  assert.equal(JSON.parse(await readFile(final.checks.at(-1).runtime.artifacts[0].path,'utf8')).text,'ok');
  const taskOnly=await setup('qa-feature',c=>({...c,qa:{start:server,readyPath:'/health',readyTimeoutSeconds:3},quality:{gates:[{id:'qa-feature',argv:scenario,stage:'task',scope:'integration',runtime:true,artifacts:['response.json']}]}}));
  const blocked=await startRun(taskOnly,'Plan first. Fix feature');
  assert.equal(blocked.status,'blocked');
  assert.match(blocked.question,/Required verification scope unavailable on final tree/);
  assert.equal(blocked.finalEvidence,undefined);
});
const parallelConfig=c=>({...c,parallel:{maxWorkers:2,tokenReservePerWorker:1000}});
test('parallel wave prepares disjoint worktrees concurrently and accepts only integrated snapshots',async()=>{
  const p=await setup('parallel-happy',parallelConfig);
  const s=await startRun(p,'Fix both features');
  assert.equal(s.status,'ready',s.question);
  assert.equal(s.agentCalls,6);
  assert.equal(s.parallel.waves.length,1);
  const wave=s.parallel.waves[0];
  assert.equal(wave.status,'integrated');
  assert.deepEqual(wave.workers.map(w=>w.status),['accepted','accepted']);
  assert.ok(wave.workers.every(w=>w.expectedHead===s.base));
  assert.notEqual(wave.workers[0].worktree,wave.workers[1].worktree);
  assert.equal(await readFile(join(s.worktree,'feature.txt'),'utf8'),'ok');
  assert.equal(await readFile(join(s.worktree,'second.txt'),'utf8'),'ok');
  assert.equal(await readFile(join(p.root,'feature.txt'),'utf8'),'old');
  assert.equal(await readFile(join(p.root,'second.txt'),'utf8'),'old');
  const logs=await Promise.all(wave.workers.map(async w=>readJson(join(p.dir,'runs',s.id,'logs',String(w.agentCall).padStart(3,'0')+'-developer','events.json'))));
  const times=logs.map(l=>l.stdout.split('\n').filter(Boolean).map(JSON.parse).find(e=>e.type==='fixture.activity'));
  assert.ok(Math.max(...times.map(t=>t.start))<Math.min(...times.map(t=>t.end)), 'developer calls must overlap');
  assert.equal(s.gateHistory.filter(h=>h.stage==='task').length,2);
});
test('parallel scheduling serializes dependencies and overlapping claimed paths',async()=>{
  for(const scenario of ['parallel-dependent','parallel-overlap']) {
    const p=await setup(scenario,parallelConfig);
    const s=await startRun(p,'Fix features');
    assert.equal(s.status,'ready',s.question);
    assert.equal(s.parallel.waves.length,0);
    assert.equal(s.completed.length,2);
  }
});
test('parallel wave rejects out-of-scope writes, blocked worker and unknown usage before integration',async()=>{
  for(const [scenario,regex] of [['parallel-outside',/outside declared/],['parallel-blocked',/Need owner decision/],['parallel-unknown',/usage missing/]]) {
    const p=await setup(scenario,parallelConfig);
    const s=await startRun(p,'Fix features');
    assert.equal(s.status,'blocked');assert.match(s.question,regex);
    assert.equal(s.completed.length,0);
    assert.equal(s.expectedHead,s.base);
    assert.equal(s.parallel.waves[0].status,'rejected');
    assert.equal(await readFile(join(s.worktree,'feature.txt'),'utf8'),'old');
    if(scenario==='parallel-unknown') assert.equal(s.unknownUsageCalls,1);
  }
});
test('parallel graph rejects future/self dependency and token admission falls back to serial',async()=>{
  const p=await setup('parallel-invalid',parallelConfig);
  const invalid=await startRun(p,'Fix features');
  assert.equal(invalid.status,'blocked');assert.match(invalid.question,/Invalid task dependency/);assert.equal(invalid.agentCalls,1);
  const q=await setup('parallel-happy',c=>({...parallelConfig(c),parallel:{maxWorkers:2,tokenReservePerWorker:200000}}));
  const s=await startRun(q,'Fix features');
  assert.equal(s.status,'ready',s.question);assert.equal(s.parallel.waves.length,0);
});
test('custom trusted JSON CLI provider uses same acceptance and usage accounting',async()=>{
  const adapter=fileURLToPath(new URL('./fixtures/fake-json-cli.mjs',import.meta.url));
  const provider={kind:'json-cli',command:[process.execPath,adapter],trustedAdapter:true,capabilities:['read-only','workspace-write','structured-output','usage-reporting']};
  const p=await setup('adapter-happy',c=>({...c,provider}));
  const s=await startRun(p,'Plan first. Fix feature');
  assert.equal(s.status,'ready',s.question);assert.equal(s.agentCalls,4);assert.equal(s.reportedTokens,60);
  const q=await setup('adapter-unknown',c=>({...c,provider}));
  const blocked=await startRun(q,'Plan first. Fix feature');
  assert.equal(blocked.status,'blocked');assert.equal(blocked.unknownUsageCalls,1);
  assert.equal(blocked.completed.length,0);
  assert.throws(()=>validateConfig({...DEFAULT_CONFIG,checks:{task:[],final:[check]},provider:{...provider,trustedAdapter:false}}),/trusted adapter/);
});
test('reported-token overshoot across parallel calls blocks integration and meters every worker',async()=>{
  const p=await setup('parallel-happy',c=>({...parallelConfig(c),limits:{...c.limits,maxReportedTokens:40},parallel:{maxWorkers:2,tokenReservePerWorker:5}}));
  const s=await startRun(p,'Fix features');
  assert.equal(s.status,'blocked');assert.match(s.question,/token budget/);
  assert.equal(s.reportedTokens,45);assert.equal(s.agentCalls,3);
  assert.equal(s.expectedHead,s.base);assert.equal(s.completed.length,0);
});

test('owner resume discards unaccepted prepared proposals instead of integrating stale work',async()=>{
  const p=await setup('parallel-review-blocked',parallelConfig);
  const s=await startRun(p,'Fix features');
  assert.equal(s.status,'blocked');assert.equal(s.parallel.waves[0].status,'prepared');
  const resumed=await resumeRun(p,s.id,'approved review');
  assert.equal(resumed.status,'ready',resumed.question);
  assert.equal(resumed.parallel.waves[0].status,'abandoned');
  assert.equal(resumed.parallel.disabled,true);
  assert.equal(resumed.completed.length,2);
});

const resourceModels={economy:'fast',standard:'standard',advanced:'strong',premium:'critical'};
const resourceEnabled=c=>({...c,resources:{models:resourceModels}});
test('resource routing measures calls, escalates repairs and defers optional findings',async()=>{
  const p=await setup('repair',resourceEnabled);
  const s=await startRun(p,'Fix feature');
  assert.equal(s.status,'ready',s.question);
  const calls=s.resources.calls;
  assert.equal(calls.reduce((n,c)=>n+c.tokens,0),s.reportedTokens);
  assert.deepEqual(calls.filter(c=>c.role==='developer').map(c=>c.tier),['standard','advanced']);
  assert.equal(calls[0].usageDetails.inputTokens,10);
  assert.equal(s.resources.advisories.length,2);
  assert.equal(s.tasks.length,1);
});
test('critical work routes to premium even in economy mode',async()=>{
  const p=await setup('resource-critical',resourceEnabled);
  const s=await startRun(p,'Plan first. Fix feature',{mode:'economy'});
  assert.equal(s.status,'ready',s.question);
  assert.ok(s.resources.calls.filter(c=>c.taskIndex===0).every(c=>c.tier==='premium'));
});
test('simple task overspend warns and stops before review or commit; cannot reset on resume',async()=>{
  const p=await setup('resource-docs',c=>({...c,resources:{models:resourceModels,taskTokens:{low:10}}}));
  const s=await startRun(p,'Plan first. Fix feature');
  assert.equal(s.status,'blocked');assert.match(s.question,/Resource stop/);
  assert.equal(s.completed.length,0);
  assert.equal(s.agentCalls,2);
  assert.equal(s.resources.calls[1].tier,'economy');
  assert.ok(s.resources.alerts.some(a=>a.kind==='budget-warning'));
  await assert.rejects(resumeRun(p,s.id,'continue'),/Resource stop/);
});
test('resource anti-loop stops repeated rejected candidate before repeating gates',async()=>{
  const p=await setup('always-fail',resourceEnabled);
  const s=await startRun(p,'Fix feature');
  assert.equal(s.status,'blocked');assert.match(s.question,/Anti-loop/);
  assert.equal(s.completed.length,0);
  assert.equal(s.gateHistory.filter(h=>h.stage==='task').length,1);
});
test('adaptive parallel calls retain distinct task indices and count all worker usage',async()=>{
  const p=await setup('parallel-happy',c=>resourceEnabled(parallelConfig(c)));
  const s=await startRun(p,'Fix features');
  assert.equal(s.status,'ready',s.question);
  assert.deepEqual(s.resources.calls.filter(c=>c.role==='developer').map(c=>c.taskIndex),[0,1]);
  assert.equal(s.resources.calls.reduce((n,c)=>n+c.tokens,0),s.reportedTokens);
  assert.equal(s.completed.length,2);
});
test('adaptive JSON CLI adapter receives owner-selected model and reviewer schema',async()=>{
  const adapter=fileURLToPath(new URL('./fixtures/fake-json-cli.mjs',import.meta.url));
  const provider={kind:'json-cli',command:[process.execPath,adapter],trustedAdapter:true,capabilities:['read-only','workspace-write','structured-output','usage-reporting']};
  const p=await setup('adapter-happy',c=>resourceEnabled({...c,provider}));
  const s=await startRun(p,'Fix feature');
  assert.equal(s.status,'ready',s.question);
  const review=s.resources.calls.find(c=>c.role==='reviewer');
  const req=await readJson(join(p.dir,'runs',s.id,'logs',String(review.n).padStart(3,'0')+'-reviewer','request.json'));
  assert.equal(req.model,review.model);
  assert.ok(req.schema.required.includes('advisories'));
  assert.equal(req.sandbox,'read-only');
});

test('provider explicitly selects candidate workspace and role sandbox', async () => {
  const project = await setup('workspace-access');
  const state = await startRun(project, 'Fix feature');
  assert.equal(state.status, 'ready', state.question);
  assert.equal(await readFile(join(state.worktree, 'feature.txt'), 'utf8'), 'ok');
});

test('presentation events track accepted state, retries and blocked resume without raw diagnostics', async () => {
  const p=await setup('repair');
  const events=[];
  const s=await startRun(p,'Fix both features',{}, {onEvent:e=>events.push(e)});
  assert.equal(s.status,'ready',s.question);
  assert.equal(events[0].type,'run.started');
  assert.equal(events.at(-1).type,'run.completed');
  assert.equal(events.at(-1).state.status,'Completed');
  assert.equal(events.at(-1).state.reportedTokens,s.reportedTokens);
  assert.equal(events.at(-1).state.retries,1);
  assert.deepEqual(events.at(-1).state.files,['feature.txt']);
  assert.ok(events.some(e=>e.type==='retry.scheduled'));
  assert.ok(events.some(e=>e.type==='verification.completed' && e.data.status==='Failed'));
  assert.ok(events.every(e=>e.version===1 && e.runId===s.id));
  const q=await setup('decision');
  const blockedEvents=[];
  const b=await startRun(q,'Plan first. Fix feature',{}, {onEvent:e=>blockedEvents.push(e)});
  assert.equal(b.status,'blocked');
  assert.equal(blockedEvents.at(-1).type,'run.blocked');
  assert.equal(blockedEvents.at(-1).state.status,'Blocked');
  assert.ok(!JSON.stringify(blockedEvents).includes(b.question));
  const resumed=await resumeRun(q,b.id,'approved detail secret=private-answer',{onEvent:e=>blockedEvents.push(e)});
  assert.equal(resumed.status,'ready',resumed.question);
  assert.equal(blockedEvents.at(-1).type,'run.completed');
  assert.ok(!JSON.stringify(blockedEvents).includes('private-answer'));
});

test('parallel presentation dispatches distinct running agent calls before completions',async()=>{
  const p=await setup('parallel-happy',parallelConfig);
  const events=[];
  const s=await startRun(p,'Fix both features',{}, {onEvent:e=>events.push(e)});
  assert.equal(s.status,'ready',s.question);
  const starts=events.filter(e=>e.type==='agent.started'&&e.data.role==='developer');
  assert.equal(starts.length,2);
  assert.notEqual(starts[0].data.call,starts[1].data.call);
  assert.equal(starts[1].state.agents.filter(a=>a.status==='Running').length,2);
  assert.equal(events.at(-1).state.agentCalls,s.agentCalls);
});


test('CLI JSONL cancellation fails closed and legacy report stays available',async()=>{
  const p=await setup('cancel');
  const cli=fileURLToPath(new URL('../src/cli.mjs',import.meta.url));
  const child=spawn(process.execPath,[cli,'run','--project',p.root,'--goal','Fix feature','--format','jsonl'],{stdio:['ignore','pipe','pipe']});
  const done=once(child,'close');
  const events=[];
  for await (const line of createInterface({input:child.stdout})) {
    const e=JSON.parse(line);
    events.push(e);
    if(e.type==='agent.started') setTimeout(()=>child.kill('SIGINT'),250);
  }
  const [code]=await done;
  assert.equal(code,2);
  assert.equal(events.at(-1).type,'run.blocked');
  assert.equal(events.at(-1).state.unknownUsageCalls,1);
  assert.equal(events.at(-1).state.remainingBudget,null);
  assert.ok(events.some(e=>e.type==='agent.failed'));
  assert.ok(!events.some(e=>e.type==='run.completed'));
  const s=(await listRuns(p))[0];
  assert.equal(s.status,'blocked');
  const report=await execute([process.execPath,cli,'report',s.id,'--project',p.root],{cwd:p.root});
  assert.ok(passed(report));
  assert.match(report.stdout,/Autonomous run/);
  for(const format of ['chat','terminal','quiet','json','jsonl']) {
    const formatted=await execute([process.execPath,cli,'report',s.id,'--project',p.root,'--format',format],{cwd:p.root});
    assert.ok(passed(formatted));
    assert.doesNotMatch(formatted.stdout,/\x1b/);
    if(format==='json') assert.equal(JSON.parse(formatted.stdout)[0].state.status,'Blocked');
    else if(format==='jsonl') assert.equal(JSON.parse(formatted.stdout).state.status,'Blocked');
    else assert.match(formatted.stdout,/Agent Orchestrator/);
  }
});

test('numbered prose stays a free-text goal and needs only one planning call', async () => {
  const project = await setup('text-contract',undefined,async root=>writeFile(join(root,'AGENTS.md'),'Mandatory Planner.'));
  const goal = '1. Fix feature.txt\n2. Verify the change\n3. Commit locally';
  const state = await startRun(project, goal);
  assert.equal(state.status, 'ready', state.question);
  const raw = await readJson(join(project.dir,'runs',state.id,'logs','001-planner','response.json'));
  assert.deepEqual(raw.tasks[0].goalCriteria, [1,2,3]);
  assert.deepEqual(state.tasks[0], {...raw.tasks[0], goalCriteria: []});
  assert.equal(state.goal.title, goal);
  assert.deepEqual(state.agentUsage.map(call => call.role), ['planner','developer','reviewer','reviewer']);
  assert.equal(state.completed.length, 1);
  assert.equal(state.gateHistory.at(-1).stage, 'final');
});

const reliability = fileURLToPath(new URL('./fixtures/reliability/', import.meta.url));

test('cart benchmark starts with six reproducible failing cases', async () => {
  const cases = await readJson(join(reliability,'tasks.json'));
  assert.equal(Object.keys(cases).length, 6);
  for (const id of Object.keys(cases)) {
    const result = await execute([process.execPath,join(reliability,'check.mjs'),id], {cwd:join(reliability,'cart')});
    assert.equal(result.code, 1, id);
    assert.match(result.stderr, /AssertionError/, id);
  }
});

test('cart recovery preserves the normalized plan after a metered developer failure', async () => {
  const { recovery } = await readJson(join(reliability,'tasks.json'));
  const argv = [process.execPath,join(reliability,'check.mjs'),'recovery'];
  const project = await setup('cart-recovery', config => ({
    ...config, checks:{task:[],final:[argv]},
    quality:{gates:[{id:'unit-feature',stage:'both',scope:'unit',argv}]}
  }));
  await cp(join(reliability,'cart'),project.root,{recursive:true});
  await writeFile(join(project.root,'.autodev/rules.md'),'Mandatory Planner.');
  await git(project.root,'add','-A');
  await git(project.root,'commit','-m','cart fixture');
  const failed = await startRun(project,recovery);
  assert.equal(failed.status,'blocked');
  assert.match(failed.question,/Agent process failed/);
  assert.equal(failed.unknownUsageCalls,0);
  const resumed = await resumeRun(project,failed.id,'retry same scope');
  assert.equal(resumed.status,'ready',resumed.question);
  assert.deepEqual(resumed.tasks,failed.tasks);
  assert.equal(resumed.id,failed.id);
  assert.deepEqual(resumed.agentUsage.map(c=>c.role),['planner','developer','developer','reviewer','reviewer']);
  assert.ok(passed(await execute(argv,{cwd:resumed.worktree})));
});

test('targeted-only discovers a unit receipt without preconfigured targeted gates and reuses it on the final tree', async()=>{
  const p=await setup('typed',c=>({...c,verification:{mode:'targeted-only'},checks:{task:[],final:[['node','--test']]}}));
  await writeFile(join(p.root,'feature.test.mjs'),"import {readFileSync} from 'node:fs'; if(readFileSync('feature.txt','utf8')!=='ok') throw Error('incorrect feature');");
  await writeFile(join(p.root,'unrelated.test.mjs'),"throw Error('full suite forbidden');");
  await git(p.root,'add','-A');
  await git(p.root,'commit','-m','existing project tests');
  const state=await startRun(await openProject(p.root),'Fix feature');
  assert.equal(state.status,'ready',state.question);
  const [task,final]=state.gateHistory;
  assert.deepEqual(task.checks.map(c=>c.argv),[['node','--test','feature.test.mjs']]);
  assert.equal(final.checks[0].reused,true);
  assert.equal(state.commandCount,1);
});

test('temporary verification failure retries only the affected command',async()=>{
  const marker=join(root,'temporary-failure');
  const temporary=[process.execPath,'-e',`const fs=require('fs'),p=${JSON.stringify(marker)};if(!fs.existsSync(p)){fs.writeFileSync(p,'x');process.exit(75)}`];
  const p=await setup('happy',c=>({...c,checks:{task:[check,temporary],final:[check]}}));
  const state=await startRun(p,'Fix feature');
  assert.equal(state.status,'ready',state.question);
  assert.deepEqual(state.gateHistory[0].checks.map(c=>c.seq),[1,3]);
  assert.equal(state.commandCount,4);
});

test('targeted-only implementation without a matching unit test stops at mandatory evidence',async()=>{
  const p=await setup('typed',c=>({...c,verification:{mode:'targeted'},checks:{task:[],final:[['node','--test']]}}));
  const state=await startRun(p,'Plan first. Fix feature');
  assert.equal(state.status,'blocked');
  assert.match(state.question,/Required verification scope unavailable/);
  assert.equal(await readFile(join(state.worktree,'feature.txt'),'utf8'),'ok');
  assert.equal(state.commandCount,0);
  assert.match(renderReport(state),/No focused unit test selected/);
});

async function cartRun(id, {full=false,skills=false,goal,rule='',models,alreadyGreen=false,gate,onPhase}={}) {
  const cases=await readJson(join(reliability,'tasks.json'));
  const p=await setup('route-'+id,(c,detected)=>({
    ...(id==='css'?{...detected,codex:c.codex}:{...c,verification:{mode:'adaptive'},checks:{task:[],final:[['node','--test']]}}),
    ...(gate?{verification:{mode:'targeted'},quality:{gates:[gate]}}:{}),
    ...(models?{resources:{models}}:{})}),async root=>{
      if(id==='css') await writeFile(join(root,'package.json'),JSON.stringify({scripts:{test:'node --test'}}));
    });
  await cp(join(reliability,'cart'),p.root,{recursive:true});
  await writeFile(join(p.root,'AGENTS.md'),full?'Mandatory Planner.':rule);
  if (skills) {
    const dir=join(p.root,'tools/agent-skills');
    await mkdir(join(dir,'registry'),{recursive:true});
    await mkdir(join(dir,'skills/frontend-design'),{recursive:true});
    await writeFile(join(dir,'registry/skills.json'),JSON.stringify({version:1,skills:[{id:'frontend-design',keywords:['css'],path:'skills/frontend-design/SKILL.md'}]}));
    await writeFile(join(dir,'skills/frontend-design/SKILL.md'),'fixture layout advice');
  }
  if (id!=='css' && !gate) {
    const target={ui:'cart',logic:'prices',modules:'receipt'}[id];
    const testCode={
      ui:"import {renderCart} from './cart.mjs'; assert.match(renderCart([]),/<button disabled>/); assert.match(renderCart([{cents:100}]),/<button>/);",
      logic:"import {subtotal} from './prices.mjs'; assert.equal(subtotal([{cents:10,quantity:3},{cents:5},{cents:10,quantity:0}]),35);",
      modules:"import {receipt} from './receipt.mjs'; assert.deepEqual(receipt([{cents:5}],2),{subtotal:5,total:7});"
    }[id];
    await writeFile(join(p.root,target+'.test.mjs'),"import assert from 'node:assert/strict'; "+(alreadyGreen?"assert.ok(true);":testCode));
  }
  await git(p.root,'add','-A');
  await git(p.root,'commit','-m','cart');
  const events=[];
  const state=await startRun(await openProject(p.root),goal || (id==='css'?'Change padding to 16px in cart.css':cases[id]),{},{onEvent:e=>{events.push(e);if(e.type==='phase.started') onPhase?.(e.state.phase);}});
  const stats={calls:state.agentCalls,bytes:state.agentUsage?.reduce((n,c)=>n+c.promptBytes,0),phases:events.filter(e=>e.type==='phase.started').length};
  console.log(id,state.execution?.mode,stats);
  return {state,events,stats};
}

for (const [id,mode,calls] of [['css','Direct',1],['ui','Direct',1],['logic','Standard',2],['modules','Direct',1]]) {
  test('adaptive cart '+id+' verifies evidence and measures prompt volume',async()=>{
    const {state,events,stats}=await cartRun(id,{skills:id==='css'});
    assert.equal(state.status,'ready',state.question);
    assert.equal(state.execution.mode,mode);
    assert.equal(state.execution.strategy,'Managed');
    assert.equal(state.execution.source,'separate-provider-cli');
    assert.equal(state.execution.assignments.length,state.execution.roles.length);
    if (id==='ui') {
      const [baseline,task]=state.gateHistory;
      assert.equal(baseline.stage,'baseline');
      assert.match(baseline.checks[0].output,/ERR_ASSERTION/);
      assert.equal(baseline.checks[0].passed,false);
      assert.match(task.checks[0].output,/# pass 1/);
    }
    assert.equal(stats.calls,calls);
    assert.ok(events.findIndex(e=>e.type==='execution.selected')>=0);
    assert.ok(events.findIndex(e=>e.type==='execution.selected')<events.findIndex(e=>e.type==='agent.started'));
    assert.equal(state.completed.length,1);
    assert.notEqual(state.expectedHead,state.base);
    if (id==='css') {
      assert.deepEqual(events.at(-1).state.execution.used,['frontend-design']);
      assert.match(await readFile(join(state.worktree,'cart.css'),'utf8'),/padding: 16px/);
    } else {
      assert.equal(state.gateHistory.at(-1).checks[0].reused,true);
      assert.ok(passed(await execute([process.execPath,join(reliability,'check.mjs'),id],{cwd:state.worktree})));
    }
    if (mode!=='Full') {
      const previous=await cartRun(id,{full:true,skills:id==='css'});
      assert.equal(previous.state.status,'ready',previous.state.question);
      assert.equal(previous.stats.calls,4);
      assert.ok(previous.stats.bytes>stats.bytes);
      assert.ok(previous.stats.phases>stats.phases);
    }
  });
}

test('adaptive cart preserves owner restrictions, explicit models and exact edit proof',async()=>{
  const models={economy:'small',standard:'mid',advanced:'large',premium:'best'};
  const {state}=await cartRun('css',{goal:'Change padding to 20px in cart.css',models});
  assert.equal(state.status,'blocked');
  assert.match(state.question,/Direct could not verify/);
  assert.equal(state.agentUsage[0].model,'small');
  assert.equal(state.expectedHead,state.base);
  const denied=await cartRun('css',{rule:'No commits.'});
  assert.equal(denied.state.status,'ready',denied.state.question);
  assert.equal(denied.state.expectedHead,denied.state.base);
});


test('adaptive cart never treats a pre-existing green test as proof of the requested UI change',async()=>{
  const {state}=await cartRun('ui',{alreadyGreen:true});
  assert.equal(state.execution.mode,'Standard');
  assert.equal(state.gateHistory[0].checks[0].passed,true);
  assert.deepEqual(state.agentUsage.map(c=>c.role),['developer','reviewer']);
});

test('checkpoint retains partial edits on metered provider failure and rejects foreign changes',async()=>{
  const p=await setup('partial-provider');
  const first=await startRun(p,'Fix feature');
  assert.equal(first.status,'blocked');
  assert.ok(first.partialTree);
  const target=join(first.worktree,'feature.txt');
  assert.equal(await readFile(target,'utf8'),'partial');
  await writeFile(target,'foreign');
  await assert.rejects(resumeRun(p,first.id,'continue'),/Worktree changed/);
  await writeFile(target,'partial');
  const next=await resumeRun(p,first.id,'provider restored');
  assert.equal(next.status,'ready',next.question);
  assert.deepEqual(next.agentUsage.map(c=>c.role),['developer','developer','reviewer','reviewer']);
  assert.equal(next.reportedTokens,60);
  await assert.rejects(resumeRun(p,next.id,'improve'),/already accepted/);
});

test('checkpoint resumes failed review without another implementation or task command',async()=>{
  const p=await setup('review-outage');
  const first=await startRun(p,'Fix feature');
  assert.equal(first.status,'blocked');
  assert.equal(first.pending.stage,'task');
  const events=[];
  const next=await resumeRun(p,first.id,'provider restored',{onEvent:e=>events.push(e)});
  assert.equal(next.status,'ready',next.question);
  assert.equal(next.agentUsage.filter(c=>c.role==='developer').length,1);
  assert.equal(next.commandCount,2);
  assert.ok(events.some(e=>e.type==='run.resumed'));
  assert.ok(next.gateHistory[1].checks[0].reused);
});

test('checkpoint applies committed gate correction selectively without changing original scope or budget',async()=>{
  const p=await setup('typed');
  const first=await startRun(p,'Plan first. Fix feature');
  assert.match(first.question,/Required verification scope unavailable/);
  const config=structuredClone(first.config);
  const commitConfig=async()=>{
    await writeFile(join(p.root,'.autodev/config.json'),JSON.stringify(config));
    await git(p.root,'add','.autodev/config.json');
    await git(p.root,'commit','-m','owner correction');
  };
  config.limits.maxAgentCalls++;
  await commitConfig();
  await assert.rejects(resumeRun(p,first.id,'continue'),/Incompatible provider/);
  config.limits.maxAgentCalls--;
  config.quality={gates:[{id:'unit-feature',scope:'unit',stage:'task',argv:[process.execPath,'-e',"require('node:assert').equal(require('fs').readFileSync('feature.txt','utf8'),'ok')"]}]};
  await commitConfig();
  const next=await resumeRun(p,first.id,'unit gate approved');
  assert.equal(next.status,'ready',next.question);
  assert.equal(next.expectedHead!==next.base,true);
  assert.equal(next.agentCalls,4);
  assert.equal(next.commandCount,3);
  assert.equal(next.gateHistory[1].checks[0].reused,true);
  assert.equal(next.gateHistory[1].checks[1].id,'unit-feature');
  assert.equal(next.policyHead,await git(p.root,'rev-parse','HEAD'));
});

test('checkpoint collapses a duplicate internal parallel plan only for identical Direct scope',async()=>{
  const p=await setup('route-css',c=>parallelConfig({...c,verification:{mode:'targeted'},limits:{...c.limits,maxTasks:1}}));
  await writeFile(join(p.root,'cart.css'),'.cart { padding: 12px; }');
  await git(p.root,'add','cart.css');
  await git(p.root,'commit','-m','style');
  const events=[];
  const s=await startRun(p,'Run in parallel: Change padding to 16px in cart.css',{},{onEvent:e=>events.push(e)});
  assert.equal(s.status,'ready',s.question);
  assert.equal(s.execution.mode,'Direct');
  assert.ok(events.some(e=>e.type==='execution.fallback'));
  assert.deepEqual(s.agentUsage.map(c=>c.role),['parallelPlanner','developer']);
  assert.deepEqual(s.presentationFiles,['cart.css']);
});

test('checkpoint stops repeated guidance and refuses another call at the weighted budget',async()=>{
  const p=await setup('decision');
  const first=await startRun(p,'Plan first and fix feature');
  const again=await resumeRun(p,first.id,'same guidance');
  const stopped=await resumeRun(p,first.id,'same guidance');
  assert.match(stopped.question,/Anti-loop/);
  assert.equal(stopped.agentCalls,again.agentCalls);
  const q=await setup('happy',c=>({...c,limits:{...c.limits,maxReportedTokens:14}}));
  const exhausted=await startRun(q,'Fix feature');
  assert.equal(exhausted.budgetTokens,15);
  assert.equal(exhausted.agentCalls,1);
  assert.match(exhausted.question,/budget/);
  assert.equal((await resumeRun(q,exhausted.id,'continue')).agentCalls,1);
});

test('checkpoint keeps approved review and commands when owner forbids commit',async()=>{
  const p=await setup('happy');
  const first=await startRun(p,'Fix feature. No commits.');
  // The final checkpoint replaces pending review with accepted evidence.
  assert.equal(first.status,'ready',first.question);
  const file=join(runDir(p,first.id),'state.json');
  const saved=await readJson(file);
  assert.equal(saved.status,'ready');
  assert.equal(saved.execution.noCommit,true);
  assert.equal(saved.pending,undefined);
  assert.equal(saved.completed.length,1);
  const [task]=saved.completed;
  assert.equal(task.commit,null);
  assert.equal(task.noChanges,false);
  assert.equal(task.evidence.length,1);
  assert.equal(task.evidence[0].status,'verified');
  assert.deepEqual(saved.finalEvidence,task.evidence);
  assert.deepEqual(saved.agentUsage.filter(c=>c.role==='reviewer').map(c=>c.verdict),['pass','pass']);
  assert.deepEqual(saved.gateHistory.map(h=>h.stage),['task','final']);
  assert.equal(saved.commandCount,2);
  for(const receipt of saved.gateHistory) {
    assert.equal(receipt.tree,task.tree);
    assert.deepEqual(receipt.checks.map(c=>[c.argv,c.passed]),[[check,true]]);
  }
  assert.equal(saved.expectedHead,first.base);
  assert.equal(await git(saved.worktree,'rev-parse','HEAD'),first.base);
  assert.equal(await git(saved.worktree,'write-tree'),task.tree);
  assert.equal(await git(saved.worktree,'status','--porcelain'),'M  feature.txt');
  assert.equal(await git(saved.worktree,'show',':feature.txt'),'ok');
  assert.equal(await git(p.root,'status','--porcelain'),'');
  await assert.rejects(resumeRun(p,first.id,'check status'),/already accepted/);
  assert.deepEqual(await readJson(file),saved);
});

test('checkpoint distinguishes a missing executable from an ambiguous operation',async()=>{
  const p=await setup('happy',c=>({...c,checks:{task:[check,['missing-fixture-executable']],final:[check]}}));
  const events=[];
  const first=await startRun(p,'Plan first. Fix feature',{},{onEvent:e=>events.push(e)});
  assert.equal(first.inFlight,null);
  assert.match(first.question,/ENOENT/);
  assert.equal(first.agentCalls,2);
  assert.equal(events.at(-1).state.recovery.category,'configuration');
  const corrected=structuredClone(first.config);
  corrected.checks.task[1]=[process.execPath,'--version'];
  await writeFile(join(p.root,'.autodev/config.json'),JSON.stringify(corrected));
  await git(p.root,'add','.autodev/config.json');
  await git(p.root,'commit','-m','repair executable');
  const resumed=await resumeRun(p,first.id,'command fixed');
  assert.equal(resumed.status,'ready',resumed.question);
  assert.equal(resumed.agentCalls,4);
  assert.equal(resumed.gateHistory[0].checks[0].reused,true);
});

test('checkpoint rechecks corrected task gate after final permitted implementation attempt',async()=>{
  const p=await setup('happy',c=>({...c,checks:{...c.checks,task:[[process.execPath,'-e','process.exit(1)']]},
    limits:{...c.limits,maxAttemptsPerTask:1}}));
  const first=await startRun(p,'Fix feature');
  assert.equal(first.pending.repair,true);
  const updated=structuredClone(first.config);
  updated.checks.task=[check];
  await writeFile(join(p.root,'.autodev/config.json'),JSON.stringify(updated));
  await git(p.root,'add','.autodev/config.json');
  await git(p.root,'commit','-m','correct task check');
  const next=await resumeRun(p,first.id,'corrected task assertion');
  assert.equal(next.status,'ready',next.question);
  assert.equal(next.agentUsage.filter(c=>c.role==='developer').length,1);
  assert.equal(next.gateHistory[1].checks[0].passed,true);
  assert.equal(next.gateHistory[1].checks[0].reused,undefined);
});

const checkoutGoal="Replace \"<button>Checkout</button>\" with \"<button${items.length===0?' disabled':''}>Checkout</button>\" in cart.mjs. Empty carts must render a disabled Checkout button. Carts with items must render an enabled Checkout button. Change only cart.mjs, use no dependencies, and do not commit. Stop after implementation.";

test('Checkout pilot preserves owner limits and verified uncommitted edits',async()=>{
  const goal=checkoutGoal;
  const {state,events}=await cartRun('ui',{goal});
  assert.equal(state.execution.mode,'Direct');
  assert.equal(state.status,'ready',state.question);
  assert.deepEqual(state.agentUsage.map(c=>c.role),['developer']);
  assert.equal(await git(state.worktree,'rev-parse','HEAD'),state.base);
  assert.equal(await git(state.worktree,'diff','--cached','--name-only'),'cart.mjs');
  assert.deepEqual(events.at(-1).state.commits,[]);
  assert.match(renderReport(state),/uncommitted/);
  assert.ok(state.gateHistory.some(h=>h.checks.some(c=>c.passed && !c.reused)));
  assert.ok(state.gateHistory.at(-1).checks[0].reused);
  const {executionRoute}=await import('../src/resources.mjs');
  const route=title=>executionRoute({...state,tasks:[],goal:{title,acceptance:[]}},{files:['cart.mjs'],rules:'',tests:[]}).mode;
  for(const action of ['change architecture','modify the database','add dependencies']) {
    assert.equal(route(goal+' Do not '+action+'. Do not run the full regression suite. Do not push.'),'Direct');
    assert.equal(route(goal+' Do not push and '+action+'.'),'Full');
  }
});


test('configured Checkout gate reuses only unchanged local evidence',async()=>{
  const script=join(root,'check.mjs');
  await cp(join(reliability,'check.mjs'),script);
  const gate={id:'cart-ui-acceptance',argv:['node',script,'ui'],scope:'unit',stage:'both',profile:'targeted',paths:['cart.mjs']};
  const run=async (definition,onPhase)=>{
    const {state}=await cartRun('ui',{goal:checkoutGoal,gate:definition,onPhase});
    assert.equal(state.status,'ready',state.question);
    assert.deepEqual(state.agentUsage.map(c=>c.role),['developer']);
    const [task,final]=state.gateHistory;
    assert.equal(task.tree,final.tree);
    assert.ok(task.checks[0].passed && final.checks[0].passed);
    return [state.commandCount,final.checks[0].reused===true];
  };
  assert.deepEqual(await run(gate),[1,true]);
  assert.deepEqual(await run(gate,phase=>{
    if(phase==='final') appendFileSync(script,'\n// revised assertion file\n');
  }),[2,false]);
  assert.deepEqual(await run({...gate,cache:false}),[2,false]);
  appendFileSync(script,'\nvoid Date.now();\n');
  assert.deepEqual(await run(gate),[2,false]);
});

test('stats automatically includes new runs and updates a resumed run in place',async t=>{
  const {collect,analyze}=await import('../src/analytics.mjs');
  const p=await setup('review-outage');
  const stats=async()=>analyze((await collect(p.root,{home:join(root,'empty-history'),cache:join(root,'stats-cache')})).records);
  assert.equal((await stats()).tasks.length,0);
  const blocked=await startRun(p,'Fix feature');
  const before=await stats();
  assert.equal(before.tasks[0].blocks,1);
  const ready=await resumeRun(p,blocked.id,'provider restored');
  const after=await stats();
  assert.equal(after.tasks.length,1);
  const [record]=after.tasks;
  assert.equal(record.mode,'Standard');
  assert.equal(record.status,'ready');
  assert.equal(record.accepted,null);
  assert.equal(record.recoveries,1);
  assert.equal(record.blocks,1);
  assert.equal(record.calls,ready.agentCalls);
  assert.equal(record.total,ready.reportedTokens);
  assert.ok(record.verificationMs>0);
  assert.match(record.strategy,/^Managed /);
  assert.ok(record.promptBytes>0);
  assert.ok(Number.isSafeInteger(record.cpuMs));
  assert.ok(record.rssBytes>0);
  assert.ok(record.stateWrites>0);
  assert.ok(record.stateBytesWritten>0);
  t.diagnostic('fake-agent overhead sample '+JSON.stringify({cpuMs:record.cpuMs,rssBytes:record.rssBytes,
    stateWrites:record.stateWrites,stateBytesWritten:record.stateBytesWritten,promptBytes:record.promptBytes,
    verificationMs:record.verificationMs,agentCalls:record.calls,toolCalls:record.toolCalls}));
  assert.deepEqual(await stats(),after);
});

test('Codex stdin receives one exact prompt and EOF, including multi-byte piped input',async()=>{
  const mock=`let data='';process.stdin.setEncoding('utf8');
    process.stdin.on('data',s=>data+=s);
    process.stdin.on('end',()=>process.stdout.write(data));
    console.error('Reading additional input from stdin. Close stdin to start the turn.');`;
  const child=spawn(process.execPath,['-e',mock],{stdio:'pipe'});
  try {
    await once(child.stderr,'data');
    assert.equal(child.exitCode,null);
    const closed=once(child,'close');
    child.stdin.end();
    assert.equal((await closed)[0],0);
  } finally {if(child.exitCode===null) child.kill();}
  const input='-- $HOME Привет 👋\n'.repeat(10000);
  const result=await execute([process.execPath,'-e',mock],{input,timeoutMs:3000});
  assert.ok(passed(result));
  assert.equal(result.stdout,input);
});

test('Developer timeout retains unverified edits without assuming zero usage or allowing replay',async()=>{
  const p=await setup('timeout-edits',c=>({...c,limits:{...c.limits,commandTimeoutSeconds:2}}));
  const events=[];
  const s=await startRun(p,'Fix feature',{},{onEvent:e=>events.push(e)});
  assert.equal(s.status,'blocked');
  assert.equal(s.unknownUsageCalls,1);
  assert.equal(s.agentUsage.at(-1).timedOut,true);
  assert.deepEqual(s.presentationFiles,['feature.txt']);
  assert.equal(await readFile(join(s.worktree,'feature.txt'),'utf8'),'partial');
  assert.equal(await readFile(join(p.root,'feature.txt'),'utf8'),'old');
  assert.equal(await git(s.worktree,'diff','--cached','--name-only'),'');
  assert.match(events.at(-1).state.recovery.action,/git diff HEAD/);
  assert.match(renderReport(s),/Unverified candidate/);
  await assert.rejects(resumeRun(p,s.id,'continue'),/usage is unknown/);
});
