import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, mkdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git } from '../src/process.mjs';
import { DEFAULT_CONFIG, openProject, initProject, readJson, getContext, projectRoot } from '../src/project.mjs';
import { detectProject } from '../src/detect.mjs';
import { applyPreferences, interactiveRequest } from '../src/preferences.mjs';
import { classify, nextVersion, planRelease, releaseMarkdown } from '../src/release.mjs';
import { rolePrompt, validateResponse } from '../src/roles.mjs';
import { renderReport } from '../src/report.mjs';
const root = await mkdtemp(join(tmpdir(),'autodev-setup-test-'));
test.after(async()=>rm(root,{recursive:true,force:true}));
const temp = async()=>mkdtemp(join(root,'fixture-'));
const projectConfig = () => ({...structuredClone(DEFAULT_CONFIG),checks:{task:[],final:[['node','--version']]}});
async function fixtureRepo() {
  const p=await temp(); await git(p,'init','-b','main');
  await git(p,'config','user.name','Test'); await git(p,'config','user.email','test@example.invalid');
  return p;
}
test('detects existing npm scripts and frozen install without running commands',async()=>{
  const p=await temp();
  await writeFile(join(p,'package.json'),JSON.stringify({scripts:{'type-check':'tsc','lint':'eslint','test':'vitest run','build':'vite build'}}));
  await writeFile(join(p,'package-lock.json'),'{}');
  const result=await detectProject(p);
  assert.deepEqual(result.setup,[['npm','ci']]);
  assert.deepEqual(result.checks.task,[['npm','run','type-check'],['npm','run','lint']]);
  assert.deepEqual(result.checks.final,[['npm','run','test'],['npm','run','build']]);
});
test('Smart Setup opts into adaptive verification and assigns only explicit focused scripts below Full',async()=>{
  const p=await temp();
  await writeFile(join(p,'package.json'),JSON.stringify({scripts:{'test:changed':'vitest run --changed','test:unit':'vitest run unit','lint':'eslint .','test':'vitest run','build':'vite build'}}));
  await writeFile(join(p,'package-lock.json'),'{}');
  const detected=await detectProject(p);
  assert.deepEqual(detected.quality.gates.map(g=>[g.id,g.profile,g.scope]),[
    ['script-test-changed','targeted','unit'],['script-test-unit','standard','unit']
  ]);
  const project=await fixtureRepo();
  await writeFile(join(project,'package.json'),JSON.stringify({scripts:{'test:changed':'vitest run --changed',test:'vitest run'}}));
  await writeFile(join(project,'package-lock.json'),'{}');
  await initProject(project);
  const config=await readJson(join(project,'.autodev/config.json'));
  assert.deepEqual(config.verification,{mode:'adaptive'});
  assert.equal(config.quality.gates[0].profile,'targeted');
});
test('does not guess between conflicting package managers or placeholder tests',async()=>{
  const p=await temp();
  await writeFile(join(p,'package.json'),JSON.stringify({scripts:{test:'echo "Error: no test specified" && exit 1'}}));
  await writeFile(join(p,'package-lock.json'),'{}');
  assert.deepEqual((await detectProject(p)).checks.final,[]);
  await writeFile(join(p,'pnpm-lock.yaml'),'');
  assert.match((await detectProject(p)).note,/Ambiguous/);
});
test('detects pnpm, Rust and Go without executing installers',async()=>{
  const p=await temp(); await writeFile(join(p,'package.json'),JSON.stringify({packageManager:'pnpm@10.0.0',scripts:{test:'test'}}));
  await writeFile(join(p,'pnpm-lock.yaml'),'');
  assert.deepEqual((await detectProject(p)).setup,[['pnpm','install','--frozen-lockfile']]);
  const rust=await temp(); await writeFile(join(rust,'Cargo.toml'),'');
  assert.deepEqual((await detectProject(rust)).checks.final,[['cargo','test']]);
  const go=await temp(); await writeFile(join(go,'go.mod'),'module example.com/test');
  assert.deepEqual((await detectProject(go)).checks.final,[['go','test','./...']]);
});
test('init generates memory files and includes them for existing configs',async()=>{
  const p=await fixtureRepo();
  await initProject(p,'generic');
  await writeFile(join(p,'.autodev/lessons.md'),'A known failure pattern.');
  const context=await getContext(await projectRoot(p),['AGENTS.md']);
  assert.match(context,/known failure pattern/);
  assert.match(context,/architecture.md/);
  assert.equal((await readJson(join(p,'.autodev/config.json'))).checks.final.length,0);
});
test('all role prompts include common quality baseline and reviewer checks it',()=>{
  const params={goal:{title:'Goal'},context:'',maxTasks:3,task:{title:'Task'},checks:[]};
  for(const role of ['planner','developer','reviewer']) {
    const prompt=rolePrompt(role,params);
    assert.match(prompt,/avoid duplicated business rules/i);
    assert.match(prompt,/Do not introduce a library merely for convenience/);
    assert.match(prompt,/Do not swallow errors/);
  }
  assert.match(rolePrompt('reviewer',params),/every applicable engineering quality rule/);
  assert.throws(()=>validateResponse('planner',{status:'ready',question:'',tasks:[{title:'Bad',description:'Invalid',acceptance:['x'],kind:'nonsense'}]}));
});
test('preferences cannot raise project caps; invalid role override rejected',()=>{
  const c=projectConfig(); c.limits.maxReportedTokens=30000;
  c.codex.models={developer:'old'};
  const result=applyPreferences(c,{mode:'economy',models:{developer:'new',planner:'p'},tokenCap:90000});
  assert.equal(result.limits.maxReportedTokens,30000);
  assert.equal(result.limits.maxTasks,3);
  assert.equal(result.codex.models.developer,'new');
  assert.equal(c.codex.models.developer,'old');
  assert.throws(()=>applyPreferences(c,{models:{unexpected:'x'}}));
});
test('interactive chat asks goal, acceptance, role models, cap and confirmation; saves local preferences only on approval',async()=>{
  const p=await fixtureRepo(); const project=await openProject(p); const cache=join(project.dir,'preferences.json');
  const answers=['Fix bug','UI remains correct;Regression test','planner-id','developer-id','reviewer-id','economy','40000','y'];
  const req=await interactiveRequest(project,projectConfig(),async()=>answers.shift(),()=>{});
  assert.equal(req.goal.title,'Fix bug');
  assert.deepEqual(req.goal.acceptance,['UI remains correct','Regression test']);
  assert.equal(req.preferences.models.reviewer,'reviewer-id');
  assert.equal(req.preferences.tokenCap,40000);
  const saved=await readJson(cache);
  assert.deepEqual(saved,req.preferences);
  const cancel=['Another goal','','y','balanced','','n'];
  assert.equal(await interactiveRequest(project,projectConfig(),async()=>cancel.shift(),()=>{}),null);
  assert.deepEqual(await readJson(cache),saved);
});
test('semver impact recognizes fix, feat, breaking and unclassified commits',()=>{
  assert.equal(nextVersion('v1.2.3','major'),'2.0.0');
  assert.equal(nextVersion('1.2.3','minor'),'1.3.0');
  assert.equal(nextVersion('1.2.3','patch'),'1.2.4');
  assert.equal(classify([{sha:'a',subject:'fix: bug'}]).bump,'patch');
  assert.equal(classify([{sha:'a',subject:'feat(ui): feature'}]).bump,'minor');
  assert.equal(classify([{sha:'a',subject:'refactor!: change'}]).bump,'major');
  assert.equal(classify([{sha:'a',subject:'other',body:'BREAKING CHANGE: new contract'}]).bump,'major');
  assert.equal(classify([{sha:'a',subject:'no type'}]).unclassified,1);
});
test('release plan uses only commits after reachable stable tag and changes no refs or files',async()=>{
  const p=await fixtureRepo();
  await git(p,'commit','--allow-empty','-m','chore: init');
  await git(p,'tag','v1.2.0');
  await git(p,'commit','--allow-empty','-m','feat: capability');
  await git(p,'commit','--allow-empty','-m','fix: defect');
  const head=await git(p,'rev-parse','HEAD');
  const plan=await planRelease(p);
  assert.equal(plan.current,'1.2.0'); assert.equal(plan.next,'1.3.0'); assert.equal(plan.commits.length,2);
  assert.match(releaseMarkdown(plan),/Release plan: 1.2.0 → 1.3.0/);
  assert.equal(await git(p,'rev-parse','HEAD'),head);
  assert.equal(await git(p,'tag'),'v1.2.0');
});
test('report includes accepted evidence and repair history',()=>{
  const report=renderReport({id:'run',goal:{title:'Goal'},status:'ready',branch:'auto/run',base:'base',expectedHead:'next',agentCalls:4,reportedTokens:50,unknownUsageCalls:0,completed:[{title:'Fix',commit:'123456789',evidence:['Focused tests passed']}],incidents:[{kind:'task-review',message:'Duplicated logic'}],finalEvidence:['Full tests passed']});
  assert.match(report,/Duplicated logic/); assert.match(report,/Focused tests passed/); assert.match(report,/Full tests passed/);
});
