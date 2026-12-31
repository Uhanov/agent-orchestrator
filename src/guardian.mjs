import {createHash} from 'node:crypto';
import {registry,resolveCapability,codexRegistry} from './capabilities.mjs';
import {taskLevel,softEstimate} from './resources.mjs';

const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0,32);
const inc=(g,key,n=1)=>{g[key]=(g[key]??0)+n;};
const reader=codexRegistry(null,null);
const owned=registry({surface:'managed-dispatch'},{budget:{control:'supported'}});
export function guardianMode(report,authorized=false) {
  return authorized && report?.scope.surface==='managed-dispatch' &&
    resolveCapability(report,'budget',{required:true,operation:'control'})==='Native'?'Active':'Passive';
}

// Own dispatch only. The engine retains the existing checks and checkpoints.
export function admission(s,remaining,report=owned) {
  if(guardianMode(report,s.status==='running' && !!s.config?.limits)!=='Active')
    return 'Managed dispatch not authorized or unsupported.';
  if(s.unknownUsageCalls>0) return 'Prior agent usage is unknown. Reconcile before dispatch.';
  if(s.resources?.stop) return s.resources.stop;
  if(!(remaining>0)) return 'Run time budget exhausted.';
  if(!((s.budgetTokens??s.reportedTokens)<s.config.limits.maxReportedTokens)) return 'Reported token budget reached.';
  return null;
}

function status(progress,reason,action,level='Normal') {
  return {progress,reason,action,level};
}
function assess(g,now) {
  if(g.blocked) return status('blocked',g.timeout?'agent timeout':'confirmed block','Inspect the saved checkpoint before resuming','Critical');
  if(g.limit) return status('budget reached','explicit limit reached','Review the owner budget','Critical');
  if(g.scope) return status('scope conflict','outside declared scope','Check the approved paths','Warning');
  if(g.repeat) return status('repeating',g.repeat,'Reuse evidence or change the failing input','Warning');
  if(g.risk) return status('budget risk',g.risk,'Review remaining scope and usage','Warning');
  if(g.finished) return status(g.finished,null,null);
  if(g.possibleRepeat) return status('possible repeat','same tree and command, inputs unconfirmed','Compare check inputs','Notice');
  if(g.burn>=softEstimate('high') && g.repetitions && now-(g.progressAt??g.start)>=60000) g.stalled=true;
  if(g.pending && Object.keys(g.pending).length) {
    if(g.lastFailed && g.lastActivity!=null && now-g.lastActivity>=60000)
      return status('possible hang','tool pending after errors','Inspect tool status before retrying','Notice');
    return status('waiting for tool',null,null);
  }
  if(g.burn>=softEstimate('critical') && g.progressAt!=null && now-g.progressAt>=60000 && !g.repetitions)
    return status('no observed progress','high usage since last result','Check context growth','Notice');
  if(g.large) return status('context growth','large tool result','Read a targeted excerpt','Notice');
  if(g.stalled || (g.start!=null && now-(g.progressAt??g.start)>=60000 && g.lastActivity!=null && g.lastActivity> (g.progressAt??g.start)))
    return status('no observed progress',g.stalled?'usage growing without new results':'no new evidence','Check the host for ongoing work','Notice');
  if(g.progressAt!=null && now-g.progressAt>=60000) return status('unknown',null,null);
  if(g.progressAt!=null) return status(g.start!=null && now-g.start>=60000?'long productive':'productive',null,null);
  return status('unknown',null,null);
}

// Retain fingerprints only. A changed result, revision or environment breaks a streak.
export function action(g,{command,result,failed=false,revision,environment,check=false,read=false,at}) {
  const size=Buffer.byteLength(result);
  inc(g,'tools');inc(g,'contextBytes',size);
  g.lastFailed=failed;
  if(failed) inc(g,'errors');
  g.large=size>=65536;
  g.lastActivity=at;
  const key=digest([command,revision,environment]);
  const signature=digest([result,failed]);
  const recent=g.recent??={};
  const count=recent[key]?.signature===signature?recent[key].count+1:1;
  if(!recent[key] && Object.keys(recent).length>=64) delete recent[Object.keys(recent)[0]];
  recent[key]={signature,count};
  g.repeat=null;
  if(count>1) {
    inc(g,'repetitions');
    if(read) inc(g,'rereads');
    if(check && !failed) inc(g,'rechecks');
    if(size>=65536) inc(g,'repeatedBytes',size);
    if(count>=3 || check || failed || g.large)
      g.repeat=failed?'repeated failure':check?'repeated passing check':read?'repeated read':'repeated command and result';
  } else if(!failed) {
    g.progressAt=at;g.stalled=false;g.burn=0;
  }
}

