#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { join } from 'node:path';
import { initProject, openProject, listRuns, unlock, readJson, validateConfig, projectRoot, runDir, backlogQueue } from './project.mjs';
import { WorkspaceError } from './workspace.mjs';
import { startRun, resumeRun } from './engine.mjs';
import { interactiveRequest } from './preferences.mjs';
import { planRelease, releaseMarkdown } from './release.mjs';
import { formats, presenter, event, blockerCategory } from './presentation.mjs';
import { renderReport } from './report.mjs';
import { diagnoseProject, formatDoctorReport } from './doctor.mjs';
import { applySetup, formatSetupReport, planSetup } from './setup.mjs';

const usage = `Autodev — bounded local autonomous development

  autodev init [--preset auto|generic]
  autodev setup [--preview|--apply]
  autodev doctor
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
function show(s) {
  console.log(JSON.stringify({ id: s.id, goal: s.goal.title, status: s.status, phase: s.phase, branch: s.branch, worktree: s.worktree, completed: s.completed.length, tasks: s.tasks.length, agentCalls: s.agentCalls, reportedTokens: s.reportedTokens, unknownUsageCalls: s.unknownUsageCalls, question: s.question, resources:s.resources ? {mode:s.config.resources.mode,alerts:s.resources.alerts.length,stop:s.resources.stop,lastCall:s.resources.calls.at(-1),advisories:s.resources.advisories.length} : undefined, provider:s.config.provider?.kind || 'codex', parallel:s.parallel ? {activeWave:s.parallel.activeWave,waves:s.parallel.waves.length,disabled:s.parallel.disabled} : undefined, supervision:s.supervision ? {findings:s.supervision.findings.length,replans:s.supervision.replans,maxReplans:s.supervision.limits.maxReplans} : undefined }, null, 2));
}
let output;
try {
  const { values, positionals } = parseArgs({ options: {
    format:{type:'string'}, project: { type:'string', default: process.cwd() }, preset: { type:'string' }, goal: { type:'string' }, answer: { type:'string' }, current:{type:'string'}, from:{type:'string'}, help: { type:'boolean', short:'h' }, version:{type:'boolean',short:'v'}, supervise:{type:'boolean'}, apply:{type:'boolean'}, preview:{type:'boolean'}
  }, allowPositionals: true });
  const [cmd, id, ...extra] = positionals;
  if(values.format) {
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
      console.log(formatDoctorReport(diagnosis));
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
        if(output) output.emit(event(project,state,'run.snapshot')); else console.log(renderReport(state));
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
          show(result);
          if(result.status!=='ready') process.exitCode=2;
        } else console.log('Cancelled; no agent was invoked.');
      } else if (cmd === 'run' || cmd === 'supervise' || cmd === 'resume') {
        if (cmd === 'resume' && !id) throw new Error('Provide a run ID');
        const result = cmd !== 'resume' ? await startRun(project, values.goal, {}, {supervise:cmd === 'supervise',onEvent:output?.emit}) : await resumeRun(project, id, values.answer,{onEvent:output?.emit});
        if(!output) show(result);
        if (result.status !== 'ready') process.exitCode = 2;
      } else throw new Error('Unknown command: ' + cmd);
    }
  }
} catch (error) {
  if(output) output.emit(event(null,null,'run.failed',{reason:error instanceof WorkspaceError ? error.hint : blockerCategory(error instanceof Error?error.message:String(error))}));
  console.error(output?'Agent Orchestrator command rejected; inspect local diagnostics.':error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}

finally { output?.finish(); }
