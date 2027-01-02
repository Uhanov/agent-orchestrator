#!/usr/bin/env node
import {adapterCapabilities} from './providers.mjs';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { history,historyText,runMetrics,collect,analyze,printStats,checkoutRecords,clearAnalyticsCache } from './analytics.mjs';
import { writeFile,readFile,mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename,join,resolve } from 'node:path';
import { initProject, openProject, listRuns, unlock, readJson, validateConfig, projectRoot, runDir, backlogQueue } from './project.mjs';
import { WorkspaceError } from './workspace.mjs';
import { startRun, resumeRun } from './engine.mjs';
import { interactiveRequest } from './preferences.mjs';
import { planRelease, releaseMarkdown } from './release.mjs';
import { formatGuardian, formats, presenter, event, blockerCategory } from './presentation.mjs';
import { completionSavings } from './completionSavings.mjs';
import { renderReport } from './report.mjs';
import { diagnoseProject, formatDoctorReport } from './doctor.mjs';
import { applySetup, formatSetupReport, planSetup } from './setup.mjs';

const usage = `Autodev — bounded local autonomous development

  autodev init [--preset auto|generic]
  autodev setup [--preview|--apply]
  autodev doctor [--format json]
  autodev observe [--project DIR] [--once|--status] [--format terminal|chat|json|jsonl]
  autodev stats [--recent N | --task ID] [--project DIR|NAME] [--compare] [--period 30d] [--labels FILE] [--checkout] [--format terminal|chat|json]
  autodev dashboard [--project DIR] [--period 7d] [--from YYYY-MM-DD --to YYYY-MM-DD] [--benchmark FILE] [--out FILE]
  autodev stats --clear-cache [--project DIR]
  autodev chat [--supervise]
  autodev supervise [--goal "Outcome"]
  autodev run [--goal "Outcome"]
  autodev resume RUN_ID --answer "Owner guidance"
  autodev status
  autodev queue
  autodev report [RUN_ID]
  autodev release-plan [--current X.Y.Z] [--from TAG_OR_COMMIT]
  autodev unlock

--format chat|terminal|json|jsonl|quiet  Presentation for run, resume, supervise, status, report
--project DIR  Target git repository (default: current directory)
For a Git submodule, replace autodev with node tools/agent-orchestrator/src/cli.mjs.
run or supervise without --goal selects the highest-priority new approved backlog goal.
Changes stay on a candidate branch, never auto-merged or pushed.
`;
function show(s,savings) {
  const {guardian,mode,uncached,durationMs,verificationMs,retries,blocks,recoveries,accepted}=runMetrics(s,basename(s.workspace?.root||process.cwd()));
  console.log(JSON.stringify({ analytics:{guardian,mode,uncached,durationMs,verificationMs,retries,blocks,recoveries,accepted,savings:savings||{source:'Not measured',sample:0}}, ...(s.unverifiedEdits?{unverifiedEdits:s.unverifiedEdits,next:'Inspect git status and git diff HEAD in the candidate. Reconcile unknown usage before further dispatch.'}:{}), id: s.id, goal: s.goal.title, status: s.status, phase: s.phase, branch: s.branch, worktree: s.worktree, completed: s.completed.length, tasks: s.tasks.length, agentCalls: s.agentCalls, reportedTokens: s.reportedTokens, unknownUsageCalls: s.unknownUsageCalls, question: s.question, resources:s.resources ? {mode:s.config.resources.mode,alerts:s.resources.alerts.length,stop:s.resources.stop,lastCall:s.resources.calls.at(-1),advisories:s.resources.advisories.length} : undefined, provider:adapterCapabilities(s.config).kind, parallel:s.parallel ? {activeWave:s.parallel.activeWave,waves:s.parallel.waves.length,disabled:s.parallel.disabled} : undefined, supervision:s.supervision ? {findings:s.supervision.findings.length,replans:s.supervision.replans,maxReplans:s.supervision.limits.maxReplans} : undefined }, null, 2));
}
let output;
async function main() {
  const { values, positionals } = parseArgs({ options: {
    recent:{type:'string'},task:{type:'string'},status:{type:'boolean'},once:{type:'boolean'},compare:{type:'boolean'},period:{type:'string'},labels:{type:'string'},checkout:{type:'boolean'}, to:{type:'string'},out:{type:'string'},benchmark:{type:'string'},rates:{type:'string'},'clear-cache':{type:'boolean'},
    format:{type:'string'}, project: { type:'string', multiple:true }, preset: { type:'string' }, goal: { type:'string' }, answer: { type:'string' }, current:{type:'string'}, from:{type:'string'}, help: { type:'boolean', short:'h' }, version:{type:'boolean',short:'v'}, supervise:{type:'boolean'}, apply:{type:'boolean'}, preview:{type:'boolean'}
  }, allowPositionals: true });
  const [cmd, id, ...extra] = positionals;
  const projects=values.project || [process.cwd()];
  values.project=projects.at(-1);
  if(cmd==='observe' && !values.help) {
    if(id || projects.length!==1 || (values.format && !['terminal','chat','json','jsonl'].includes(values.format)))
      throw Error('Expected observe [--project DIR] [--once|--status] [--format terminal|chat|json|jsonl]');
    const {observe}=await import('./observe.mjs');
    const {codexRegistry}=await import('./capabilities.mjs');
    const {renderCompletion}=await import('./presentation.mjs');
    const {observerService}=await import('./observerService.mjs');
    if(values.status) {
      const state=await observerService(values.project,{status:true});
      if(['json','jsonl'].includes(values.format)) console.log(JSON.stringify(state));
      else {
        console.log('Observer · '+state.health+' · PID '+(state.pid??'unknown'));
        const stamp=n=>n?new Date(n).toISOString():'unknown';
        console.log('Heartbeat '+stamp(state.heartbeatAt)+' · checked '+stamp(state.sourceCheckedAt)+' · last event '+(Object.values(state.events||{}).map(x=>x.at).filter(Boolean).sort().at(-1)||'unknown')+' · active '+(state.active?.join(', ')||'none reported'));
        if(state.latest && state.latestSample) console.log(renderCompletion(state.latestSample,state.latest,values.format));
      }
      return;
    }
    const close=await (values.once?observe:observerService)(values.project,{once:values.once,emit:r=>{
      if(['json','jsonl'].includes(values.format)) console.log(JSON.stringify({...r,discovery:codexRegistry(resolve(values.project),r)}));
      else if(r.completions.length) for(const t of r.completions) console.log(renderCompletion(r,t,values.format));
      else console.log(r.strategy+' · '+formatGuardian(r.guardian,r.session,r.sessionUsage)+' · '+r.scope+' · '+r.status);
    }});
    if(!values.once) for(const signal of ['SIGINT','SIGTERM']) process.once(signal,close);
    return;
  }
  if(values.status) throw Error("--status requires observe");
  if(values.once) throw Error('--once requires observe');
  if(['stats','dashboard'].includes(cmd) && !values.help) {
    if(id || (values.format && !['terminal','chat','json'].includes(values.format))) throw Error('Expected stats [--format terminal|chat|json]');
    if(values['clear-cache']) {
      if(cmd!=='stats'||projects.length!==1||values.checkout) throw Error('Use stats --clear-cache for one project');
      const cleared=await clearAnalyticsCache(await projectRoot(values.project));
      console.log(cleared?'Analytics cache removed. Source history is unchanged and will be reimported.':'No analytics cache found.');return;
    }
    const labels=values.labels?await readJson(values.labels).catch(()=>{throw Error('Unreadable stats labels');}):{};
    const input={records:[],diagnostics:{historyFiles:0,unreadable:0,cached:0,processed:0,duplicates:0}};
    if(values.checkout) {
      input.records=await checkoutRecords();
      delete input.diagnostics;
    } else {
      const roots=new Set();
      for(const path of projects) {
        try {roots.add(await projectRoot(path));}
        catch(error) {
          if(!/^[a-zA-Z0-9_-]+$/.test(path)) throw error;
          roots.add(await projectRoot(resolve('..',path)));
        }
      }
      const seen=new Set();
      for(const root of roots) {
        const {records,diagnostics}=await collect(root);
        for(const key of Object.keys(diagnostics).filter(k=>k!=='cacheUnavailable'))
          input.diagnostics[key]+=diagnostics[key]||0;
        if(diagnostics.cacheUnavailable) input.diagnostics.cacheUnavailable=true;
        for(const row of records) {
          const key=row.source+':'+row.session;
          if(!seen.has(key)) input.records.push(row);
          seen.add(key);
        }
      }
    }
    const benchmark=values.benchmark?JSON.parse(await readFile(resolve(values.benchmark),'utf8')):null;
    const rates=values.rates?JSON.parse(await readFile(resolve(values.rates),'utf8')):null;
    if(rates && (rates.currency!=='USD'||!rates.models||typeof rates.models!=='object'||Array.isArray(rates.models))) throw Error('Expected USD rates by model');
    const result={...analyze(input.records,{...values,labels,benchmark,rates}),diagnostics:input.diagnostics};
    if(cmd==='stats' && (values.recent!==undefined||values.task!==undefined)) {
      const rows=history(result,values);
      console.log(values.format==='json'?JSON.stringify(rows,null,2):historyText(rows,!!values.task,values.format==='chat'));
      return;
    }
    if(cmd==='dashboard') {
      if(projects.length!==1||values.checkout) throw Error('Use dashboard for one project');
      const target=values.out?resolve(values.out):join(await mkdtemp(join(tmpdir(),'autodev-dashboard-')),'dashboard.html');
      const {renderDashboard}=await import('./dashboard.mjs');
      await writeFile(target,await renderDashboard(result,benchmark,{rates}),{mode:0o600,flag:'wx'});
      console.log('Dashboard written to '+target);
    } else console.log(values.format==='json'?JSON.stringify(result,null,2):printStats(result,{format:values.format||'terminal'}));
    return;
  }
  if(values.format && !(cmd==='doctor' && values.format==='json')) {
    if(!formats.includes(values.format)) throw new Error('Unknown presentation format');
    if(!['run','resume','supervise','status','report'].includes(cmd)) throw new Error('Presentation format unsupported for this command');
    output=presenter(values.format,console.log,{tty:process.stdout.isTTY});
  }
  if (values.version) console.log((await readJson(new URL('../package.json',import.meta.url))).version);
  else if (!cmd || values.help || cmd === 'help') console.log(usage);
  else {
    if (values.supervise && cmd !== 'chat') throw new Error('--supervise is only used with chat; use supervise command otherwise');
    if (extra.length || (id && !['resume','report'].includes(cmd))) throw new Error('Unexpected arguments');
    if (cmd === 'init') {
      if (values.preset && !['auto','generic'].includes(values.preset)) throw new Error('Unknown preset');
      const files = await initProject(values.project, values.preset);
      console.log(files.length ? 'Created:\n' + files.join('\n') : 'Configuration already exists; no files overwritten.');
      console.log('Review/edit detected setup and check commands, then commit configuration before running.');
    } else if (cmd === 'doctor') {
      const diagnosis = await diagnoseProject(values.project, { goal: values.goal || '' });
      console.log(values.format==='json'?JSON.stringify(diagnosis,null,2):formatDoctorReport(diagnosis));
      process.exitCode = diagnosis.exitCode;
    } else if (cmd === 'setup') {
      if (values.apply && values.preview) throw new Error('Choose either --preview or --apply.');
      const plan = values.apply ? await applySetup(values.project) : await planSetup(values.project);
      console.log(formatSetupReport(plan, !!values.apply));
      if (['invalid-config','invalid-proposal','missing-config'].includes(plan.status)) process.exitCode = 1;
    } else if (cmd === 'release-plan') {
      console.log(releaseMarkdown(await planRelease(await projectRoot(values.project), {current:values.current, from:values.from})));
    } else {
      const project = await openProject(values.project);
      if (cmd === 'queue') console.log(JSON.stringify(await backlogQueue(project),null,2));
      else if (cmd === 'status') for (const s of await listRuns(project)) output?output.emit(event(project,s,'run.snapshot')):show(s);
      else if (cmd === 'report') {
        const state = id ? await readJson(join(runDir(project,id),'state.json')) : (await listRuns(project))[0];
        if (!state) throw new Error('No runs available');
        const savings=await completionSavings(project,state,{labelsPath:values.labels,ratesPath:values.rates});
        if(output) {const receipt=event(project,state,'run.snapshot');receipt.state.savings=savings;output.emit(receipt);} else console.log(renderReport(state,savings));
      }
      else if (cmd === 'unlock') { await unlock(project); console.log('Stale lock removed.'); }
      else if (cmd === 'chat') {
        if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('chat requires a terminal; use run --goal for noninteractive work.');
        const config=validateConfig(await readJson(join(project.root,'.autodev','config.json')));
        const rl=createInterface({input:process.stdin,output:process.stdout});
        let request;
        try { request=await interactiveRequest(project,config,p=>rl.question(p),console.log,{supervise:!!values.supervise}); }
        finally { rl.close(); }
        if (request) {
          const result=await startRun(project,request.goal,request.preferences,{supervise:!!values.supervise});
          show(result,await completionSavings(project,result,{labelsPath:values.labels,ratesPath:values.rates}));
          if(result.status!=='ready') process.exitCode=2;
        } else console.log('Cancelled; no agent was invoked.');
      } else if (cmd === 'run' || cmd === 'supervise' || cmd === 'resume') {
        if (cmd === 'resume' && !id) throw new Error('Provide a run ID');
        let terminal;
        const onEvent=output?(receipt=>{if(/^run\.(completed|blocked|failed)$/.test(receipt.type)) terminal=receipt; else output.emit(receipt);}):undefined;
        const result = cmd !== 'resume' ? await startRun(project, values.goal, {}, {supervise:cmd === 'supervise',onEvent}) : await resumeRun(project, id, values.answer,{onEvent});
        const savings=await completionSavings(project,result,{labelsPath:values.labels,ratesPath:values.rates});
        if(!output) show(result,savings);
        else if(terminal) {terminal.state.savings=savings;output.emit(terminal);}
        if (result.status !== 'ready') process.exitCode = 2;
      } else throw new Error('Unknown command: ' + cmd);
    }
  }
}
try { await main(); } catch (error) {
  if(output) output.emit(event(null,null,'run.failed',{reason:error instanceof WorkspaceError ? error.hint : blockerCategory(error instanceof Error?error.message:String(error))}));
  console.error(output?'Agent Orchestrator command rejected; inspect local diagnostics.':error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}

finally { output?.finish(); }
