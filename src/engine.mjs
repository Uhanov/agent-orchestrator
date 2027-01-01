import { normalizeRequirements } from './contracts.mjs';
import { affectedTests, focusedGates, discoverImpact, applyImpact, limitsFor, forbidden } from './impact.mjs';
import { event, safeText } from './presentation.mjs';
import { modelFor } from './providers.mjs';
import { specializeTask } from './roles.mjs';
import { admission } from './guardian.mjs';
import { budgetTokens } from './tokenUsage.mjs';
import { mkdir, stat, readFile, realpath } from 'node:fs/promises';
import { recoverableProviderPause } from './providerPause.mjs';
import {
  inspectWorkspace, createCandidateRoot, addCandidate, checkCandidateIdentity,
  checkRoleAccess, checkTrackedFiles, checkProvider, WorkspaceError
} from './workspace.mjs';
import { join, resolve, delimiter } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { execute, git, passed } from './process.mjs';
import { atomicJson, readJson, validateConfig, getContext, selectGoal, runDir, acquireLock, listRuns } from './project.mjs';
import { callProvider, rolePrompt, COMMIT_KINDS } from './roles.mjs';
import { directEvidence, classify, selectGates, criteriaFor, finalCriteria, evidenceError, contextFiles } from './quality.mjs';
import { runRuntimeGate, assertRuntimeArtifacts } from './qa.mjs';
import { supervisionConfig, verifyFindings, validateExtension } from './supervisor.mjs';
import { chooseWave, assertPathScope, makePatch, applyPatch } from './scheduler.mjs';
import { applyPreferences } from './preferences.mjs';
import { executionRoute, executionHistory, verificationDigest, resourceConfig, route, createResourceState, recordCall, rejectCandidate, repeatedCandidate, recordAdvisories, compactReceipts, resourcePrompt } from './resources.mjs';
import { selectVerificationProfile, profileIncludes, parseVerificationConstraints } from './verification.mjs';
import { browserTaskRequired, configuredBrowserCoverage } from './browser.mjs';

import { skillContext } from './skills.mjs';

const configuredEffort=config=>{
  const command=config?.codex?.command||[],index=command.indexOf('--effort');
  return index>=0?command[index+1]:null;
};

class Blocked extends Error {}
const assert = (condition, message) => { if (!condition) throw new Blocked(message); };
const fingerprintOf = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const now = () => new Date().toISOString();
const clean = async cwd => (await git(cwd, 'status', '--porcelain', '--untracked-files=normal')).length === 0;
const zeroPaths = data => data.split('\0').filter(Boolean);