export function telemetry(a,e) {
  const p=e.payload||{},type=p.type;
  const at=Number.isFinite(Date.parse(e.timestamp))?Date.parse(e.timestamp):null;
  const g=a.guard??={};
  const call=p.call_id && digest(p.call_id);
  if(type==='patch_apply_end' && p.success) {
    g.recent={};g.repeat=null;g.stalled=false;g.burn=0;g.progressAt=at;g.lastFailed=false;g.large=false;
    return;
  }
  if(type==='collab_agent_spawn_end' && p.new_thread_id) {
    const key=digest(['child',p.new_thread_id]);
    if(!a.seen[key]) {a.seen[key]=true;inc(g,'children');}
    return;
  }
  if(!call || a.seen[call]) return;
  if(['custom_tool_call','function_call','exec_command_begin','mcp_tool_call_begin'].includes(type)) {
    if(g.pending?.[call]) return;
    const cmd=JSON.stringify(p.command??p.input??p.arguments??p.name);
    if(!cmd) return;
    const pending=g.pending??={};
    pending[call]={key:digest([p.name,cmd,p.cwd,p.env,p.revision]),read:/\b(cat|head|tail|sed|read_file|readFile)\b/.test(cmd),
      check:/\b(npm test|node --test|pytest|vitest|npm run check)\b/.test(cmd),edit:p.name==='apply_patch'};
    g.lastActivity=at;
    return;
  }
  if(!['custom_tool_call_output','function_call_output','exec_command_end','mcp_tool_call_end'].includes(type)) return;
  const meta=g.pending?.[call];
  if(g.pending) delete g.pending[call];
  a.seen[call]=true;
  const result=p.aggregated_output??p.output??p.result;
  if(result==null) return;
  const text=typeof result==='string'?result:JSON.stringify(result);
  const failed=p.exit_code!=null?p.exit_code!==0:p.status==='failed'||!!p.error||/Process exited with code [1-9]/.test(text);
  if(meta?.check) inc(g,"checks");
  if(meta?.edit && !failed) g.recent={};
  action(g,{command:meta?.key??p.command??call,result:text,failed,at,read:meta?.read,
    check:meta?.check && (p.exit_code===0 || /Process exited with code 0/.test(text))});
  if(g.repeat && g.repeat!==g.lastWarning) inc(g,'warnings');
  g.lastWarning=g.repeat;
}

export function passiveSummary(a,now) {
  const g={...a?.guard};
  const end=g.end??now??g.lastActivity;
  const durationMs=g.start!=null && end!=null && end>=g.start?end-g.start:null;
  return {...assess(g,end),mode:guardianMode(reader),durationMs,turn:g.turn??null,
    idleMs:!g.finished && end!=null && g.progressAt!=null && end>=g.progressAt?end-g.progressAt:null,
    tokensPerSecond:durationMs && g.raw!=null?Math.round(g.raw*1000/durationMs):null,
    input:g.input??null,cached:g.cached??null,output:g.output??null,
    uncached:g.input!=null && g.cached!=null?g.input-g.cached:null,
    raw:g.raw??null,weighted:null,money:null,remaining:null,calls:null,retries:null,
    ...Object.fromEntries(['tools','errors','rereads','rechecks','repetitions','children','contextBytes','repeatedBytes'].map(k=>[k,g[k]??null])),
    verified:null,accepted:null};
}

