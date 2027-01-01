import {managedSummary} from './guardian.mjs';
import { usageTotals } from './tokenUsage.mjs';
import { basename } from 'node:path';

export const formats = ['chat', 'terminal', 'json', 'jsonl', 'quiet'];
// Free text is local user/project metadata. Never include prompts, command arguments,
// provider output, context, environment, owner answers or raw error messages.
export function safeText(value) {
  return String(value ?? '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
    .replace(/\b(?:https?:\/\/)[^\s]+/gi, '[URL]')
    .replace(/\b(?:bearer\s+|(?:[\w-]*(?:token|secret|password|api[_-]?key|credential)[\w-]*)\s*[:=]\s*)[^\s,;]+/gi, '[redacted]')
    .replace(/\b(?:sk-[\w-]+|gh[pousr]_[\w]+|github_pat_[\w]+|AKIA[A-Z0-9]{16})\b/g, '[redacted]').slice(0, 500);
}
const md = value => safeText(value).replace(/[\\`*_{}\[\]<>#|!]/g, '\\$&');
const status = s => ({ready:'Completed',running:'Running',blocked:'Blocked',failed:'Failed'})[s] || 'Unknown';
const phase = s => s?.startsWith('task:') ? 'task' : s;
export function blockerCategory(message) {
  const text=String(message || '');
  if(/Browser preflight blocked/i.test(text)) return 'Browser preflight requires an approved desktop/mobile gate';
  if(/clean committed working tree/i.test(text)) return 'Project working tree must be clean and committed';
  if(/holds the project lock/i.test(text)) return 'Project already locked by another run';
  if(/No new approved backlog goal/i.test(text)) return 'No eligible approved backlog goal';
  if(/Resume requires explicit owner guidance/i.test(text)) return 'Resume requires explicit owner guidance';
  if(/unknown|uncertain|usage was missing|usage missing/i.test(text)) return 'Uncertain outcome or usage';
  if(/budget|limit reached|resource stop|anti-loop/i.test(text)) return 'Budget or retry limit';
  if(/protected|branch changed|HEAD changed|worktree changed/i.test(text)) return 'Candidate integrity';
  if(/verification|check failed|setup failed|review failed|repeated failure/i.test(text)) return 'Verification or review';
  return 'Owner guidance or execution failure';
}
// Use fixed descriptions only. Provider diagnostics and owner answers stay private.
function recoveryStatus(s) {
  const message=String(s.question||'');
  const role=s.agentUsage?.at(-1)?.role;
  const saved=s.unverifiedEdits?('Unverified candidate edits ('+s.unverifiedEdits+')'):s.partialTree?'Partial edits':s.pending?.review?'Reviewed snapshot':s.pending?.stage==='task'?'Staged implementation':
    s.completed.length?'Accepted task commits':s.tasks.length?'Task scope':'Run metadata';
  let category='owner', reason='Decision required', action='Inspect the private report and resume with the requested guidance.';
  if (s.inFlight || s.unknownUsageCalls) [category,reason,action]=['uncertain','Operation or usage unconfirmed','Inspect private receipts before any further dispatch.'];
  else if (/anti-loop|repeated failure|repair limit/i.test(message)) [category,reason,action]=['progress','No further verified progress','Inspect failed checks and correct the cause before retrying.'];
  else if (/budget|limit reached|resource stop/i.test(message)) [category,reason,action]=['budget','Run or task budget exhausted','Review costs and narrow the scope. Resume cannot reset the budget.'];
  else if (s.workspaceIssue || /sandbox|protected|branch changed|worktree changed/i.test(message)) [category,reason,action]=['workspace','Workspace or scope check failed','Restore the approved workspace and verify candidate identity.'];
  else if (/Verification command could not start/i.test(message)) [category,reason,action]=['configuration','Verification command could not start','Check its executable and permissions or commit a corrected command.'];
  else if (/Agent process failed|JSON CLI adapter failed/i.test(message)) [category,reason,action]=['provider','Provider failed during '+safeText(role),'Restore provider availability and resume with guidance.'];
  else if (/configuration|gate unavailable|verification scope unavailable|policy|rules changed|constraints|profile|prohibited commits/i.test(message)) [category,reason,action]=['configuration','Required action unavailable under current policy','Inspect required evidence and commit a compatible owner correction if applicable.'];
  else if (/verification infrastructure|check failed/i.test(message)) [category,reason,action]=['verification','Verification failed or unavailable','Inspect the failing command log and restore its prerequisites.'];
  else if (/Direct could not|Direct requires/i.test(message) || role==='developer') [category,reason,action]=['implementation','Implementation incomplete','Inspect the candidate and clarify the required change.'];
  else if (/plan exceeds|plan does not cover|internal/i.test(message)) [category,reason,action]=['orchestrator','Plan incompatible with scope or limits','Inspect the plan and resolve the scope conflict.'];
  if (role==='developer' && (s.unverifiedEdits || s.agentUsage?.at(-1)?.timedOut)) {
    if (s.agentUsage.at(-1).timedOut) reason='Developer timed out'+(s.unknownUsageCalls?' • usage unknown':'');
    action='Find the candidate by branch with git worktree list. Inspect git status and git diff HEAD there. '+
      (s.unknownUsageCalls?'Reconcile usage before another dispatch.':'Resume only after verifying the saved tree.');
  }
  return {saved,category,reason,action};
}

export function snapshot(project, s, at = new Date().toISOString()) {
  const usage = s.agentUsage || [];
  const calls = usage.map(c => {
    const model=c.model ?? s.resources?.calls.find(r=>r.n===c.n)?.model;
    return {call:c.n,role:c.role,model:model==null?null:safeText(model),
      status:c.outcome || (c.admissionDenied ? 'Failed' : 'Unknown'),...(c.verdict?{verdict:c.verdict}:{}),tokens:c.known ? c.reportedTokens : null};
  });
  if(s.status==='running') {
    for(const w of s.parallel?.waves.flatMap(w=>w.workers) || []) {
      if(w.status==='running' && !calls.some(c=>c.call===w.agentCall)) calls.push({call:w.agentCall,role:'developer',model:null,status:'Running',tokens:null});
    }
    if(['planner','parallelPlanner','developer','reviewer','discovery','supervisor'].includes(s.inFlight) && !calls.some(c=>c.call===s.agentCalls)) calls.push({call:s.agentCalls,role:s.inFlight,model:null,status:'Running',tokens:null});
  }
  const end = s.status === 'ready' ? s.completedAt : s.status === 'blocked' ? s.blockedAt : at;
  const elapsedMs = end && s.createdAt ? Date.parse(end)-Date.parse(s.createdAt) : null;
  return {runId:s.id,project:safeText(basename(project.root)), goal:safeText(s.goal.title), status:status(s.status), phase:phase(s.phase),
    ...(s.execution?{execution:{mode:safeText(s.execution.mode),strategy:s.execution.strategy??'Managed',source:s.execution.source??'separate-provider-cli',
      reason:safeText(s.execution.reason??''),adaptation:s.execution.adaptation??null,assignments:s.execution.assignments??[],
      selected:[...new Set([...(s.execution.selectedSkills||[]),...usage.flatMap(c=>c.skillsSupplied?.map(x=>x.id)||[])])].map(safeText),
      supplied:[...new Set(usage.flatMap(c=>c.skillsSupplied?.map(x=>x.id)||[]))].map(safeText),
      used:[...new Set(usage.flatMap(c=>c.skillsUsed||[]))].map(safeText)}}:{}),
    progress:{completed:s.completed.length,total:s.tasks.length || null}, profile:s.verification?.decisions?.at(-1)?.selectedProfile ?? null,
    tasks:s.tasks.map((t,i)=>({title:safeText(t.title),status:i<s.completed.length?'Completed':i===s.taskIndex&&s.phase==='task:'+t.title?status(s.status):'Pending'})),
    verificationMs:s.verificationMs??null, savings:{status:'Not measured in run receipt',source:'project stats'},
    elapsedMs:Number.isFinite(elapsedMs) ? elapsedMs : null, agentCalls:s.agentCalls, agents:calls,
    usage:usageTotals(usage),...(s.status==='blocked'?{recovery:recoveryStatus(s)}:{}),
    reportedTokens:s.reportedTokens,unknownUsageCalls:s.unknownUsageCalls,budgetTokens:s.budgetTokens ?? s.reportedTokens,
    tokenLimit:s.config.limits.maxReportedTokens,remainingBudget:s.unknownUsageCalls?null:Math.max(0,s.config.limits.maxReportedTokens-(s.budgetTokens??s.reportedTokens)),retries:s.retryCount ?? null, branch:safeText(s.branch),base:s.base,candidate:s.expectedHead,
    ...(s.execution?.noCommit ? {uncommitted:true} : {}),
    commits:[...new Set(s.completed.filter(c=>!c.noChanges && c.commit).map(c=>c.commit))],
    files:s.presentationFiles?.map(safeText) ?? null,filesScope:s.status==='ready'?'final-diff':'last-recorded-candidate-paths',
    guardian:managedSummary(s),
    resourceAlerts:s.resources?.alerts.map(a=>({kind:safeText(a.kind),call:a.call})) ?? [],
    resourceStopped:!!s.resources?.stop,
    incidents:(s.incidents || []).map(i=>({kind:safeText(i.kind),resolved:!!i.resolvedBy})),
    checks:(s.gateHistory || []).map(h=>({stage:h.stage,...(h.verification?.noUnitGate?{noUnitGate:true}:{}),checks:h.checks.map(c=>({id:safeText(c.id),status:c.passed?'Completed':'Failed',reused:!!c.reused,
      browser:c.runtime?.browser ? {tool:safeText(c.runtime.browser.tool),visualReview:safeText(c.runtime.browser.visualReview),errors:c.runtime.browser.errors?.length,overflows:c.runtime.browser.overflows?.length,projects:c.runtime.browser.projects?.map(safeText),viewports:c.runtime.browser.viewports?.map(v=>safeText(typeof v==='string'?v:v.name+' '+v.width+'x'+v.height))} : undefined,
      artifacts:c.runtime?.artifacts?.map(a=>({path:safeText(a.path),sha256:a.sha256}))})),skipped:h.skipped.map(safeText)})),
    ownerAction:s.status==='blocked',uncertain:s.status==='blocked'&&!!s.inFlight,blocker:s.status==='blocked'?(s.workspaceIssue ? safeText(s.workspaceIssue) : blockerCategory(s.question)):null};
}
export function event(project, s, type, data = {}, at = new Date().toISOString()) {
  return {version:1,type,at,runId:s?.id ?? null,...(s?{state:snapshot(project,s,at)}:{}),data};
}
export function formatSavings(s) {
  if(!s || s.baselineTokens==null) return 'Comparative savings: Not measured';
  const fmt=n=>n==null?'unknown':Number(n.toFixed(2));
  return `Savings estimate: ${fmt(s.tokensSaved)} tokens (${fmt(s.tokensSavedPercent)}%) · actual ${fmt(s.actualTokens)} / baseline ${fmt(s.baselineTokens)} tokens · time ${fmt(s.actualMs)} / ${fmt(s.baselineMs)} ms · cost actual ${fmt(s.actualCost)} / baseline ${fmt(s.baselineCost)} / saved ${fmt(s.costSaved)} ${s.currency||''} · ${s.source} · n=${s.sample} · ${s.confidence} · interventions ${fmt(s.interventions)} · checks ${fmt(s.quality?.passed)} passed / ${fmt(s.quality?.failed)} failed · orchestration CPU ${fmt(s.overhead?.cpuMs)} ms / prompt ${fmt(s.overhead?.promptBytes)} bytes / ${fmt(s.overhead?.stateWrites)} state writes`;
}
export function renderSummary(s, markdown = true) {
  const text = markdown ? md : safeText;
  const lines = [markdown?'## Agent Orchestrator':'Agent Orchestrator', `${s.status} · ${text(s.project)} · ${text(s.goal)}`, `Phase: ${s.phase} | Tasks: ${s.progress.completed}/${s.progress.total ?? '?'} | Profile: ${s.profile ?? 'pending'}`,
    `Calls: ${s.agentCalls} | Reported tokens: ${s.reportedTokens} (unknown calls: ${s.unknownUsageCalls}) | Budget charged: ${s.budgetTokens}/${s.tokenLimit} | Remaining: ${s.remainingBudget ?? 'unknown'} | Retries: ${s.retries ?? 'unknown'}`];
  if(s.guardian) lines.push(formatGuardian(s.guardian,s.runId));
  if(s.usage?.input!=null) lines.push('Provider input '+s.usage.input+' (cached '+(s.usage.cached??'unknown')+') · output '+(s.usage.output??'unknown'));
  if(s.execution) {
    lines.push('Strategy: '+text(s.execution.strategy||'Managed')+' · '+text(s.execution.source||'separate-provider-cli'));
    lines.push('Mode: '+text(s.execution.mode));
    if(s.execution.reason) lines.push('Route reason: '+text(s.execution.reason));
    if(s.execution.adaptation?.applied) lines.push('Strategy adaptation: '+text(s.execution.adaptation.reason));
    if(s.execution.assignments?.length) lines.push('Assignments: '+s.execution.assignments.map(a=>[a.role,...(a.specializations||[]),a.model||'provider default',...(a.skills||[])].map(text).join(' · ')).join(' | '));
    for(const a of s.execution.assignments||[]) if(a.adaptation) lines.push('Model routing: '+(a.adaptation.applied?'adapted':'baseline')+' · '+text(a.adaptation.reason));
    if(s.execution.selected.length) lines.push('Skills selected: '+s.execution.selected.map(text).join(', ')+
      ' | Supplied: '+(s.execution.supplied.map(text).join(', ')||'none')+' | Provider-confirmed use: '+(s.execution.used.map(text).join(', ')||'unconfirmed'));
  }
  if(s.verificationMs!=null) lines.push('Verification: '+s.verificationMs+' ms · User acceptance: unknown');
  if(['Completed','Failed','Blocked'].includes(s.status)) lines.push(formatSavings(s.savings));
  if(s.elapsedMs!==null) lines.push(`Elapsed: ${(s.elapsedMs/1000).toFixed(1)} s`);
  for(const t of s.tasks) lines.push(`- ${t.status} · ${text(t.title)}`);
  for(const a of s.agents) lines.push(`- #${a.call} ${a.role} · ${a.status} · ${a.model?'requested model '+text(a.model):'model unknown'} · ${a.tokens ?? 'unknown'} tokens${a.verdict?' · review '+text(a.verdict):''}`);
  lines.push(`Run: ${text(s.runId)}`,`Branch: ${text(s.branch)} | Candidate: ${s.candidate}`, `Commits: ${s.commits.join(', ') || 'none'}`, `${s.filesScope==='final-diff'?'Changed files':'Recorded candidate files'}: ${s.files===null?'unavailable':s.files.map(text).join(', ') || 'none'}`);
  for(const h of s.checks) {
    lines.push(`- ${h.stage}: ${h.checks.map(c=>`${text(c.id)} ${c.status}${c.reused?' (reused)':''}`).join(', ') || 'none'}${h.skipped.length?' | Skipped: '+h.skipped.map(text).join(', '):''}`);
    if(h.noUnitGate) lines.push('  - No focused unit test selected.');
    for(const c of h.checks) {
      if(c.browser) lines.push(`  - Browser QA: ${text(c.browser.tool)} · visual review ${text(c.browser.visualReview || 'unknown')} · errors ${c.browser.errors ?? 'unknown'} · overflows ${c.browser.overflows ?? 'unknown'}`);
      if(c.browser?.viewports?.length) lines.push('  - Viewports: '+c.browser.viewports.map(text).join(', '));
      for(const a of c.artifacts || []) lines.push(markdown?`  - Artifact: [${md(a.path)}](<${encodeURI(a.path).replace(/[<>]/g,c=>encodeURIComponent(c))}>)`:`  - Artifact: ${text(a.path)}`);
    }
  }
  if(s.incidents.length) lines.push('Findings: '+s.incidents.map(i=>text(i.kind)+' ('+(i.resolved?'resolved':'open')+')').join(', '));
  if(s.resourceAlerts.length) lines.push('Resource alerts: '+s.resourceAlerts.map(a=>text(a.kind)+' (#'+a.call+')').join(', '));
  if(s.uncommitted) lines.push('No commit requested. Locate the candidate worktree with git worktree list.');
  if(s.ownerAction) lines.push('Unaccepted changes may remain in the candidate or worker worktrees.');
  if(s.recovery) lines.push(text(s.recovery.reason)+' · '+text(s.recovery.saved)+' retained. '+text(s.recovery.action));
  else if(s.ownerAction) lines.push('Owner action required. '+s.blocker+'. Inspect the private legacy report for the exact blocker.');
  if(s.uncertain) lines.push('Previous operation outcome uncertain; inspect local state before resuming.');
  return lines.join(markdown?'  \n':'\n');
}
export function presenter(format, write = console.log, {tty = false} = {}) {
  const events = [];
  const warned=new Set();
  function emit(e) {
    if(format==='json') { events.push(e); return; }
    if(format==='jsonl') { write(JSON.stringify(e)); return; }
    if(e.type==='run.snapshot' || /^run\.(completed|blocked|failed)$/.test(e.type)) {
      write(e.state?renderSummary(e.state,format==='chat'):'Agent Orchestrator · Failed · '+safeText(e.data.reason)); return;
    }
    if(format==='quiet' && !['run.started','approval.required','retry.scheduled'].includes(e.type)) return;
    if(e.type==='run.started') { write(`${format==='chat'?'## ':''}Agent Orchestrator\n${safeText(e.state.project)} · ${format==='chat'?md(e.state.goal):safeText(e.state.goal)} · Running`); return; }
    if(e.type==='execution.selected') {
      const d=e.data;
      write([d.strategy,d.source,d.mode,d.reason,d.roles,d.assignmentText,d.adaptationText,'Dependencies: '+d.dependencies,'First model: '+d.model,'Skills selected: '+d.skills,d.policy+' / '+d.profile].map(format==='chat'?md:safeText).join(' · '));
      return;
    }
    if(e.type==='verification.completed' && e.data.checks?.length) {
      write('Verification · '+safeText(e.data.stage)+' · '+e.data.checks.map(c=>safeText(c.id)+' '+c.status).join(', '));
      return;
    }
    if(e.type==='budget.updated') {
      write(`Budget · ${e.state.budgetTokens}/${e.state.tokenLimit} · remaining ${e.state.remainingBudget??'unknown'} · reported ${e.state.reportedTokens} tokens · unknown calls ${e.state.unknownUsageCalls}`);
      const g=e.state.guardian;
      if(g?.reason && !warned.has(e.runId+g.reason)) {
        warned.add(e.runId+g.reason);
        write(formatGuardian(g,e.runId));
      }
      if(e.state.resourceAlerts.length) write('Resource alerts: '+e.state.resourceAlerts.map(a=>safeText(a.kind)).join(', '));
      return;
    }
    const detail = Object.entries(e.data).filter(([,v])=>typeof v==='string'||typeof v==='number').map(([k,v])=>`${k}=${format==='chat'?md(v):safeText(v)}`).join(' · ');
    const label = e.type.replace('.', ' ');
    write(`${format==='terminal'&&tty&&!process.env.NO_COLOR?'\x1b[36m'+label+'\x1b[0m':label}${detail?' · '+detail:''}`);
  }
  return {emit,finish(){if(format==='json') write(JSON.stringify(events,null,2));}};
}

export function formatCapabilities(report) {
  if(!report) return [];
  const {scope,cli,capabilities}=report;
  const list=axis=>Object.keys(capabilities).filter(k=>capabilities[k][axis]==='supported').join(', ')||'none confirmed';
  return [
    report.adapter?`Provider: ${scope.client} · ${scope.surface} · ${report.adapter.evidence}`:
    `Client: ${scope.client??'unknown'} · ${scope.surface} ${scope.observation} · separate Codex CLI ${cli.version??cli.status}`,
    `Observed: ${list('observe')} · chat control: ${list('control')}`,
    ...(report.guardian?[formatGuardian(report.guardian,scope.session,report.usage)]:[]),
    `Managed alternatives (preflight required): ${list('managed')}`
  ];
}

export function formatGuardian(g,session,usage) {
  const fmt=n=>n??'unknown';
  return [`Guardian · ${g.mode} · ${fmt(session)}`,g.progress,
    g.durationMs!=null?Math.round(g.durationMs/1000)+'s':null,
    usage?`session tokens ${fmt(usage.total)} (in ${fmt(usage.input)}, cached ${fmt(usage.cached)}, uncached ${fmt(usage.uncached)}, out ${fmt(usage.output)})`:null,
    g.raw!=null?'raw '+g.raw:null,'remaining '+fmt(g.remaining),
    g.plannerRisk?'planner '+g.plannerRisk:null,g.rechecks?'rechecks '+g.rechecks:null,
    g.repetitions?'repeats '+g.repetitions:null,
    g.reason && g.notify!==false?`${g.level} · ${g.reason} → ${g.action}`:null
  ].filter(Boolean).join(' · ');
}

export function renderCompletion(r,t,format='terminal') {
  const o=r.overhead,fmt=x=>x??'unknown';
  return [
    (format==='chat'?'### ':'')+'Agent Orchestrator '+r.version+' · Native passive · '+t.scope+' '+t.turn+' · '+t.status+' · '+fmt(t.durationMs)+' ms',
    'Tokens '+fmt(t.total)+' (input '+fmt(t.input)+', cached '+fmt(t.cached)+', uncached '+fmt(t.uncached)+', output '+fmt(t.output)+') · '+(t.unknown.tokens||t.method)+' · '+t.coverage,
    'Tools '+fmt(t.tools)+' · repeats '+fmt(t.repetitions)+' · Guardian warnings '+t.guardian.warnings+', interventions 0 · Skills '+(t.used?.join(', ')||'unconfirmed')+' · verification/acceptance unknown',
    'Observer '+Math.round(r.observerMs)+' ms · batch CPU '+o.cpuMs+' ms / wall '+Math.round(o.elapsedMs)+' ms · process RSS '+Math.round(o.rssBytes/1048576)+' MiB / writes '+o.cacheBytesWritten+' B · added AI/prompt/checks/worktrees 0 · effectiveness unproven'
  ].join(format==='chat'?'  \n':'\n');
}