// A receipt is local to this run and candidate. The tree covers tracked
// inputs, but not a checker supplied by absolute path outside the project.
async function gateReceiptKey(gate, tree, cwd, env, verification) {
  if (!tree || gate.cache===false || gate.runtime || gate.browserQa || gate.artifacts ||
      !['unit','command'].includes(gate.scope)) return null;
  const [bin,...args]=gate.argv;
  const inputs=[];
  const externalRead=/(?:readFile(?:Sync)?|open|existsSync|statSync)\s*\(\s*['"](?:\/|\.\.\/)/;
  const volatile=/\b(?:https?:\/\/|fetch\s*\(|WebSocket|Date\s*[.(]|Math\.random|process\.env|child_process|node:(?:net|http|https|dns|tls)|curl|wget|docker|kubectl|playwright|cypress|psql|redis-cli|localhost|XMLHttpRequest|performance\.now|randomUUID|os\.tmpdir|requests\.|urllib|socket\.|time\.time)/i;
  if (volatile.test(bin) || args.some(arg=>volatile.test(arg) || externalRead.test(arg))) return null;
  try {
    let executable;
    for (const dir of bin.includes('/') ? ['.'] : (env.PATH || '').split(delimiter)) {
      const file=resolve(cwd,dir,bin);
      try {
        const info=await stat(file);
        if (info.isFile() && (info.mode & 0o111)) {
          executable=[await realpath(file),info.ino,info.size,info.ctimeMs];
          break;
        }
      } catch { /* continue PATH lookup */ }
    }
    if (!executable) return null;
    inputs.push(executable);
    const node=executable[0]===process.execPath;
    const script=node && !args[0]?.startsWith('-') && /\.[cm]?js$/.test(args[0]);
    const inline=node && ['-e','--eval'].includes(args[0]);
    const focused=node && args[0]==='--test' && args.slice(1).some(arg=>/\.[cm]?js$/.test(arg));
    if (node && !script && !inline && !focused) return null;
    if (!node && !gate.dynamic && !gate.cache) return null;
    if (node && (env.NODE_OPTIONS || env.NODE_PATH)) return null;
    for (const [i,arg] of args.entries()) {
      if (inline && i===1) continue;
      if (!(script && i===0) && !/[/\\]|\.[\w-]+$/.test(arg)) continue;
      const file=resolve(cwd,arg);
      const info=await stat(file);
      if (!info.isFile() || info.size>2*1024*1024) return null;
      const content=await readFile(file);
      const source=content.toString();
      if (volatile.test(source) || externalRead.test(source)) return null;
      if (!file.startsWith(cwd+'/') && /(?:from\s*|require\s*\(|import\s*\()\s*['"](?!node:)/.test(source)) return null;
      inputs.push([await realpath(file),createHash('sha256').update(content).digest('hex')]);
    }
    return fingerprintOf([tree,cwd,gate,verification?.selectedProfile,inputs,Object.keys(env).sort().map(k=>[k,env[k]])]);
  } catch { return null; } // Unresolved inputs require a fresh execution.
}

export async function changedPaths(cwd, base = 'HEAD') {
  return [...new Set([...zeroPaths(await git(cwd, 'diff', '--name-only', '--no-renames', '-z', base, '--')), ...zeroPaths(await git(cwd, 'ls-files', '--others', '--exclude-standard', '-z'))])];
}
export function protectedChanges(paths, config) {
  const builtIn = ['.autodev', '.gitmodules', 'AGENTS.md', 'tools/agent-orchestrator', 'tools/agent-skills', '.agents/skills'];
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

function session(project, state, onEvent, priorRuns=[]) {
  let catalog, limits, selectedSkills;
  async function directCheck(paths,tree,criteria,checks) {
    const {proof,task} = state.execution;
    assert(paths.length>0 && paths.every(p=>task.paths.some(scope=>p===scope||p.startsWith(scope+'/'))) && criteria.length===1,
      'Direct changed files must remain within its declared target scope.');
    let evidence;
    if(proof.gate || proof.focused) evidence=directEvidence(proof,criteria[0],null,null,checks);
    else {
      assert(paths.length===1 && task.paths.length===1,'Exact Direct proof requires one target file.');
      const path=task.paths[0];
      const contents = async ref=>{
        const entry=await git(state.worktree,'ls-tree',ref,'--',path);
        assert(/^100(?:644|755) blob /.test(entry),'Direct requires a regular tracked file.');
        const result=await execute(['git','show',ref+':'+path],{cwd:state.worktree});
        assert(passed(result),'Unable to inspect Direct target.');
        return {mode:entry.slice(0,6),text:result.stdout};
      };
      const before=await contents(state.base), after=await contents(tree);
      evidence=directEvidence(proof,criteria[0],before.text,after.text,checks);
      assert(before.mode===after.mode,'Direct target file mode changed.');
    }
    assert(evidence,'Direct could not verify the exact edit or its focused evidence. Inspect the candidate.');
    return {verdict:'pass',evidence:[evidence],findings:[]};
  }
  const evidenceKey=(criteria,checks)=>fingerprintOf([criteria,checks.map(({id,scope,tree,seq,argv})=>[id,scope,tree,seq,argv])]);
  function savedReview(pending,criteria,checks) {
    return pending.reviewKey===evidenceKey(criteria,checks) ? pending.review : undefined;
  }
  function checkpointTree(stage,tree) {
    const key=fingerprintOf([stage,state.taskIndex,state.expectedHead,state.tasks,tree]);
    if (state.pending?.key!==key) state.pending={stage,tree,key,passed:{}};
    return state.pending;
  }
  const directory = runDir(project, state.id);
  let previousPhase, started = false;
  const overheadStart=process.cpuUsage();
  const priorCpuMs=state.orchestratorOverhead?.cpuMs??0;
  const activeCalls = new Map();
  const emit = (type, data = {}) => {
    if (!onEvent) return;
    try {
      const receipt=event(project,state,type,data);
      if(type.startsWith('verification.') && data.profile) receipt.state.profile=data.profile;
      for(const call of activeCalls.values()) {
        const index=receipt.state.agents.findIndex(a=>a.call===call.call);
        if(index<0) receipt.state.agents.push(call);
        else if(receipt.state.agents[index].status==='Running') receipt.state.agents[index]=call;
      }
      onEvent(receipt);
    } catch { /* Presentation consumers cannot change acceptance. */ }
  };
  const save = async () => {
    const used=process.cpuUsage(overheadStart);
    const overhead=state.orchestratorOverhead??={};
    overhead.cpuMs=priorCpuMs+Math.round((used.user+used.system)/1000);
    overhead.rssBytes=process.memoryUsage.rss();
    overhead.sampledAt=now();
    overhead.stateWrites=(overhead.stateWrites??0)+1;
    const priorBytes=overhead.stateBytesWritten??0;
    let bytes=0;
    for(let i=0;i<3;i++) {
      overhead.stateBytesWritten=priorBytes+bytes;
      const next=Buffer.byteLength(JSON.stringify(state,null,2)+'\n');
      if(next===bytes) break;
      bytes=next;
    }
    overhead.stateBytesWritten=priorBytes+bytes;
    await atomicJson(join(directory, 'state.json'), state);
    if (!started) return;
    if (previousPhase !== state.phase) {
      if (previousPhase) emit('phase.completed',{phase:previousPhase.startsWith('task:')?'task':previousPhase});
      previousPhase = state.phase;
      if (state.status === 'running') emit('phase.started',{phase:state.phase.startsWith('task:')?'task':state.phase,...(state.phase.startsWith('task:')?{task:state.taskIndex+1,title:safeText(state.tasks[state.taskIndex]?.title)}:{})});
    }
  };
  const remaining = () => new Date(state.deadlineAt).getTime() - Date.now();
  const resources=resourceConfig(state.config.resources);
  if(resources) {
    resources.modelEvidence=state.resources?.modelEvidence||[];
    resources.adaptationEnabled=state.config.adaptation?.enabled!==false;
  }
  function budget() {
    const denied=admission(state,remaining());
    assert(!denied,denied);
  }
  async function invoke(role,params,cwd,n) {
    if(role==='developer' && params.task) params={...params,specializations:specializeTask(params.task,state.goal)};
    let config=state.config, telemetry, prompt;
    const policy = selectVerificationProfile(config,{rules:catalog.rules,goal:state.goal,tasks:state.tasks,domains:params.domains});
    const compact = state.execution?.mode==='Direct' || config.verification?.mode === 'targeted' || selectVerificationProfile(config,{rules:catalog.rules,goal:state.goal}).selectedProfile === 'targeted';
    if (role==='developer' && state.execution?.mode==='Direct') params={...params,direct:true};
    // Receipts retain identifiers, commands, results and evidence paths; trim verbose logs for every role.
    params = {...params,checks:compactReceipts(params.checks,{outputChars:1500}),baseline:compactReceipts(params.baseline,{outputChars:1500})};
    if (compact && role === 'reviewer' && params.final && params.task?.completed) {
      params.task = {...params.task,completed:params.task.completed.map(({title,commit})=>({title,commit}))};
    }
    if(resources && state.resources) {
      const taskIndex=role==='developer' || (role==='reviewer' && !params.final) ? (params.resourceTaskIndex??state.taskIndex) : null;
      const task=taskIndex===null?null:state.tasks[taskIndex];
      const paths=task?await changedPaths(cwd):params.final?await changedPaths(cwd,state.base):[];
      const prior=state.resources.calls.filter(c=>c.taskIndex===taskIndex && taskIndex!==null);
      const levels=['low','medium','high','critical'];
      const minimumLevel=prior.reduce((l,c)=>levels.indexOf(c.level)>levels.indexOf(l)?c.level:l,'low');
      const selected=route(resources,{role,task,domains:params.domains,paths,goal:state.goal,effort:configuredEffort(state.config),verification:verificationDigest(state.config,state.rulesKey),attempt:params.resourceTaskIndex!=null || !state.incidents.some(i=>i.taskIndex===taskIndex && !i.resolvedBy)?1:Math.max(1,state.attempt),minimumLevel});
      config={...config,codex:{...config.codex,models:{...config.codex.models,[role]:selected.model}}};
      prompt=rolePrompt(role,{...params,checks:compactReceipts(params.checks,resources),baseline:compactReceipts(params.baseline,resources)})+resourcePrompt(resources);
      if(role==='reviewer') prompt+='\nReturn advisories separately (at most 20 short optional suggestions). Findings are only mandatory defects or missing evidence; do not hide any mandatory defect in advisories. Pass still requires every mandatory criterion verified and zero findings.';
      telemetry={n,role,taskIndex,...selected,promptChars:prompt.length};
    } else prompt=rolePrompt(role,params);
    if (!resources && (role==='reviewer' || role==='supervisor'))
      prompt+='\nStop when required criteria and gates are satisfied. Optional visual polish is not a defect. Never relax functional, security or data integrity requirements.';
    prompt += '\nMaximum verification profile: '+policy.maxProfile+'.';
    if (compact) prompt += '\nRead only files relevant to this task and its acceptance. Use targeted searches and line ranges.';
    if (role==='planner' || role==='parallelPlanner') {
      prompt+='\nPlanning shares the run budget with implementation and review. Cached input counts. Prefer one focused lookup for a single task. Do not solve it during planning.';
    }
    const specialist=role==='developer' && state.execution?.task && state.taskIndex===0 && selectedSkills
      ? selectedSkills : await skillContext(project.root,config.skills,role,params,catalog.skillFiles);
    prompt+=specialist.prompt;
    if(telemetry) telemetry.promptChars=prompt.length;
    const started=Date.now();
    const model=modelFor(config,role) ?? null;
    activeCalls.set(n,{call:n,role,model:model===null?null:safeText(model),status:'Running',tokens:null});
    emit('agent.started',{call:n,role,...(specialist.skills.length?{skills:specialist.skills.map(s=>s.id).join(', ')}:{}),status:'Running',model:model===null?null:safeText(model)});
    let res;
    try {
      res=await callProvider({role,goal:state.goal,config,cwd,directory:join(directory,'logs',String(n).padStart(3,'0')+'-'+role),
      prompt,resourceReview:!!telemetry,ensureGroupExit:cwd!==state.worktree,timeoutMs:Math.min(remaining(),state.config.limits.commandTimeoutSeconds*1000)});
    } catch(error) {
      activeCalls.delete(n);
      emit('agent.failed',{call:n,role,status:'Failed',outcome:'uncertain'});
      throw error;
    }
    const charged = budgetTokens(res.usage,res.usageDetails,config.tokenBudget);
    const outcome = res.error || !res.usage.known ? 'Failed' : res.value?.status==='blocked'||res.value?.verdict==='blocked'||res.value?.action==='blocked' ? 'Blocked' : 'Completed';
    const used=specialist.skills.filter(s=>res.skillsUsed?.includes(s.id)).map(s=>s.id);
    res.accounting = {n,role,commandStats:res.commandStats,...(res.timedOut?{timedOut:true}:{}),promptBytes:Buffer.byteLength(prompt),...(used.length?{skillsUsed:used}:{}),...(specialist.skills.length?{skillsSupplied:specialist.skills}:{}),...(role==='reviewer'&&res.value?.verdict?{verdict:res.value.verdict}:{}),model:model===null?null:safeText(model),outcome,elapsedMs:Math.max(1,Date.now()-started),reportedTokens:res.usage.tokens,budgetTokens:charged,known:res.usage.known,toolCalls:res.toolCalls ?? null,...res.usageDetails};
    if(telemetry) res.telemetry={...telemetry,elapsedMs:Math.max(1,Date.now()-started),tokens:charged,known:res.usage.known,...(res.usageDetails?{usageDetails:res.usageDetails}:{})};
    return res;
  }
  function meter(res) {
    state.budgetTokens = (state.budgetTokens ?? state.reportedTokens) + res.accounting.budgetTokens;
    state.reportedTokens += res.usage.tokens;
    (state.agentUsage ??= []).push(res.accounting);
    if (!res.usage.known) state.unknownUsageCalls++;
    if(res.telemetry) recordCall(state.resources,resources,res.telemetry,{warn:!onEvent});
  }
  function agentReceipt(res) {
    const {n,role,outcome,model,verdict}=res.accounting;
    activeCalls.delete(n);
    emit(outcome==='Failed'?'agent.failed':'agent.completed',{call:n,role,status:outcome,model,...(verdict?{verdict}:{})});
    emit('budget.updated',{});
  }
  function checkCandidate(index,tree) {
    if(state.resources && repeatedCandidate(state.resources,index,tree)) {
      state.resources.stop='Anti-loop: previously rejected candidate tree for '+(index===null?'final acceptance':'task '+(index+1))+'; owner investigation required.';
      throw new Blocked(state.resources.stop);
    }
  }
  async function admit(candidate, role, paths) {
    if (paths && protectedChanges(paths,state.config).length) {
      throw new WorkspaceError('Developer scope includes protected paths','Inspect the plan and resolve the protected scope before retrying.');
    }
    const cwd = await checkCandidateIdentity(project, candidate);
    await checkProvider(cwd, state.config);
    await checkRoleAccess(cwd, role, paths);
    budget();
  }
  async function agent(role, params) {
    budget();
    assert(state.agentCalls < state.config.limits.maxAgentCalls, 'Agent call limit reached.');
    await admit(state, role, role === 'developer' ? params.task.paths : []);
    const input=fingerprintOf([role,state.taskIndex,state.expectedHead,state.pending?.tree,state.partialTree,
      params.task,params.goal,params.feedback,params.criteria,params.checks?.map(c=>[c.id,c.code,c.tree]),state.policyHead]);
    assert(!state.agentUsage?.some(c=>c.input===input && !c.admissionDenied),
      'Anti-loop: identical agent request with no new evidence. Supply different guidance.');
    const n = ++state.agentCalls;
    state.inFlight = role;
    await save();
    const res = await invoke(role,params,state.worktree,n);
    state.inFlight = null;
    res.accounting.input=input;
    meter(res);
    if (role==='developer' && !res.usage.known && res.error) {
      await assertAllowed(state);
      state.presentationFiles=await changedPaths(state.worktree);
      state.unverifiedEdits=state.presentationFiles.length;
    }
    if (role==='developer' && res.usage.known) {
      await assertAllowed(state);
      const paths=await changedPaths(state.worktree);
      assertPathScope(params.task,paths);
      if (paths.length) await git(state.worktree,'add','-A');
      const tree=await git(state.worktree,'write-tree');
      if (!res.error && res.value?.status==='implemented') {
        delete checkpointTree('task',tree).repair;
        delete state.partialTree;
      } else if (paths.length) {
        delete state.pending;
        state.partialTree=tree;
      }
    }
    if (!res.error && res.usage.known && res.value?.status==='ready' && ['planner','parallelPlanner'].includes(role))
      state.pendingPlan=res.value;
    if (role==='reviewer' && res.usage.known && res.value?.verdict==='pass' && state.pending &&
        !evidenceError(params.criteria,res.value,params.checks)) {
      state.pending.review=res.value;
      state.pending.reviewKey=evidenceKey(params.criteria,params.checks);
    }
    await save();
    agentReceipt(res);
    assert(!res.error, res.error);
    assert(res.usage.known, 'Agent usage was missing; stopped to avoid unmetered continuation.');
    budget();
    return res.value;
  }
  async function scopedContext(domains) {
    const files = contextFiles(state.config, domains);
    const retry=state.attempt>1 || !!state.recoveries?.length;
    if (!files.length && !retry) return state.context;
    assert(await git(project.root,'rev-parse','HEAD') === (state.policyHead || state.base) && await clean(project.root), 'Original project context changed during run; start a new run.');
    return getContext(project.root, [...state.config.contextFiles, ...files], {compact:retry || state.config.verification?.mode === 'targeted'});
  }
  async function commands(kind, list, tree, workspace = state, verification) {
    // A nested Node test runner otherwise skips every test and exits zero.
    const env={...process.env};
    delete env.NODE_TEST_CONTEXT;
    emit('verification.started',{stage:kind,count:list.length,...(verification?{profile:verification.selectedProfile}:{})});
    const results = [];
    async function runCommand(argv,options) {
      try { return await execute(argv,options); }
      catch (error) {
        // A failed spawn is distinguishable from a command with an unknown outcome.
        if (!error.syscall?.startsWith('spawn') || !['ENOENT','EACCES','EPERM'].includes(error.code)) throw error;
        state.inFlight=null;
        throw new Blocked('Verification command could not start ('+error.code+'). Check the executable and approved workspace.');
      }
    }
    try {
      for (const gate of list) {
        const {argv,id,scope} = Array.isArray(gate) ? {argv:gate} : gate;
        const pending = state.pending?.stage===kind && state.pending.tree===tree ? state.pending : null;
        const key = ['task','final'].includes(kind)
          ? await gateReceiptKey(gate,tree,workspace.worktree,env,verification) : null;
        const reusable = key && (gate.dynamic || (gate.stage && verification?.policy !== 'legacy-mandatory') ||
          (kind==='task' && gate.cache));
        const cached = key && (pending?.passed[key] || (reusable && state.gateCache[key]));
        if (cached) {
          await assertSnapshot(workspace, tree);
          results.push({...cached, reused:true});
          continue;
        }
        let seq, result;
        for (let attempt=0; attempt<2; attempt++) {
          budget();
          seq = ++state.commandCount;
          state.inFlight = kind;
          await save();
          const timeoutMs = Math.min(remaining(), state.config.limits.commandTimeoutSeconds * 1000);
          const logName = String(seq).padStart(3,'0') + '-check-' + kind;
          const checkStarted=performance.now();
          try {
            result = gate.runtime
              ? await runRuntimeGate({gate,config:state.config.qa,cwd:workspace.worktree,directory:join(directory,'logs',logName+'-qa'),timeoutMs})
              : await runCommand(argv,{cwd:workspace.worktree,env,timeoutMs,log:join(directory,'logs',logName+'.json')});
          } finally {
            if (state.analyticsVersion && kind!=='setup')
              state.verificationMs+=Math.round(performance.now()-checkStarted);
          }
          if (gate.runtime) await atomicJson(join(directory,'logs',logName+'.json'),result);
          state.inFlight = null;
          await save();
          if (tree) await assertSnapshot(workspace, tree);
          if (!tree || gate.runtime || result.code!==75 || result.timedOut || result.interrupted || result.overflow || attempt) break;
          emit('retry.scheduled',{stage:kind,reason:'temporary verification failure'});
          state.retryCount++;
        }
        if (tree && !gate.runtime) assert(![126,127].includes(result.code) && result.code!==75 && result.code!==null && !result.timedOut && !result.interrupted && !result.overflow,
          'Verification infrastructure unavailable or interrupted: '+id+' (check log '+seq+').');
        results.push({ id, scope, tree, seq, argv, ...(key?{inputKey:key}:{}), passed: passed(result), code: result.code, timedOut: result.timedOut, ...(result.runtime ? {runtime:result.runtime} : {}), output: (result.stdout + '\n' + result.stderr).slice(-6000) });
        if (key && passed(result) && key===await gateReceiptKey(gate,tree,workspace.worktree,env,verification)) {
          if (pending) pending.passed[key]=results.at(-1);
          if (reusable) state.gateCache[key]=results.at(-1);
        }
        await save();
        if (!passed(result) && kind!=='baseline') break;
      }
    } catch(error) {
      emit('verification.completed',{stage:kind,status:'Failed',executed:results.filter(r=>!r.reused).length,planned:list.length,outcome:'incomplete'});
      throw error;
    }
    emit('verification.completed',{stage:kind,status:!list.length?'Skipped':results.every(r=>r.passed)?'Completed':'Failed',executed:results.filter(r=>!r.reused).length,planned:list.length,checks:results.map(r=>({id:safeText(r.id),status:r.passed?'Completed':'Failed',reused:!!r.reused})),...(verification?{profile:verification.selectedProfile}:{})});
    for(const result of results) for(const artifact of result.runtime?.artifacts || []) emit('artifact.created',{path:safeText(artifact.path),sha256:artifact.sha256});
    return results;
  }
  async function incident(kind,message,tree,domains,checks = []) {
    const stable = checks.filter(c => !c.passed).map(c => [c.id,c.code,c.timedOut]);
    const fingerprint = createHash('sha256').update(JSON.stringify([kind,stable.length ? stable : message])).digest('hex');
    const repeats = state.incidents.some(i => i.fingerprint === fingerprint && i.tree === tree && (kind.startsWith('final-') || i.taskIndex === state.taskIndex) && !i.resolvedBy);
    if(state.resources) {
      const index=kind.startsWith('final-')?null:state.taskIndex;
      rejectCandidate(state.resources,index,tree);
      const failures=state.incidents.filter(i=>i.fingerprint===fingerprint && (index===null?i.kind.startsWith('final-'):i.taskIndex===index && i.kind.startsWith('task-')) && !i.resolvedBy);
      // Repeated identical blockers across distinct edits indicate diminishing returns.
      if(failures.length>=2) state.resources.stop='Anti-loop: same failure persisted across three attempts; inspect root cause before continuing.';
    }
    const progress=fingerprintOf([state.completed.flatMap(t=>t.evidence.map(e=>e.id)),checks.filter(c=>c.passed).map(c=>c.id)]);
    const stalled=state.incidents.filter(i=>!i.resolvedBy && i.fingerprint===fingerprint && i.progress===progress).length>=2;
    state.incidents.push({progress,kind,message:String(message).slice(0,2000),at:now(),tree,domains,fingerprint,taskIndex:state.taskIndex, repeated:repeats});
    await save();
    assert(!state.resources?.stop,state.resources?.stop);
    assert(!stalled,'Anti-loop: repeated failure without additional passing checks or accepted criteria.');
    assert(!repeats, 'Repeated failure on unchanged candidate; owner investigation required: '+kind);
  }
  function resolveIncidents(commit, review, final = false) {
    for (const i of state.incidents.filter(i => !i.resolvedBy && (final || (i.kind.startsWith('task-') && i.taskIndex === state.taskIndex)))) {
      i.resolvedBy = commit;
      i.learning = review.lesson || 'Root cause/prevention not established; investigate before promoting to project memory.';
      i.resolutionEvidence = review.evidence;
    }
  }
  function recordGates(stage, tree, domains, skipped, checks, verification, skippedReasons = {}, planned = []) {
    const notRun=planned.filter(g=>!checks.some(c=>c.id===g.id)).map(g=>g.id);
    skipped=[...skipped,...notRun];
    skippedReasons={...skippedReasons,...Object.fromEntries(notRun.map(id=>[id,'Not reached after an earlier gate failed.']))};
    state.gateHistory.push({stage,tree,domains,skipped,skippedReasons,checks,...(verification ? {verification} : {})});
    if (verification) state.verification.decisions.push({stage,tree,requiredProfile:verification.requiredProfile,selectedProfile:verification.selectedProfile,maxProfile:verification.maxProfile,risk:verification.risk,reasons:verification.reasons,constraints:verification.constraints,ran:checks.map(c=>c.id),skipped});
  }
  function verificationDecision(paths, domains) {
    const decision = selectVerificationProfile(state.config,{rules:catalog.rules,goal:state.goal,tasks:state.tasks,paths,domains});
    const previous = state.verification.decisions.filter(item=>item.stage!=='baseline').at(-1)?.selectedProfile;
    const profiles = ['targeted','standard','full'];
    if (previous && profiles.indexOf(previous) > profiles.indexOf(decision.selectedProfile)) {
      const retained = profiles[Math.min(profiles.indexOf(previous),profiles.indexOf(decision.maxProfile))];
      if (retained !== decision.selectedProfile) {
        decision.selectedProfile = retained;
        decision.reasons.push(`Verification profile retained at ${retained} after an earlier stage.`);
      }
    }
    return decision;
  }
  const failEvidence = results => compactReceipts(results,{outputChars:Math.min(1500,resources?.outputChars||1500)})
    .filter(r=>!r.passed).map(({id,code,output})=>JSON.stringify({id,code,output})).join('\n');
  const activeWave=()=>state.parallel?.activeWave==null?null:state.parallel.waves[state.parallel.activeWave];
  async function prepareWave(indices) {
    const wave={id:state.parallel.waves.length+1,base:state.expectedHead,status:'preparing',workers:[],startedAt:now()};
    state.parallel.waves.push(wave);
    state.parallel.activeWave=wave.id-1;
    state.phase='parallel-preparing';
    state.inFlight='parallel-prepare';
    await save();
    try {
      await assertBranch(state);
      assert(await clean(state.worktree),'Parallel wave requires a clean integration candidate.');
      const calls=[];
      for(const index of indices) {
        budget();
        const worktree=state.worktree+'-w'+wave.id+'-t'+(index+1);
        const branch=state.branch+'-w'+wave.id+'-t'+(index+1);
        const w={index,worktree,branch,expectedHead:wave.base,status:'preparing'};
        wave.workers.push(w);
        await save();
        await addCandidate(project.root,w);
        await checkCandidateIdentity(project,w);
        const workspace={...w,config:state.config};
        const setup=await commands('worker-setup',state.config.setup,undefined,workspace);
        assert(setup.every(p=>p.passed),'Worker setup failed: '+failEvidence(setup));
        await assertBranch(workspace);
        assert(await clean(worktree),'Worker setup changed tracked or untracked project files.');
        const task=state.tasks[index],domains=classify(task.domains,task.paths);
        calls.push({w,task,params:{goal:state.goal,context:await scopedContext(domains),domains,task,feedback:'',resourceTaskIndex:index}});
        w.status='ready';
        state.inFlight='parallel-prepare';
        await save();
      }
      budget();
      assert(state.agentCalls+calls.length<=state.config.limits.maxAgentCalls,'Parallel call budget exhausted.');
      assert(state.config.limits.maxReportedTokens-(state.budgetTokens ?? state.reportedTokens)>=calls.length*state.config.parallel.tokenReservePerWorker,'Parallel token reservation unavailable.');
      for (const {w,task} of calls) {
        await checkTrackedFiles(w.worktree);
        await admit(w,'developer',task.paths);
      }
      // Reserve all call IDs before dispatch. Only the parent writes run state.
      for(const call of calls) { call.n=++state.agentCalls; call.w.agentCall=call.n; call.w.status='running'; }
      wave.status='running';state.phase='parallel-developing';state.inFlight='parallel-developers';
      await save();
      const settled=await Promise.allSettled(calls.map(c=>invoke('developer',c.params,c.w.worktree,c.n)));
      let error=null, uncertain=false;
      for(const [i,outcome] of settled.entries()) {
        const w=calls[i].w;
        if(outcome.status==='rejected') {state.unknownUsageCalls++; uncertain=true; w.status='unknown'; error ||= 'Worker outcome uncertain: '+String(outcome.reason); continue;}
        const res=outcome.value;
        meter(res);
        w.reportedTokens=res.usage.tokens;
        if(!res.usage.known) {uncertain=true; error ||= 'Worker usage missing; stopping.';}
        if(res.error) error ||= res.error;
        if(res.value?.status==='blocked') error ||= res.value.question;
        w.status=res.error || res.value?.status==='blocked' || !res.usage.known ? 'blocked' : 'implemented';
      }
      if(!uncertain) state.inFlight=null;
      await save();
      for(const outcome of settled) if(outcome.status==='fulfilled') agentReceipt(outcome.value);
      assert(!error,error);
      budget();
      // No worker output is trusted or accepted until all proposals have been inspected.
      for(const {w,task} of calls) {
        const workspace={...w,config:state.config};
        await assertAllowed(workspace);
        w.paths=await changedPaths(w.worktree);
        assertPathScope(task,w.paths);
        await git(w.worktree,'add','-A');
        w.tree=await git(w.worktree,'write-tree');
        await assertSnapshot(workspace,w.tree);
        Object.assign(w,await makePatch(w.worktree,join(directory,'logs','wave-'+wave.id+'-task-'+(w.index+1)+'.patch')));
        w.status='prepared';
      }
      await assertBranch(state);
      if(!await clean(state.worktree)) {
        state.inFlight='parallel-integrity';
        throw new Blocked('Parallel worker modified the integration worktree.');
      }
      wave.status='prepared';
      await save();
    } catch(error) {
      wave.status='rejected';wave.error=String(error.message||error);
      state.parallel.disabled=true;state.parallel.activeWave=null;
      try {
        await assertBranch(state);
        if(!await clean(state.worktree)) state.inFlight='parallel-integrity';
      } catch { state.inFlight='parallel-integrity'; }
      // Preserve the worktrees and uncertain operation marker for inspection.
      await save();
      throw error;
    }
  }
  async function integrateWorker(worker) {
    const workspace={...worker,config:state.config};
    await assertSnapshot(workspace,worker.tree);
    await assertBranch(state);
    assert(await clean(state.worktree),'Integration requires a clean candidate.');
    state.inFlight='parallel-integration';
    await save();
    await applyPatch(state.worktree,worker);
    const paths=await changedPaths(state.worktree);
    assert(paths.length===worker.paths.length && paths.every(p=>worker.paths.includes(p)),'Integrated paths differ from the prepared patch.');
    await assertAllowed(state);
    assertPathScope(state.tasks[worker.index],paths);
    checkpointTree('task',await git(state.worktree,'write-tree'));
    worker.status='applied';
    state.inFlight=null;
    await save();
  }
  async function processTasks() {
    while (state.taskIndex < state.tasks.length) {
      const current = state.tasks[state.taskIndex];
      if(state.parallel && !state.execution.noCommit && !activeWave()) {
        const indices=chooseWave(state);
        if(indices.length) await prepareWave(indices);
      }
      const wave=activeWave(), worker=wave?.workers.find(w=>w.index===state.taskIndex);
      state.phase = 'task:' + current.title;
      await save();
      if(!onEvent) console.log('Task:', current.title);
      while (true) {
        const resumeReview = state.resumeReview?.stage === 'task' ? state.resumeReview : null;
        if (!resumeReview && (state.pending?.stage!=='task' || state.pending.repair)) {
          assert(state.attempt < state.config.limits.maxAttemptsPerTask, 'Repair limit reached for task: ' + current.title);
          await assertAllowed(state);
          state.attempt++;
          if(state.attempt>1 && state.retryCount!==undefined) state.retryCount++;
          await save();
          if(state.attempt>1) emit('retry.scheduled',{attempt:state.attempt,task:state.taskIndex+1});
          const declared = classify(current.domains, await changedPaths(state.worktree));
          if(worker?.status==='prepared' && state.attempt===1) await integrateWorker(worker);
          else {
            if(worker?.status==='prepared') {worker.status='superseded';await save();}
            const implementation = await agent('developer', { goal: state.goal, context: await scopedContext(declared), domains:declared, task: current, feedback: state.feedback });
            await assertAllowed(state);
            if (implementation.status === 'blocked') throw new Blocked(implementation.question);
          }
        }
        const paths = await changedPaths(state.worktree);
        assertPathScope(current,paths);
        // No-op tasks can be legitimate, but still must pass gates and an independent reviewer.
        if (state.pending?.stage==='task') await assertSnapshot(state,state.pending.tree);
        else await git(state.worktree, 'add', '-A');
        const tree = await git(state.worktree, 'write-tree');
        const pending=checkpointTree('task',tree);
        await save();
        checkCandidate(state.taskIndex,tree);
        const domains = classify(current.domains,paths);
        const criteria = criteriaFor(current,state.taskIndex);
        const verification = verificationDecision(paths,domains);
        const selection = await applyImpact(state.worktree,catalog,paths,verification,
          selectGates(state.config,'task',paths,domains,{profile:verification.selectedProfile,adaptive:verification.policy!=='legacy-mandatory'||verification.constraints.length>0}),limits,tree);
        const {gates,skipped} = selection;
        if (resumeReview) assert(resumeReview.tree === tree, 'Saved review tree changed.');
        const checks = resumeReview ? state.gateHistory.at(-1).checks : await commands('task', gates, tree,state,verification);
        if (!resumeReview) recordGates('task',tree,domains,skipped,checks,verification,selection.skippedReasons,gates);
        delete state.resumeReview;
        await assertSnapshot(state, tree);
        if (checks.some(r => !r.passed)) {
          state.feedback = 'Required check failed. Fix root cause without weakening tests. ' + failEvidence(checks);
          pending.repair=true;
          await incident('task-check',state.feedback,tree,domains,checks);
          await save();
          continue;
        }
        assert(!verification.missingGate,verification.blockReason);
        assert(criteria.every(c => c.scope === 'inspection' || checks.some(r => r.passed && r.scope === c.scope)), 'Required verification scope unavailable for task; configure an applicable gate.');
        await assertRuntimeArtifacts(checks);
        assert(!state.incidents.some(i=>i.kind==='task-review' && i.taskIndex===state.taskIndex && i.tree===tree && !i.resolvedBy),
          'Repeated failure on unchanged candidate; review would repeat without progress.');
        const review = savedReview(pending,criteria,checks) || (state.execution.mode==='Direct' ? await directCheck(paths,tree,criteria,checks) : await agent('reviewer', { goal: state.goal, context: await scopedContext(domains), domains, task: current, criteria, checks, feedback:state.feedback }));
        await assertSnapshot(state, tree);
        await assertRuntimeArtifacts(checks);
        if (review.verdict === 'blocked') throw new Blocked(review.findings.join('\n'));
        const rejection = evidenceError(criteria,review,checks);
        if (rejection) {
          state.feedback = 'Independent review rejected the change: ' + rejection;
          delete state.pending;
          await incident('task-review',state.feedback,tree,domains);
          await save();
          continue;
        }
        if (paths.length && !state.execution.noCommit) {
          state.inFlight = 'commit';
          await save();
          await git(state.worktree, 'commit', '-m', (COMMIT_KINDS.includes(current.kind) ? current.kind : 'chore') + ': ' + current.title.replace(/[\r\n]/g, ' ').slice(0, 100));
          const committed = await git(state.worktree, 'rev-parse', 'HEAD');
          assert(await git(state.worktree,'rev-parse','HEAD^{tree}') === tree && await git(state.worktree,'rev-parse','HEAD^') === state.expectedHead && await git(state.worktree,'branch','--show-current') === state.branch, 'Commit differs from reviewed snapshot or parent; inspect manually.');
          state.expectedHead = committed;
          assert(await clean(state.worktree), 'Commit hook changed the worktree; inspect manually.');
          state.inFlight = null;
        }
        if(state.resources) recordAdvisories(state.resources,state.taskIndex,tree,review);
        resolveIncidents(state.expectedHead,review);
        state.presentationFiles=[...new Set([...(state.presentationFiles || []),...paths])];
        state.completed.push({ domains, tree, title: current.title, commit: state.execution.noCommit ? null : state.expectedHead, evidence: review.evidence, noChanges: !paths.length });
        if(worker) {
          worker.status='accepted';worker.acceptedCommit=state.expectedHead;
          if(wave.workers.every(w=>w.status==='accepted')) {
            wave.status='integrated';wave.completedAt=now();state.parallel.activeWave=null;
          }
        }
        delete state.pending;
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
    if (state.execution.noCommit) await assertSnapshot(state,state.completed.at(-1)?.tree);
    else assert(await clean(state.worktree), 'Final gate requires a clean candidate.');
    const baseDiff = await changedPaths(state.worktree, state.base);
    state.presentationFiles=baseDiff;
    assert(!protectedChanges(baseDiff, state.config).length, 'Final branch contains protected changes.');
    const tree = await git(state.worktree, 'write-tree');
    const pending=checkpointTree('final',tree);
    await save();
    checkCandidate(null,tree);
    const domains = classify(state.tasks.flatMap(t => t.domains),baseDiff);
    const verification = verificationDecision(baseDiff,domains);
    const selection = await applyImpact(state.worktree,catalog,baseDiff,verification,
      selectGates(state.config,'final',baseDiff,domains,{profile:verification.selectedProfile,adaptive:verification.policy!=='legacy-mandatory'||verification.constraints.length>0}),limits,tree);
    const {gates,skipped} = selection;
    const resumeReview = state.resumeReview?.stage === 'final' ? state.resumeReview : null;
    if (resumeReview) assert(resumeReview.tree === tree, 'Saved final review tree changed.');
    const checks = resumeReview ? state.gateHistory.at(-1).checks : await commands('final', gates, tree,state,verification);
    if (!resumeReview) recordGates('final',tree,domains,skipped,checks,verification,selection.skippedReasons,gates);
    delete state.resumeReview;
    await assertSnapshot(state, tree);
    if (checks.some(r => !r.passed)) { const message='Final check failed: ' + failEvidence(checks); await incident('final-check',message,tree,domains,checks); return message; }
    assert(!verification.blocked,verification.blockReason);
    const criteria = finalCriteria(state);
    const receipts = [...new Map([...state.gateHistory.filter(h => h.stage === 'task' && h.tree === tree).flatMap(h => h.checks.filter(c => c.passed && !c.runtime)), ...checks].map(c => [c.id,c])).values()];
    assert(criteria.every(c => c.scope === 'inspection' || receipts.some(r => r.passed && r.scope === c.scope)), 'Required verification scope unavailable on final tree; configure an applicable final gate.');
    await assertRuntimeArtifacts(receipts);
    const single=state.completed.length===1 && state.completed[0].tree===tree && !state.completed[0].noChanges;
    if (state.execution.mode!=='Full' && single && (state.execution.mode==='Direct' || checks.every(c=>c.reused))) {
      const evidence=state.completed[0].evidence;
      assert(!evidenceError(criteria,{verdict:'pass',evidence},receipts),'Final evidence does not match the verified task.');
      await assertRuntimeArtifacts(receipts);
      state.finalEvidence=evidence;
      return null;
    }
    const review = savedReview(pending,criteria,receipts) || await agent('reviewer', {
      goal: state.goal, context: await scopedContext(domains), domains, criteria, feedback:[...state.incidents.filter(i=>!i.resolvedBy).map(i=>i.message.slice(-1000)),...(state.feedback?[state.feedback]:[])], final: true,
      task: { baseCommit: state.base, candidateCommit: state.expectedHead, plannedTasks: state.tasks, completed: state.completed, discoveryCandidates:state.supervision?.findings.filter(f=>f.disposition==='in-scope') }, checks:receipts
    });
    await assertSnapshot(state, tree);
    await assertRuntimeArtifacts(receipts);
    if (review.verdict === 'blocked') throw new Blocked(review.findings.join('\n'));
    const rejection = evidenceError(criteria,review,receipts);
    if (rejection) { const message='Final independent review failed: ' + rejection; await incident('final-review',message,tree,domains); return message; }
    if(state.resources) recordAdvisories(state.resources,null,tree,review);
    resolveIncidents(state.expectedHead,review,true);
    state.finalEvidence = review.evidence;
    return null;
  }
  const gateCatalog = () => ({focusedRunners:[...catalog.approved.keys()],detectedTools:catalog.tools.slice(0,8),documentationHints:catalog.hints,legacy:state.config.checks,adaptive:state.config.quality?.gates || [],verification:{policy:state.config.verification?.mode || 'legacy-mandatory',profiles:['targeted','standard','full'],userConstraints:state.verification.constraints,selectionOwner:'orchestrator',selectionRules:'Orchestrator selects and may raise the profile using risk, planned scope, and actual changed paths. Agents cannot lower, relabel, or omit mandatory checks.'},contextByDomain:state.config.quality?.contextByDomain || {}});
  function planningCatalog() {
    const gates=gateCatalog();
    // Planning needs evidence scopes and applicability, not executable commands.
    gates.legacy=Object.fromEntries(Object.entries(gates.legacy).map(([stage,commands])=>[stage,commands.length]));
    gates.adaptive=gates.adaptive.map(({id,scope,stage,profile,paths,domains,runtime})=>
      ({id,scope,stage,profile,paths,domains,runtime:!!runtime}));
    return gates;
  }
  function baselineEvidence() {
    return state.gateHistory.filter(h=>h.stage==='baseline').flatMap(h=>h.checks);
  }
  async function baseline() {
    if (!state.config.qa?.baseline || state.qaBaselineDone) return;
    state.phase='qa-baseline';
    await save();
    await assertBranch(state);
    assert(await clean(state.worktree), 'QA baseline requires a clean candidate.');
    const tree=await git(state.worktree,'write-tree');
    const domains=classify(state.goal.domains || []);
    const verification=verificationDecision([],domains);
    const allRuntime=state.config.quality.gates.filter(g=>g.runtime);
    const profileAware=verification.policy!=='legacy-mandatory'||verification.constraints.length>0;
    const gates=allRuntime.filter(g=>(g.scope!=='browser'||browserTaskRequired(state.goal)) && (!profileAware||profileIncludes(g.profile,verification.selectedProfile)) && !forbidden(g,verification,limits,catalog.scripts));
    const skipped=allRuntime.filter(g=>!gates.includes(g)).map(g=>g.id);
    const checks=await commands('baseline',gates,tree,state,verification);
    await assertSnapshot(state,tree);
    recordGates('baseline',tree,domains,skipped,checks,verification,Object.fromEntries(skipped.map(id=>[id,`Baseline outside requested scope or allowed profile (${verification.selectedProfile}).`])));
    state.qaBaselineDone=true;
    await save();
  }
  async function discover() {
    const sup = state.supervision;
    if (!sup || sup.discoveryDone) return;
    state.phase = 'discovery';
    await save();
    await assertBranch(state);
    assert(await clean(state.worktree), 'Discovery requires a clean candidate.');
    const response = await agent('discovery',{goal:state.goal,context:state.context,domains:['core'],maxFindings:sup.limits.maxFindings,baseline:baselineEvidence()});
    await assertBranch(state);
    assert(await clean(state.worktree), 'Read-only discovery changed the worktree.');
    sup.findings = await verifyFindings(state,response.findings,protectedChanges,budget);
    sup.discoveryDone = true;
    await save();
  }
  async function checkpoint() {
    const sup = state.supervision;
    if (!sup) return false;
    const previous = sup.decisions.at(-1);
    if (!sup.pending && previous?.action === 'finish' && previous.taskCount === state.tasks.length) return false;
    if (sup.replans >= sup.limits.maxReplans) {
      assert(!sup.pending, 'Supervisor decision budget exhausted with unresolved work; owner review required.');
      return false; // Independent final gates still run.
    }
    state.phase = 'supervising';
    sup.pending = true;
    sup.replans++;
    await save();
    await assertBranch(state);
    assert(await clean(state.worktree), 'Supervisor requires a clean candidate.');
    const decision = await agent('supervisor',{goal:state.goal,context:state.context,domains:classify(state.tasks.flatMap(t=>t.domains)),task:{candidateCommit:state.expectedHead,plannedTasks:state.tasks,completed:state.completed,incidents:state.incidents.filter(i=>!i.resolvedBy)},findings:sup.findings.filter(f=>f.disposition!=='out-of-scope'),gateCatalog:gateCatalog(),maxTasks:state.config.limits.maxTasks-state.tasks.length,feedback:state.feedback});
    await assertBranch(state);
    assert(await clean(state.worktree), 'Read-only supervisor changed the worktree.');
    sup.decisions.push({action:decision.action,reason:decision.reason,taskCount:state.tasks.length,commit:state.expectedHead,added:decision.tasks.map(t=>t.title)});
    await save();
    if (decision.action === 'blocked') throw new Blocked(decision.question);
    if (decision.action === 'extend') {
      validateExtension(state,decision.tasks);
      state.tasks.push(...decision.tasks); // append-only: existing criterion IDs never change
    }
    sup.pending = false;
    state.feedback = '';
    await save();
    return decision.action === 'extend';
  }
  async function run() {
    try {
      state.status = 'running';
      state.question = null;
      delete state.blockedAt;
      delete state.workspaceIssue;
      await save();
      started=true;
      emit('run.started',{});
      if (state.recovery) {
        emit('run.resumed',state.recovery);
        delete state.recovery;
      }
      previousPhase=state.phase;
      emit('phase.started',{phase:state.phase.startsWith('task:')?'task':state.phase});
      await checkCandidateIdentity(project,state);
      await assertAllowed(state);
      catalog = await discoverImpact(state.worktree,state.base,state.config,project.root);
      const rulesKey=fingerprintOf(catalog.rules);
      assert(!state.rulesKey || state.rulesKey===rulesKey,'Project rules changed. Revalidate the saved task and policy.');
      state.rulesKey=rulesKey;
      limits = {...limitsFor(state.goal,catalog.rules),browserNeeded:browserTaskRequired(state.goal)};
      const policy = verificationDecision([],classify(state.goal.domains || []));
      state.verification.constraints = policy.constraints;
      if (policy.conflict) {
        recordGates('preflight',null,[],[],[],policy);
        await save();
        throw new Blocked('Conflicting owner verification constraints: full verification is required but prohibited by the maximum profile.');
      }
      if (!state.setupDone) {
        state.phase = 'setup';
        await save();
        const results = await commands('setup', state.config.setup);
        assert(results.every(p => p.passed), 'Setup failed: ' + failEvidence(results));
        assert(await clean(state.worktree), 'Setup changed tracked or untracked project files.');
        state.setupDone = true;
        await save();
      }
      // Verify the future writer before paying for discovery or a read-only plan.
      await checkTrackedFiles(state.worktree);
      await admit(state,'developer');
      if (!state.execution) {
        const route=executionRoute({...state,executionHistory:state.config.adaptation?.enabled===false?[]:executionHistory(priorRuns)},catalog);
        if (route.proof?.focused || route.proof?.gate) {
          const chosen=verificationDecision(route.task.paths,route.task.domains);
          const candidates=route.proof.gate
            ? selectGates(state.config,'task',route.task.paths,route.task.domains,{profile:chosen.selectedProfile,adaptive:!!state.config.verification || chosen.constraints.length>0}).gates.filter(g=>g.id===route.proof.gate)
            : focusedGates(catalog,await affectedTests(state.worktree,catalog,route.task.paths));
          const eligible=candidates.filter(g=>!forbidden(g,chosen,limits,catalog.scripts));
          delete route.proof.gate;
          // Require an existing failing assertion before a test alone can
          // replace independent review. An unrelated green suite proves nothing.
          if (eligible.length===1 && await clean(state.worktree)) {
            const tree=await git(state.worktree,'write-tree');
            const baseline=await commands('baseline',eligible,tree,state,chosen);
            recordGates('baseline',tree,route.task.domains,[],baseline,chosen);
            if (baseline[0]?.code===1 && /AssertionError|ERR_ASSERTION|assertion failed/i.test(baseline[0].output))
              route.proof.gate=eligible[0].id;
          }
          if (!route.proof.gate) {
            route.mode='Standard';
            route.roles.push('reviewer');
            route.reason='No single failing assertion for automatic acceptance';
            delete route.proof;
            delete route.task.paths;
          }
        }
        route.noCommit=normalizeRequirements(state.goal,catalog.rules).noCommit;
        state.execution=route;
        if (route.task) state.tasks=[route.task];
      }
      const execution=state.execution;
      if (execution.mode==='Direct') state.context=await getContext(project.root,state.config.contextFiles,{compact:true});
      selectedSkills=await skillContext(project.root,state.config.skills,'developer',{goal:state.goal,task:execution.task},catalog.skillFiles);
      const first=execution.roles[0];
      const firstRoute=resources?route(resources,{role:first,task:execution.task,goal:state.goal,effort:configuredEffort(state.config),verification:verificationDigest(state.config,state.rulesKey)}):null;
      const firstModel=firstRoute?.model??modelFor(state.config,first);
      execution.strategy='Managed';
      execution.source='separate-provider-cli';
      execution.assignments=execution.roles.map(role=>{
        const selected=resources?route(resources,{role,task:execution.task,goal:state.goal,effort:configuredEffort(state.config),verification:verificationDigest(state.config,state.rulesKey)}):null;
        return {role,specializations:role==='developer'?specializeTask(execution.task,state.goal):[],
          model:selected?.model??modelFor(state.config,role)??null,skills:role==='developer'?selectedSkills.skills.map(s=>s.id):[],
          ...(selected?.adaptation?{adaptation:selected.adaptation}:{})};
      });
      const choice={strategy:execution.strategy,source:execution.source,mode:execution.mode,
        reason:execution.reason,roles:execution.assignments.map(x=>x.role+(x.specializations.length?' ['+x.specializations.join(', ')+']':'')).join(', '),
        assignments:execution.assignments,assignmentText:execution.assignments.map(x=>[x.role,x.specializations.join('+'),x.model||'provider default',x.skills.join('+')].filter(Boolean).join(':')).join('; '),model:firstModel?safeText(firstModel):'provider default',
        adaptation:execution.assignments.find(x=>x.role===first)?.adaptation??null,
        adaptationText:firstRoute?.adaptation?((firstRoute.adaptation.applied?'Model evidence applied: ':'Model evidence kept baseline: ')+firstRoute.adaptation.reason):'Model selection follows owner configuration',
        skills:selectedSkills.skills.map(s=>s.id).join(', ') || 'none',dependencies:execution.parallelPlan?'topological + disjoint path scopes':'sequential unless a proven independent wave is available',
        policy:policy.policy,profile:verificationDecision([],execution.task?.domains||[]).selectedProfile};
      execution.selectedSkills=selectedSkills.skills.map(s=>s.id);
      if (onEvent) emit('execution.selected',choice);
      else console.log('Agent Orchestrator · '+[choice.strategy,choice.source,choice.mode,choice.reason,choice.assignmentText,choice.dependencies,choice.policy,choice.profile].join(' · '));
      await save();
      await baseline();
      await discover();
      if (!state.tasks.length) {
        state.phase = 'planning';
        await save();
        const plan = state.pendingPlan || await agent(state.execution.parallelPlan?'parallelPlanner':'planner', { goal: state.goal, context: state.context, domains:['core'], gateCatalog:planningCatalog(), findings:state.supervision?.findings.filter(f=>f.disposition!=='out-of-scope'), baseline:baselineEvidence(), maxTasks: state.config.limits.maxTasks, feedback: state.feedback });
        await assertBranch(state);
        assert(await clean(state.worktree), 'Read-only planner changed the worktree.');
        if (plan.status === 'blocked') throw new Blocked(plan.question);
        delete state.pendingPlan;
        if (state.parallel && plan.tasks.length>state.config.limits.maxTasks &&
            plan.tasks.every(t=>isDeepStrictEqual(t,plan.tasks[0]) && !t.dependsOn.length)) {
          // Collapse a redundant graph only when the original goal independently
          // qualifies for exact mechanical verification, with identical scope.
          const local=executionRoute({...state,parallel:null},catalog);
          const first=plan.tasks[0];
          if (local.mode==='Direct' && (local.proof.replace || local.proof.property) &&
              isDeepStrictEqual(first.paths,local.task.paths) && !first.goalCriteria.length &&
              isDeepStrictEqual(first.acceptance,local.task.acceptance) &&
              first.domains.every(d=>local.task.domains.includes(d))) {
            state.parallel.disabled=true;
            state.execution={...local,noCommit:state.execution.noCommit,selectedSkills:state.execution.selectedSkills,
              fallback:'Duplicate parallel tasks exceed the task cap'};
            plan.tasks=[local.task];
            emit('execution.fallback',{mode:'Direct',reason:state.execution.fallback});
          }
        }
        assert(plan.tasks.length <= state.config.limits.maxTasks, 'Plan exceeds configured task cap; narrow the goal.');
        const covered = new Set(plan.tasks.flatMap(t => t.goalCriteria));
        assert([...covered].every(i => i <= state.goal.acceptance.length) && state.goal.acceptance.every((_,i) => covered.has(i+1)), 'Plan does not cover every owner acceptance criterion; revise plan.');
        state.tasks = plan.tasks;
        state.feedback = '';
        await save();
      }
      while (true) {
        await processTasks();
        if (await checkpoint()) continue;
        const failure = await finalGate();
        delete state.pending;
        if (!failure) break;
        assert(state.execution.mode!=='Direct',failure);
        assert(state.tasks.length < state.config.limits.maxTasks, failure + '\nTask budget exhausted.');
        state.tasks.push({ title: 'Repair final acceptance failure ' + (state.tasks.length + 1), description: failure, kind: 'fix', domains: classify(state.tasks.flatMap(t => t.domains)), goalCriteria:[], acceptance: [{description:'Resolve the reported failure without weakening checks or changing unrelated behavior.',scope:'inspection'}] });
        state.feedback = failure;
        if(state.retryCount!==undefined) state.retryCount++;
        await save();
        emit('retry.scheduled',{stage:'final'});
      }
      state.status = 'ready';
      state.phase = 'complete';
      state.completedAt = now();
      await save();
      emit('run.completed',{});
    } catch (error) {
      state.status = 'blocked';
      state.question = error instanceof Error ? error.message : String(error);
      if (error instanceof WorkspaceError) state.workspaceIssue = error.hint;
      if (state.analyticsVersion) state.blockCount++;
      state.blockedAt=now();
      await save();
      emit('approval.required',{reason:state.inFlight?'uncertain-operation':'inspect-private-report'});
      emit('run.blocked',{});
    }
    return state;
  }
  return { run, save };
}

export async function startRun(project, explicitGoal, preferences = {}, {supervise = false, onEvent, disableSkills=false} = {}) {
  const release = await acquireLock(project);
  try {
    const location = await inspectWorkspace(project.root, process.env, {locked:true});
    const config = applyPreferences(validateConfig(await readJson(join(project.root, '.autodev', 'config.json'))), preferences);
    if(disableSkills) config.skills=false;
    const goal = await selectGoal(project, explicitGoal);
    if (browserTaskRequired(goal) && !configuredBrowserCoverage(config).configured) {
      throw new Error('Browser preflight blocked before agent calls: this UI/browser goal needs an owner-approved runtime gate covering desktop and mobile. Run `autodev setup --preview`, review the detected commands, then `autodev setup --apply` and commit .autodev/config.json. If no safe gate is discoverable, configure an owner-approved runtime gate first.');
    }
    const context = await getContext(project.root, config.contextFiles, {compact:config.verification?.mode === 'targeted' || selectVerificationProfile(config,{goal}).selectedProfile === 'targeted'});
    const base = await git(project.root, 'rev-parse', 'HEAD');
    const id = new Date().toISOString().replace(/[^0-9]/g, '').slice(0,14) + '-' + randomUUID().slice(0,8);
    const directory = runDir(project, id);
    await mkdir(directory, {mode:0o700});
    const worktree = await createCandidateRoot(location,id);
    const branch = 'autodev/' + id;
    await addCandidate(project.root,{worktree,branch,expectedHead:base});
    const state = {
      version: 2, id, goal, config, context, base, expectedHead: base, worktree, branch,
      workspace: {root:project.root, parent:location.base},
      createdAt: now(), deadlineAt: new Date(Date.now() + config.limits.maxMinutes * 60_000).toISOString(),
      analyticsVersion:1, verificationMs:0, blockCount:0,
      retryCount:0, presentationFiles:[], status: 'running', phase: 'setup', setupDone: false, tasks: [], completed: [], taskIndex: 0, attempt: 0, agentCalls: 0, reportedTokens: 0, unknownUsageCalls: 0, commandCount: 0, inFlight: null, feedback: '', question: null, incidents: [], gateHistory: [], gateCache: {}
    };
    state.verification={constraints:parseVerificationConstraints(normalizeRequirements(goal).source).constraints,decisions:[]};
    const adaptationEnabled=config.adaptation?.enabled!==false;
    const priorRuns=adaptationEnabled||config.resources?await listRuns(project):[];
    if(config.resources) state.resources=createResourceState(priorRuns,resourceConfig(config.resources));
    if (config.parallel) state.parallel={waves:[],activeWave:null,disabled:false};
    if (supervise) state.supervision = {limits:supervisionConfig(config.supervision),discoveryDone:false,findings:[],decisions:[],replans:0,pending:false};
    const s = session(project, state, onEvent, adaptationEnabled?priorRuns:[]);
    await s.save();
    return await s.run();
  } finally { await release(); }
}
// A correction belongs to the owner checkout. Never copy a changed config
// into the candidate or silently replace its provider, limits or permissions.
async function reconcilePolicy(project,state) {
  const root=project.root;
  assert(await clean(root),'Owner checkout changed. Commit only the approved verification correction before resume.');
  const head=await git(root,'rev-parse','HEAD');
  const previous=state.policyHead || state.base;
  if (head===previous) return false;
  const paths=await git(root,'diff','--no-renames','--name-only',previous,head);
  assert(paths==='.autodev/config.json' && await git(root,'merge-base',previous,head)===previous,
    'Owner source or policy changed outside verification. Revalidate the candidate before continuing.');
  const read=async ref=>validateConfig(JSON.parse(await git(root,'show',ref+':.autodev/config.json')));
  const before=await read(previous), after=await read(head);
  const invariant=c=>({...c,checks:null,quality:{...c.quality,gates:null}});
  assert(isDeepStrictEqual(invariant(before),invariant(after)), 'Incompatible provider, budget, setup or safety policy change.');
  const gates=c=>c.quality?.gates || [];
  const taskPolicy=c=>[c.checks.task,gates(c).filter(g=>g.stage!=='final')];
  assert(!state.completed.length || isDeepStrictEqual(taskPolicy(before),taskPolicy(after)),
    'Task gates changed after acceptance. Revalidate completed tasks before continuing.');
  for (const stage of ['task','final']) assert(after.checks[stage].length>=before.checks[stage].length,'Required checks cannot be removed on resume.');
  for (const g of gates(before)) {
    const next=gates(after).find(n=>n.id===g.id);
    assert(next && isDeepStrictEqual({...g,argv:next.argv},next),'Cannot remove or rescope an existing gate during recovery.');
  }
  assert(isDeepStrictEqual(gates(before).filter(g=>g.runtime),gates(after).filter(g=>g.runtime)),
    'Runtime environment changed. Fresh evidence required.');
  state.config=validateConfig({...state.config,checks:after.checks,quality:after.quality});
  state.policyHead=head;
  // A corrected task command needs a new receipt on the existing implementation.
  if (state.pending?.repair && !isDeepStrictEqual(taskPolicy(before),taskPolicy(after))) delete state.pending.repair;
  delete state.resumeReview;
  return true;
}

export async function resumeRun(project, id, answer, {onEvent} = {}) {
  const release = await acquireLock(project);
  try {
    const state = await readJson(join(runDir(project, id), 'state.json'));
    assert(state.version === 2, 'Older run state cannot be resumed safely; start a new run from a validated commit.');
    state.verification ??= {constraints:parseVerificationConstraints(normalizeRequirements(state.goal).source).constraints,decisions:[]};
    assert(state.status !== 'ready', 'Run already accepted.');
    assert(!state.resources?.stop,state.resources?.stop);
    assert(typeof answer === 'string' && answer.trim(), 'Resume requires explicit owner guidance using --answer.');
    if (state.workspace && state.workspace.root !== project.root) {
      throw new WorkspaceError('Run belongs to another checkout','Resume from the original project root.');
    }
    assert(state.id === id && state.branch === 'autodev/'+id, 'Saved candidate identity differs from run ID. Inspect the original checkout.');
    const canonical = await checkCandidateIdentity(project,state);
    const corrected=await reconcilePolicy(project,state);
    if (state.unknownUsageCalls === 1 && ['planner','developer','reviewer'].includes(state.agentUsage?.at(-1)?.role)) {
      const directory = runDir(project,id);
      const role = state.agentUsage.at(-1).role;
      const log = join(directory,'logs',String(state.agentCalls).padStart(3,'0')+'-'+role);
      let denial, pausedAt;
      try {
        const receipt = await readJson(join(log,'events.json'));
        const invocation = await readJson(join(log,'invocation.json'));
        const plannerCall = state.agentUsage.findLast(c=>c.role==='planner' || c.role==='parallelPlanner');
        const plan = role === 'planner' ? null : !plannerCall && state.execution?.task ? {status:'ready',tasks:[state.execution.task]} : await readJson(join(directory,'logs',String(plannerCall.n).padStart(3,'0')+'-'+plannerCall.role,'response.json'));
        denial = recoverableProviderPause(state,receipt,plan,invocation);
        pausedAt = (await stat(join(log,'events.json'))).mtimeMs;
      } catch { /* Missing evidence does not authorize a retry. */ }
      if (denial) {
        await assertBranch(state);
        if (denial.reviewStage) await assertSnapshot(state,denial.tree);
        else assert(await clean(state.worktree), 'Rate-limited workspace changed; inspect before resuming.');
        assert(await git(project.root,'rev-parse','HEAD') === state.base, 'Base commit changed; saved plan requires revalidation.');
        const baseConfig = await git(project.root,'show',state.base+':.autodev/config.json');
        assert(isDeepStrictEqual(state.config,JSON.parse(baseConfig)), 'Saved effective configuration differs from base; owner review required.');
        assert(await git(project.root,'diff','--name-only','HEAD','--','.autodev','AGENTS.md') === '', 'Owner configuration or rules changed; saved plan requires revalidation.');
        assert(await git(state.worktree,'show','HEAD:.autodev/config.json') === baseConfig, 'Candidate configuration changed; saved plan requires revalidation.');
        const remaining = Date.parse(state.deadlineAt)-pausedAt;
        assert(remaining > 0, 'Run time budget exhausted before provider denial.');
        state.deadlineAt = new Date(Date.now()+remaining).toISOString();
        state.unknownUsageCalls--;
        if (denial.role === 'developer') state.attempt--;
        if (denial.reviewStage) state.resumeReview = {stage:denial.reviewStage,tree:denial.tree};
        (state.providerPauses ??= []).push({call:state.agentCalls,role:denial.role,pausedAt:new Date(pausedAt).toISOString(),resumedAt:now(),message:denial.message});
        state.agentUsage.at(-1).admissionDenied = true;
      }
    }
    assert(!state.unknownUsageCalls, 'Prior agent usage is unknown; inspect and start a new metered run from a validated commit.');
    assert(!state.parallel || state.parallel.activeWave==null || state.parallel.waves[state.parallel.activeWave]?.status==='prepared','Incomplete parallel wave; inspect retained worktrees and start a new run.');
    assert(!state.inFlight, 'Previous command outcome is uncertain; inspect worktree and logs. Start a new run from a validated commit if needed.');
    assert(typeof answer === 'string' && answer.trim(), 'Resume requires explicit owner guidance using --answer.');
    state.worktree = canonical;
    // A previously staged, verified snapshot may be resumed. Never fold fresh
    // user edits into a repair or overwrite them with a developer dispatch.
    const savedTree=state.pending?.tree || state.partialTree;
    if (state.pending) assert(state.pending.key===fingerprintOf([state.pending.stage,state.taskIndex,state.expectedHead,state.tasks,state.pending.tree]),
      'Checkpoint scope changed. Inspect the saved plan and candidate before resuming.');
    if (savedTree) await assertSnapshot(state,savedTree);
    else if (!await clean(canonical)) {
      const gate = state.gateHistory.at(-1);
      if (!gate?.tree || gate.stage !== 'task') {
        throw new WorkspaceError('Unverified candidate edits', 'Inspect and preserve the changes before resuming.');
      }
      await assertSnapshot(state,gate.tree);
    }
    if(state.parallel?.activeWave!=null) {
      // New owner guidance may invalidate already-prepared proposals. Preserve
      // their worktrees but do not integrate a stale patch after an interruption.
      const wave=state.parallel.waves[state.parallel.activeWave];
      wave.status='abandoned';
      wave.error='Owner resumed run; unaccepted worker proposals superseded by sequential work.';
      state.parallel.activeWave=null;
      state.parallel.disabled=true;
    }
    const s = session(project, state, onEvent);
    const reason=corrected?'verification policy corrected':state.partialTree?'partial edits preserved':state.pending?'candidate snapshot retained':'resume from saved plan or decision';
    const recovery={reason,stage:state.pending?.stage || state.phase.split(':')[0],taskIndex:state.taskIndex,call:state.agentCalls};
    (state.recoveries??=[]).push(recovery);
    const feedback=(state.feedback || '').split('\nOwner guidance: ')[0];
    state.feedback=[feedback.startsWith('Owner guidance: ')?'':feedback.slice(-1500),'Owner guidance: '+answer.trim()].filter(Boolean).join('\n');
    if (state.partialTree) state.feedback+='\nContinue from retained partial edits. Inspect git diff HEAD before editing.';
    state.recovery=recovery;
    // Never reset cumulative call/token/time/attempt limits silently.
    await s.save();
    return await s.run();
  } finally { await release(); }
}