export function managedSummary(s) {
  const calls=(s.agentUsage||[]).filter(c=>!c.admissionDenied);
  const limits=s.config?.limits;
  const known=s.unknownUsageCalls===0 && !s.inFlight && calls.every(c=>c.known);
  const weighted=known?s.budgetTokens??s.reportedTokens:null;
  const remaining=weighted!=null && limits?Math.max(0,limits.maxReportedTokens-weighted):null;
  const g={blocked:s.status==='blocked',timeout:calls.some(c=>c.timedOut),limit:remaining===0||!!s.resources?.stop,
    scope:s.supervision?.findings?.some(f=>f.disposition==='out-of-scope')};
  for(const c of calls) {
    for(const k of ['errors','rereads','rechecks','repetitions','contextBytes','repeatedBytes'])
      if(Number.isSafeInteger(c.commandStats?.[k])) inc(g,k,c.commandStats[k]);
    if(c.commandStats?.repeat) g.repeat='repeated tool action';
  }
  if(s.incidents?.some(i=>i.repeated && !i.resolvedBy)) g.repeat='repeated unresolved failure';
  if(s.retryCount>1 && s.attempt>=limits?.maxAttemptsPerTask) g.risk='repair attempts exhausted';
  const level=taskLevel(s.tasks?.[s.taskIndex]??s.goal);
  const estimate=softEstimate(level,s.config?.resources);
  if(known && s.reportedTokens>=estimate && s.retryCount>0 && !s.completed?.length && !s.pending?.review)
    g.risk='retries above soft estimate without accepted milestone';
  const peak=calls.find(c=>c.known && c.reportedTokens>estimate && c.role==='planner');
  if(peak) g.risk='planner exceeded soft estimate';
  if(s.resources?.alerts?.length || (remaining!=null && remaining<=limits.maxReportedTokens*0.2)) g.risk='resource warning';
  const passed=new Set();
  for(const h of s.gateHistory||[]) for(const c of h.checks||[]) {
    if(c.reused || !c.passed || !h.tree) continue;
    const key=digest([h.tree,c.id,c.argv,c.inputKey]);
    if(passed.has(key)) {
      if(c.inputKey) inc(g,'rechecks');
      else g.possibleRepeat=true;
    }
    passed.add(key);
  }
  if(g.rechecks) g.repeat='repeated passing check';
  if(s.resources?.stop?.includes('Anti-loop')) g.repeat='repeated rejected candidate';
  const verified=s.status==='ready' && !!s.finalEvidence?.length && !s.inFlight &&
    s.gateHistory?.at(-1)?.stage==='final' && s.gateHistory.at(-1).checks.every(c=>c.passed);
  const attempts=s.incidents?.filter(i=>!i.resolvedBy)??[];
  if(attempts.length>=3 && attempts.slice(-3).every(i=>i.fingerprint && i.fingerprint===attempts.at(-1).fingerprint && i.progress===attempts.at(-1).progress))
    g.repeat='same failure without additional evidence';
  if(verified) g.finished='technically complete';
  else if(s.status==='running' && (s.completed?.length || s.pending?.review || passed.size)) g.finished='productive';
  const elapsedMs=Date.parse(s.completedAt??s.blockedAt)-Date.parse(s.createdAt);
  const elapsed=calls.reduce((sum,c)=>sum+c.elapsedMs,0);
  const raw=known?s.reportedTokens??null:null;
  return {...assess(g),mode:guardianMode(owned,s.status==='running' && !!limits),
    durationMs:Number.isFinite(elapsedMs)?elapsedMs:null,
    raw,weighted,remaining,money:null,verified:verified||null,accepted:null,
    enough:verified && known && !g.limit && !g.scope && !s.incidents?.some(i=>!i.resolvedBy)?true:null,
    lowReturn:g.repeat || g.scope || (verified && s.resources?.advisories?.length)?true:null,
    possibleRepeat:g.possibleRepeat??null, calls:s.agentCalls??null,retries:s.retryCount??null,rechecks:g.rechecks??null,
    errors:g.errors??null,rereads:g.rereads??null,repetitions:g.repetitions??null,
    contextBytes:g.contextBytes??null,repeatedBytes:g.repeatedBytes??null,
    tools:calls.length && calls.every(c=>Number.isInteger(c.toolCalls))?calls.reduce((n,c)=>n+c.toolCalls,0):null,
    tokensPerAgentSecond:elapsed>0 && raw!=null?Math.round(raw*1000/elapsed):null,
    plannerRisk:peak?.reportedTokens??null,timeout:g.timeout||null};
}

// Feed managed command completions through the same fingerprint reducer
// while the provider adapter is already decoding its terminal receipt.
export function commandObserver() {
  const a={seen:{},guard:{}};
  return {
    consume(event) {
      const item=event.item;
      if(event.type!=='item.completed' || !item?.id) return;
      if(item.type==='file_change') {
        a.guard.recent={};
        return;
      }
      if(item.type!=='command_execution') return;
      const call_id=item.id;
      telemetry(a,{payload:{type:'exec_command_begin',call_id,command:item.command}});
      telemetry(a,{payload:{...item,type:'exec_command_end',call_id}});
    },
    summary() {
      const {errors,rereads,rechecks,repetitions,contextBytes,repeatedBytes,repeat}=a.guard;
      return {errors,rereads,rechecks,repetitions,contextBytes,repeatedBytes,repeat};
    }
  };
}
