import {savingsAnalytics} from './savings.mjs';
import {effortFor,adapterCapabilities} from './providers.mjs';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readdir,readFile,stat,mkdir,realpath,open,unlink} from 'node:fs/promises';
import {basename,dirname,join,resolve,sep} from 'node:path';
import {homedir} from 'node:os';
import * as zlib from 'node:zlib';
import {git} from './process.mjs';
import {atomicJson} from './project.mjs';
import {usageTotals,codexUsage} from './tokenUsage.mjs';
import {commandObserver,managedSummary,passiveSummary,telemetry} from './guardian.mjs';
import {formatGuardian,blockerCategory} from './presentation.mjs';
import {taskLevel} from './resources.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const valid=x=>Number.isSafeInteger(x)&&x>=0;
const id=x=>typeof x==='string' && /^[a-zA-Z0-9._-]{1,100}$/.test(x) && !/^(sk-|ghp_|github_pat_|AKIA|bearer)/i.test(x)?x:null;
const modelId=value=>typeof value==='string'&&value.length<=160&&value.split(/[/:]/).every(id)?value:null;
const unique=a=>[...new Set(a.filter(Boolean))];
const sum=a=>a.length && a.every(valid)?a.reduce((x,y)=>x+y,0):null;
const fields=['input','cached','output','total','durationMs','verificationMs','calls','toolCalls','promptBytes','cpuMs','rssBytes','stateWrites','stateBytesWritten','warnings','errors','followups','retries','blocks','recoveries','passed','failed','reused'];
const single=a=>a.includes(null)?null:a.length===1?a[0]:a.length?'mixed':null;
const empty=()=>Object.fromEntries(fields.map(k=>[k,null]));
const date=x=>typeof x==='string' && Number.isFinite(Date.parse(x))?new Date(x).toISOString():null;
const tokens=r=>({...r,uncached:valid(r.input)&&valid(r.cached)&&r.cached<=r.input?r.input-r.cached:null});

export function runMetrics(s,project) {
  const calls=(s.agentUsage||[]).filter(c=>!c.admissionDenied);
  const known=s.unknownUsageCalls===0 && !s.inFlight && valid(s.reportedTokens) && calls.every(c=>c.known);
  const receipts=calls.map(c=>({role:id(c.role),durationMs:c.elapsedMs??null,
    total:c.known?c.reportedTokens??sum([c.inputTokens,c.outputTokens]):null,
    input:c.known?c.inputTokens??null:null,cached:c.known?c.cachedInputTokens??null:null,
    output:c.known?c.outputTokens??null:null}));
  const complete=known && s.agentUsage?.length===s.agentCalls;
  const end=date(s.completedAt||s.blockedAt), start=date(s.createdAt);
  const checks=s.gateHistory?.filter(h=>h.stage!=='baseline').flatMap(h=>h.checks);
  const recoveries=s.recoveries?.length ?? (s.analyticsVersion?0:null);
  const levels=['low','medium','high','critical'];
  const task=s.execution?.task ?? (s.tasks?.length===1?s.tasks[0]:null);
  const risks=(s.tasks?.length?s.tasks:[task].filter(Boolean)).map(t=>taskLevel(t));
  const effort=id(effortFor(s.config));
  const guardian=managedSummary(s);
  const promptBytes=calls.length&&calls.every(c=>valid(c.promptBytes))?sum(calls.map(c=>c.promptBytes)):s.agentCalls===0?0:null;
  const strategy=s.execution?.source==='native'?'Native':s.execution?.mode?'Managed '+s.execution.mode:null;
  const parallelWaves=s.parallel?.waves?.filter(w=>w.status==='integrated'&&w.workers?.length>1).length??null;
  return tokens({...empty(),project,guardian,provider:s.config?adapterCapabilities(s.config).name:null,source:'orchestrator',session:id(s.id),task:s.goal?.id?hash(s.goal.id):null,
    mode:['Direct','Standard','Full'].includes(s.execution?.mode)?s.execution.mode:null,
    strategy,parallelism:parallelWaves==null?(s.parallel?'configured-unused':'sequential'):parallelWaves?'parallel':'sequential',
    routeReason:s.execution?.reason??null,adaptation:s.execution?.adaptation??null,
    modelAdaptation:s.execution?.assignments?.find(a=>a.role==='developer')?.adaptation??null,
    roles:s.execution?unique(calls.map(c=>id(c.role))):null,
    kind:task?.kind??null,domains:task?.domains?unique(task.domains.map(id)):null,
    complexity:levels.findLast(l=>risks.includes(l))??null,start,
    model:single([...new Set(calls.map(c=>modelId(c.model??s.resources?.calls?.find(x=>x.n===c.n)?.model)))]),effort:single([...new Set(calls.map(c=>id(c.effort)??effort))]),
    receipts,knownTokens:sum(receipts.map(c=>c.total).filter(valid))??(known?s.reportedTokens:null),
    ...(complete?usageTotals(calls):{}),total:known?s.reportedTokens:null,
    calls:s.agentUsage?.length===s.agentCalls?calls.length:s.agentCalls??null,followups:recoveries,recoveries,blocks:s.blockCount??(s.status==='blocked' && s.recoveries==null?1:null),retries:s.retryCount??null,
    toolCalls:guardian.tools??(s.agentCalls===0?0:null),promptBytes,cpuMs:valid(s.orchestratorOverhead?.cpuMs)?s.orchestratorOverhead.cpuMs:null,
    rssBytes:valid(s.orchestratorOverhead?.rssBytes)?s.orchestratorOverhead.rssBytes:null,
    stateWrites:valid(s.orchestratorOverhead?.stateWrites)?s.orchestratorOverhead.stateWrites:null,
    stateBytesWritten:valid(s.orchestratorOverhead?.stateBytesWritten)?s.orchestratorOverhead.stateBytesWritten:null,
    warnings:s.resources?(s.resources.alerts?.length??null):(guardian.reason?1:0),errors:guardian.errors??null,
    durationMs:end&&start?Date.parse(end)-Date.parse(start):null,verificationMs:s.verificationMs??null,
    passed:checks?.filter(c=>c.passed&&!c.reused).length??null,failed:checks?.filter(c=>!c.passed).length??null,
    reused:checks?.filter(c=>c.reused).length??null,
    status:['ready','blocked','running','failed'].includes(s.status)?s.status:null,
    reason:['blocked','failed'].includes(s.status)&&s.question?blockerCategory(s.question):null,
    selected:s.execution?unique((s.execution.selectedSkills||[]).map(id)):null,
    supplied:calls.length?unique(calls.flatMap(c=>c.skillsSupplied?.map(x=>x.id)||[]).map(id)):s.execution?[]:null,
    used:calls.some(c=>c.skillsUsed)?unique(calls.flatMap(c=>c.skillsUsed||[]).map(id)):null,
    accepted:null,firstPass:null,partial:!complete||!end||!s.execution});
}

// Keep only counters and opaque event identities. Never cache raw rollout rows.
function addUsage(a,u,cumulative,key) {
  if (!u) return;
  const {usage,details:d}=codexUsage(JSON.stringify({type:'turn.completed',usage:u}));
  if (!usage.known || (u.total_tokens!=null && u.total_tokens!==usage.tokens)) {a.invalid=true;return;}
  const next={input:d.inputTokens,cached:d.cachedInputTokens??null,output:d.outputTokens,total:usage.tokens};
  if (cumulative) {
    if (a.last && (a.last.input>next.input || a.last.output>next.output)) a.invalid=true;
    if(a.last && valid(a.last.cached) && valid(next.cached) && next.cached<a.last.cached) a.invalid=true;
    if(a.last && a.last.total===next.total && !a.invalid) return;
    if(a.delta && (next.input<(a.last?.input??0)+a.delta.input || next.output<(a.last?.output??0)+a.delta.output)) a.invalid=true;
    a.last=next;
    a.delta=null;
  } else {
    if (!key) {a.invalid=true;return;}
    const signature=hash(JSON.stringify(next));
    if (a.seen[key]) {
      if(a.seen[key]!==signature) a.invalid=true;
      return;
    }
    a.seen[key]=signature;
    a.delta=a.delta?Object.fromEntries(Object.keys(next).map(k=>[k,sum([a.delta[k],next[k]])])):next;
  }
}
const meter=a=>a.last&&a.delta
  ?Object.fromEntries(Object.keys(a.last).map(k=>[k,sum([a.last[k],a.delta[k]])]))
  :a.last||a.delta;
function finishTurn(a,p,e) {
  const t=a.active,g=a.guard;
  if(!t?.turn || t.turn!==p.turn_id) return;
  const end=date(e.timestamp),after=meter(a);
  const reason=t.broken||a.untrusted||!after?'incomplete or reset counters':!t.measured?'no new usage event':
    !t.base&&!t.incremental?'missing opening counter':null;
  const difference=k=>reason||!valid(after?.[k])||t.base&&!valid(t.base[k])?null:after[k]-(t.base?.[k]??0);
  const input=difference('input'),cached=valid(difference('cached'))&&difference('cached')<=input?difference('cached'):null,output=difference('output'),total=difference('total');
  t.messages=Math.max(t.messages,t.userItems??0);
  const guardian=passiveSummary(a);
  const row={session:a.session,turn:t.turn,task:t.task,scope:t.task?'linked turn':'turn',start:t.start,end,
    durationMs:valid(p.duration_ms)?p.duration_ms:end&&t.start&&end>=t.start?Date.parse(end)-Date.parse(t.start):null,
    status:({task_complete:'completed',turn_aborted:'cancelled',task_blocked:'blocked',task_failed:'failed'})[p.type],
    model:single(t.models),effort:single(t.efforts),input,cached,uncached:cached!=null&&cached<=input?input-cached:null,output,total,
    messages:t.messages||null,followups:t.messages? t.messages-1:null,tools:guardian.tools,errors:guardian.errors,
    repetitions:guardian.repetitions,children:guardian.children,used:t.skills,checks:g.checks??null,retries:t.retries??null,
    calls:null,accepted:null,verified:null,childTokens:null,selected:null,roles:null,reused:null,
    guardian:{mode:'Passive',warnings:g.warnings??0,interventions:0,prevented:0},
    coverage:reason?'partial':cached==null?'partial':'metered',method:reason?'unknown':t.base?'counter difference':'identified increments',
    unknown:{tokens:reason,task:t.task?null:'no task identifier',nullFields:'not reported by provider',childTokens:'independent coverage unconfirmed'}};
  (a.turns??=[]).push(row);
}
export function linkedTasks(turns) {
  return Object.values(Object.groupBy(turns.filter(t=>t.task),t=>JSON.stringify([t.project,t.session,t.task]))).map(list=>{
    const last=list.at(-1);
    return {project:last.project,task:last.task,session:last.session,turns:list.map(t=>t.turn),status:last.status,scope:'observed task turns',
      ...Object.fromEntries(['input','cached','uncached','output','total','durationMs'].map(k=>[k,sum(list.map(t=>t[k]))]))};
  });
}
function consume(a,e,root) {
  if(date(e.timestamp)) a.lastEvent=date(e.timestamp);
  const p=e.payload||{};
  if (e.type==='session_meta') {
    const dir=p.cwd && resolve(p.cwd);
    if (!dir || (dir!==root&&!dir.startsWith(root+sep)) || /\/\.agent-orchestrator-|\/\.git\/autodev\//.test(dir) ||
        p.source?.subagent || p.source==='exec' || p.forked_from_id) {a.skip=true;return;}
    a.nestedWorkspace=dir!==root;
    a.session=id(p.id||p.session_id);
    a.start=date(p.timestamp||e.timestamp);
  }
  if((e.type==='response_item' && p.call_id) || (e.type==='event_msg' && (p.call_id || ['patch_apply_end','collab_agent_spawn_end'].includes(p.type)))) telemetry(a,e);
  const current=a.active;
  if(current && (!p.turn_id||p.turn_id===current.turn)) {
    if(e.type==='response_item' && p.type==='message' && p.role==='user') current.userItems=(current.userItems??0)+1;
    if(e.type==='turn_context') {
      current.models=unique([...current.models,id(p.model)]);
      current.efforts=unique([...current.efforts,id(p.effort)]);
    }
    if(e.type==='skill.used'&&id(e.id)) current.skills=unique([...(current.skills||[]),e.id]);
    if(e.type==='event_msg'&&p.type==='retry_scheduled'&&id(p.event_id)&&!a.seen['retry:'+p.event_id]) {
      a.seen['retry:'+p.event_id]=true;
      current.retries=(current.retries??0)+1;
    }
  }
  if(e.type==='event_msg' && ['exec_command_end','mcp_tool_call_end','collab_agent_spawn_end','plan_update'].includes(p.type))
    a.signals=unique([...(a.signals||[]),p.type]);
  if(e.type==='turn_context') {
    a.models=unique([...a.models,id(p.model)]);
    a.efforts=unique([...a.efforts,id(p.effort)]);
  }
  if(e.type==='skill.used' && id(e.id)) a.skills=unique([...(a.skills||[]),e.id]);
  if(e.type!=='event_msg' || !['token_count','task_started','task_complete','task_blocked','task_failed','turn_aborted','user_message'].includes(p.type)) return;
  const key=hash(JSON.stringify([p.type,e.ordinal??e.id??e.timestamp??a.offset,p.info?.last_token_usage,p.turn_id,p.client_id]));
  if(p.type==='token_count') {
    const info=p.info;
    const prior=meter(a),invalid=a.invalid;
    if(info?.total_token_usage && (e.id!=null||e.ordinal!=null||p.event_id!=null)) {
      const identity=hash('total:'+(e.id??p.event_id??e.ordinal));
      const signature=hash(JSON.stringify(info.total_token_usage));
      if(a.seen[identity]===signature) return;
      if(a.seen[identity]&&current) current.broken=true;
      a.seen[identity]=signature;
    }
    a.invalid=false;
    if(info?.total_token_usage || info?.last_token_usage) a.awaiting=false;
    if(info?.total_token_usage) addUsage(a,info.total_token_usage,true,key);
    else if(info?.last_token_usage) {
      const identity=e.id??p.event_id??e.ordinal;
      addUsage(a,info.last_token_usage,false,identity==null?null:hash('increment:'+identity));
    }
    if(current) {
      if(a.invalid||p.turn_id&&current.turn!==p.turn_id) current.broken=true;
      if(meter(a)?.total>(prior?.total??0)) {
        current.measured=true;
        if(!prior && !info?.total_token_usage) current.incremental=true;
      }
    }
    if(a.invalid) a.untrusted=true;
    if(info?.total_token_usage && (!a.invalid||a.last!==prior)) a.untrusted=false;
    a.invalid=invalid||a.invalid;
    const g=a.guard;
    if(g && !g.finished && a.active?.before && a.last) {
      const raw=a.invalid || a.delta || a.awaiting?null:a.last.total-a.active.before.total;
      if(raw>(g.raw??0)) {
        g.burn=(g.burn??0)+raw-(g.raw??0);
        if(date(e.timestamp)) g.lastActivity=Date.parse(e.timestamp);
      }
      g.raw=raw;
      for(const field of ['input','cached','output']) {
        const before=a.active.before[field],after=a.last[field];
        g[field]=raw!=null && valid(before) && valid(after) && after>=before?after-before:null;
      }
      if(g.cached>g.input) g.cached=null;
    }
  }
  if(!['task_started','user_message','task_complete','task_blocked','task_failed','turn_aborted'].includes(p.type)) return;
  const eventKey=p.turn_id && p.type!=='user_message'?hash(p.type+p.turn_id):key;
  if(a.seen[eventKey]) return;
  a.seen[eventKey]=true;
  if(p.type==='user_message') {a.messages++;if(current) current.messages++;}
  else if(p.type==='task_started') {
    a.guard={start:date(e.timestamp)?Date.parse(e.timestamp):null,turn:id(p.turn_id)};
    a.started++;
    a.awaiting=true;
    a.active={task:id(p.task_id),models:[],efforts:[],messages:0,skills:null,base:meter(a),broken:!!current,turn:id(p.turn_id),before:a.delta?null:a.last,start:date(e.timestamp)};
  }
  else {
    // A reference identifies a possible handoff, never approval. Only keep
    // counters for that turn, not the message or the rest of the session.
    const refs=unique(String(p.last_agent_message||'').match(/\b\d{14}-[a-f0-9]{8}\b/g)||[]);
    if (p.type==='task_complete' && refs.length===1 && a.active?.turn && a.active.turn===p.turn_id) {
      const before=a.active.before, after=a.last;
      const total=before && after && !a.invalid && !a.awaiting && !a.delta && after.total>=before.total
        ?after.total-before.total:null;
      (a.references??=[]).push({run:refs[0],turn:a.active.turn,start:a.active.start,
        end:date(e.timestamp),durationMs:valid(p.duration_ms)?p.duration_ms:null,total});
    }
    if(a.guard && a.active?.turn && a.active.turn===p.turn_id) {
      const g=a.guard;
      g.end=date(e.timestamp)?Date.parse(e.timestamp):null;
      g.finished=p.type==='task_complete'?'turn ended':'turn aborted';
      const ref=a.references?.at(-1);
      if(ref?.turn===a.active.turn) ref.guardian=passiveSummary(a);
    }
    finishTurn(a,p,e);
    if(a.active?.turn && p.turn_id!==a.active.turn) {a.active.broken=true;return;}
    delete a.active;
    a.ended++;
    if(valid(p.duration_ms)) a.duration+=p.duration_ms;
    else a.missingTime=true;
  }
}
export const codexHistory={
  name:'codex',
  async read(file,root,previous,size,onRead) {
    const compressed=file.endsWith('.zst');
    // Verify a small overlap before resuming: a log can be truncated and
    // rewritten in place between notifications while keeping the same inode.
    if(!compressed && previous?.offset && !previous.skip) {
      const length=Math.min(128,previous.offset);
      const handle=await open(file,'r');
      try {
        const bytes=Buffer.alloc(length);
        const {bytesRead}=await handle.read(bytes,0,length,previous.offset-length);
        onRead?.(bytesRead);
        if(bytesRead!==length || hash(bytes)!==previous.boundary) previous=null;
      } finally {await handle.close();}
    }
    const a=previous && !compressed?structuredClone(previous):
      {models:[],efforts:[],messages:0,started:0,ended:0,duration:0,seen:{},offset:0};
    if(a.skip||!size||a.offset===size) return a;
    if(compressed&&!zlib.createZstdDecompress) throw Error('Zstandard unavailable');
    const raw=createReadStream(file,{start:a.offset,end:size-1,highWaterMark:256*1024});
    if(onRead) raw.on('data',chunk=>onRead(chunk.length));
    const stream=compressed?raw.pipe(zlib.createZstdDecompress()):raw;
    if(compressed) raw.on('error',err=>stream.destroy(err));
    try {
      // Track byte offsets, including CRLF. Leave a partial last line for the next scan.
      let parts=[],length=0;
      scan: for await(const chunk of stream) {
        let start=0;
        while(start<chunk.length) {
          const end=chunk.indexOf(10,start);
          const piece=chunk.subarray(start,end===-1?chunk.length:end);
          length+=piece.length;
          // Large tool results and images are irrelevant. Buffer only lines
          // whose header can carry analytics, with a bounded metadata size.
          if(length<=4*1024*1024) parts.push(piece);
          if(end===-1) break;
          a.offset+=length+1;
          const prefix=parts[0]?.subarray(0,320).toString()||'';
          if(length<=4*1024*1024 && (prefix.length<100 || /"type"\s*:\s*"(?:session_meta|turn_context|event_msg|skill.used)"/.test(prefix) ||
            (prefix.includes('response_item') && /(?:custom_tool|function)_call|"role":\s*"user"/.test(prefix)))) {
            try {
              const event=JSON.parse((parts.length===1?parts[0]:Buffer.concat(parts)).toString());
              if(event.type==='session_meta' && typeof event.payload?.cwd==='string')
                event.payload.cwd=await realpath(event.payload.cwd).catch(()=>event.payload.cwd);
              consume(a,event,root);
            } catch {a.invalid=true;if(a.active) a.active.broken=true;}
            if(a.skip) break scan;
          } else if(length>4*1024*1024 && /"type":"(?:session_meta|token_count)"/.test(prefix)) a.invalid=true;
          start=end+1;
          length=0;
          parts=[];
        }
      }
      a.tail=length>0;
      if(!compressed && a.offset && !a.skip) {
        const length=Math.min(128,a.offset);
        const handle=await open(file,'r');
        try {
          const bytes=Buffer.alloc(length);
          const {bytesRead}=await handle.read(bytes,0,length,a.offset-length);
          onRead?.(bytesRead);
          a.boundary=bytesRead===length?hash(bytes):null;
        } finally {await handle.close();}
      }
    } finally {stream.destroy();raw.destroy();}
    return a;
  },
  record(a,project,{sessionMeter=false}={}) {
    if(a.skip||!a.session) return null;
    const complete=a.started>0 && a.started===a.ended && !a.tail;
    // A session snapshot can include usage from before this rollout.
    const turns=a.turns??[];
    const bounded=complete && turns.length===a.started && turns.every(t=>valid(t.total));
    const usage=sessionMeter ? (a.invalid||a.awaiting?null:meter(a)) :
      bounded ? Object.fromEntries(['input','cached','output','total'].map(k=>[k,sum(turns.map(t=>t[k]))])) :
      !a.started&&!a.last&&!a.invalid?a.delta:null;
    const guardian=passiveSummary(a);
    return tokens({...empty(),project,provider:'Codex CLI',source:'codex',turns:a.turns??[],guardian,references:a.references,session:a.session,task:null,mode:'Codex',strategy:'Native',parallelism:guardian.children?'subagents-observed':'unknown',kind:null,domains:null,start:a.start,
      model:single(a.models),effort:single(a.efforts),complexity:null,toolCalls:sessionMeter?guardian.tools:sum(turns.map(t=>t.tools)),promptBytes:0,cpuMs:null,rssBytes:null,stateWrites:null,stateBytesWritten:null,...usage,
      calls:a.started||null,followups:a.messages? a.messages-1:null,
      durationMs:complete&&turns.length===a.started?sum(turns.map(t=>t.durationMs)):null,verificationMs:null,status:null,
      selected:null,used:a.skills??null,accepted:null,firstPass:null,partial:!complete||!usage||!a.messages||!!a.invalid});
  }
};

async function files(dir,match,errors) {
  try {
    return (await readdir(dir,{recursive:true,withFileTypes:true}))
      .filter(f=>f.isFile()&&match.test(f.name)).map(f=>join(f.parentPath,f.name));
  } catch(e) {if(e.code!=='ENOENT') errors.unreadable++;return [];}
}
// Old receipts omitted timeout flags. Only consult the matching private log
// on cache misses. Never import output text into statistics.
export async function historicalRun(file,project) {
  const s=JSON.parse(await readFile(file,'utf8'));
  for(const c of s.agentUsage||[]) {
    if(c.commandStats || !valid(c.n) || !id(c.role) || s.config?.provider?.kind==='json-cli') continue;
    const log=join(dirname(file),'logs',String(c.n).padStart(3,'0')+'-'+c.role,'events.json');
    try {
      if(await realpath(log)!==log || (await stat(log)).size>16*1024*1024) continue;
      const result=JSON.parse(await readFile(log,'utf8'));
      if(result.timedOut===true) c.timedOut=true;
      if(typeof result.stdout==='string') {
        const commands=commandObserver();
        codexUsage(result.stdout,commands.consume);
        c.commandStats=commands.summary();
      }
    } catch { /* Missing logs cannot establish a timeout. */ }
  }
  return runMetrics(s,project);
}

export async function clearAnalyticsCache(root,{home=process.env.CODEX_HOME||join(homedir(),'.codex'),
  cache=process.env.AUTODEV_STATS_DIR||join(homedir(),'.cache','agent-orchestrator'),adapter=codexHistory}={}) {
  root=await realpath(root);
  const path=join(cache,hash(JSON.stringify([7,root,home,adapter.name]))+'.json');
  try {await unlink(path);return true;} catch(error) {if(error.code==='ENOENT') return false;throw error;}
}

export async function collect(root,{home=process.env.CODEX_HOME||join(homedir(),'.codex'),
  cache=process.env.AUTODEV_STATS_DIR||join(homedir(),'.cache','agent-orchestrator'),
  adapter=codexHistory}={}) {
  root=await realpath(root);
  const project=id(basename(root))||hash(root).slice(0,12);
  const path=join(cache,hash(JSON.stringify([7,root,home,adapter.name]))+'.json');
  let old={};
  try {old=JSON.parse(await readFile(path,'utf8'));} catch {}
  const entries={},records=new Map(),diagnostics={unreadable:0,duplicates:0,processed:0,cached:0};
  const common=await git(root,'rev-parse','--path-format=absolute','--git-common-dir');
  const runs=join(common,'autodev','runs');
  const states=(await files(runs,/^state\.json$/,diagnostics)).filter(f=>resolve(f,'../..')===runs);
  const rollouts=[];
  for(const d of ['sessions','archived_sessions']) rollouts.push(...await files(join(home,d),/\.jsonl(?:\.zst)?$/,diagnostics));
  diagnostics.historyFiles=rollouts.length;
  for(const file of [...states,...rollouts]) {
    const key=hash(file),prev=old[key],run=file.endsWith('state.json');
    try {
      const {ino,size,mtimeMs}=await stat(file);
      let value;
      if(prev && prev.ino===ino && prev.size===size && prev.mtimeMs===mtimeMs) {
        value=prev.value;diagnostics.cached++;
      } else {
        diagnostics.processed++;
        value=run?await historicalRun(file,project):
          await adapter.read(file,root,prev?.ino===ino&&prev.size<size?prev.value:null,size);
      }
      entries[key]={ino,size,mtimeMs,value};
      const r=run?value:adapter.record(value,project);
      if(!r?.session) {
        if(!value.skip) diagnostics.unreadable++;
        continue;
      }
      const identity=r.source+':'+r.session;
      if(records.has(identity)) {
        diagnostics.duplicates++;
        const old=records.get(identity);
        if(!run && (old.turns?.length||r.turns?.length)) {
          // A resumed session may span several rollouts. Preserve each bounded
          // receipt once, without joining meters across file boundaries.
          const index=new Map();
          for(const row of [...old.turns,...r.turns]) {
            const prior=index.get(row.turn);
            if(!prior) index.set(row.turn,row);
            else if(['input','cached','output','total','durationMs'].some(k=>row[k]!==prior[k]))
              index.set(row.turn,{...row,input:null,cached:null,uncached:null,output:null,total:null,durationMs:null,
                coverage:'partial',unknown:{...row.unknown,tokens:'conflicting duplicate receipts'}});
          }
          const turns=[...index.values()].sort((a,b)=>String(a.end).localeCompare(String(b.end)));
          const references=[...new Map([...(old.references||[]),...(r.references||[])].map(x=>[x.turn,x])).values()];
          const merged={...r,turns,references,start:turns[0].start,partial:old.partial||r.partial||turns.some(t=>t.total==null),
            calls:turns.length,followups:null,model:single([...new Set(turns.map(t=>t.model))]),effort:single([...new Set(turns.map(t=>t.effort))])};
          for(const k of ['input','cached','uncached','output','total','durationMs']) merged[k]=sum(turns.map(t=>t[k]));
          merged.toolCalls=sum(turns.map(t=>t.tools));
          records.set(identity,merged);
          continue;
        }
        if((old.total??-1)>=(r.total??-1)) continue;
      }
      records.set(identity,r);
    } catch {diagnostics.unreadable++;}
  }
  try {await mkdir(cache,{recursive:true,mode:0o700});await atomicJson(path,entries);}
  catch {diagnostics.cacheUnavailable=true;}
  return {records:[...records.values()],diagnostics};
}

function distribution(a) {
  const values=a.filter(valid).sort((a,b)=>a-b),n=values.length;
  return {known:n,sum:sum(values),mean:n?sum(values)/n:null,
    median:n?(values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2:null};
}
function summary(rows) {
  const accepted=rows.filter(r=>r.accepted===true);
  const known=rows.filter(r=>r.accepted!=null);
  const finished=rows.filter(r=>['ready','failed','blocked'].includes(r.runStatus??r.status));
  const first=known.filter(r=>r.firstPass!=null);
  const cost=sum(rows.map(r=>r.total));
  return {n:rows.length,linked:rows.filter(r=>r.task).length,partial:rows.filter(r=>r.partial).length,
    tokens:distribution(rows.map(r=>r.total)),timeMs:distribution(rows.map(r=>r.durationMs)),
    overhead:{promptBytes:distribution(rows.map(r=>r.promptBytes)),cpuMs:distribution(rows.map(r=>r.cpuMs)),rssBytes:distribution(rows.map(r=>r.rssBytes)),
      stateWrites:distribution(rows.map(r=>r.stateWrites)),stateBytesWritten:distribution(rows.map(r=>r.stateBytesWritten)),toolCalls:distribution(rows.map(r=>r.toolCalls))},
    calls:sum(rows.map(r=>r.calls)),toolCalls:sum(rows.map(r=>r.toolCalls)),
    adaptiveDecisions:rows.filter(r=>r.adaptation?.applied||r.modelAdaptation?.applied).length,
    interventions:sum(rows.map(r=>r.followups)),blocks:sum(rows.map(r=>r.blocks)),
    warnings:sum(rows.map(r=>r.warnings)),errors:sum(rows.map(r=>r.errors)),
    blockedOutcomes:finished.filter(r=>(r.runStatus??r.status)==='blocked').length,
    successful:finished.filter(r=>(r.runStatus??r.status)==='ready').length,outcomes:finished.length,
    successRate:finished.length?finished.filter(r=>(r.runStatus??r.status)==='ready').length/finished.length:null,
    accepted:accepted.length,acceptanceKnown:known.length,firstPassKnown:first.length,
    firstPassRate:first.length?first.filter(r=>r.firstPass).length/first.length:null,
    tokensPerAccepted:cost!=null && accepted.length && known.length===rows.length && rows.every(r=>r.task&&!r.partial)
      ?cost/accepted.length:null};
}

const profileKey=r=>JSON.stringify([r.project,r.provider,r.kind,r.domains,r.complexity,r.effort,r.parallelism]);
const strategyProfileKey=r=>JSON.stringify([profileKey(r),r.model]);
const measuredAccepted=r=>r.accepted===true && !r.partial && valid(r.total) && !!r.strategy;
function adaptationRecommendations(tasks,minSample=5) {
  const rows=tasks.filter(measuredAccepted);
  const recommendations=[];
  const byProfile=Object.groupBy(rows,strategyProfileKey);
  for(const list of Object.values(byProfile)) {
    const arms=Object.groupBy(list,r=>r.strategy);
    const candidates=Object.entries(arms).filter(([,arm])=>arm.length>=minSample && arm.every(r=>r.accepted===true && valid(r.total)));
    if(candidates.length<2) continue;
    candidates.sort((a,b)=>distribution(a[1].map(r=>r.total)).median-distribution(b[1].map(r=>r.total)).median);
    const [best,baseline]=candidates;
    const bestMedian=distribution(best[1].map(r=>r.total)).median;
    const baseMedian=distribution(baseline[1].map(r=>r.total)).median;
    if(bestMedian<baseMedian) recommendations.push({scope:'strategy',project:best[1][0].project,action:'consider '+best[0],
      sample:{candidate:best[1].length,comparison:baseline[1].length},medianTokens:{candidate:bestMedian,comparison:baseMedian},applied:false,
      reason:'At least '+minSample+' complete owner-accepted observations per arm; historical association only, review pilot comparability before routing.'});
  }
  const byModel=Object.groupBy(rows,r=>JSON.stringify([profileKey(r),r.strategy]));
  for(const list of Object.values(byModel)) {
    const arms=Object.groupBy(list,r=>JSON.stringify([r.model,r.effort]));
    const candidates=Object.entries(arms).filter(([,arm])=>arm.length>=minSample && arm[0].model && arm[0].model!=='mixed' && arm[0].effort && arm[0].effort!=='mixed');
    if(candidates.length<2) continue;
    candidates.sort((a,b)=>distribution(a[1].map(r=>r.total)).median-distribution(b[1].map(r=>r.total)).median);
    const [best,baseline]=candidates;
    const bestMedian=distribution(best[1].map(r=>r.total)).median,baseMedian=distribution(baseline[1].map(r=>r.total)).median;
    if(bestMedian<baseMedian) recommendations.push({scope:'model',project:best[1][0].project,action:'consider '+best[1][0].model+' at '+best[1][0].effort,
      sample:{candidate:best[1].length,comparison:baseline[1].length},medianTokens:{candidate:bestMedian,comparison:baseMedian},applied:false,
      reason:'Owner-accepted technical outcomes are comparable by project, profile and strategy. Token usage is not a monetary price.'});
  }
  const bySkillProfile=Object.groupBy(rows,r=>JSON.stringify([profileKey(r),r.strategy,r.model]));
  for(const list of Object.values(bySkillProfile)) for(const skill of unique(list.flatMap(r=>r.used||[]))) {
    const used=list.filter(r=>r.used?.includes(skill));
    const notUsed=list.filter(r=>r.used!=null&&!r.used.includes(skill));
    if(used.length>=minSample&&notUsed.length>=minSample) recommendations.push({scope:'skill',project:used[0].project,skill,action:'evaluate with a controlled pair',
      sample:{confirmedUse:used.length,confirmedNonUse:notUsed.length},applied:false,
      reason:'Matched by project, task profile, strategy, model and effort. Prompt presence is excluded; use must be provider-confirmed.'});
  }
  if(!recommendations.length) recommendations.push({scope:'strategy/model/skills',action:'keep deterministic routing',applied:false,
    minimumSamplesPerArm:minSample,reason:'No two comparable arms contain enough complete, owner-accepted observations. Unknown acceptance or usage is not imputed.'});
  return recommendations;
}

// Task links and owner judgements are explicit. A project, a title or a
// successful turn alone never establishes identity or user acceptance.
export function analyze(records,{labels={},period,from,to,compare=false,now=Date.now(),benchmark=null,rates=null}={}) {
  if(period && !/^[1-9]\d{0,4}d$/.test(period)) throw Error('Expected --period 30d');
  if ((from||to) && period) throw Error('Use either --period or --from/--to');
  for(const d of [from,to].filter(Boolean)) if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d) throw Error('Expected date YYYY-MM-DD');
  if(from&&to&&from>to) throw Error('Start date must not follow end date');
  const inRange=value=>{const time=Date.parse(value);return Number.isFinite(time)&&(!period||time>=now-Number(period.slice(0,-1))*86400000)&&(!from||time>=Date.parse(from))&&(!to||time<Date.parse(to)+86400000);};
  const groups=new Map();
  const parents=new Map();
  const distinct=new Map(records.map(r=>[JSON.stringify([r.project,r.source,r.session]),r]));
  for(const parent of distinct.values()) {
    for(const ref of parent.references||[]) {
      const key=JSON.stringify([parent.project,ref.run]);
      if(!parents.has(key)) parents.set(key,[]);
      parents.get(key).push({...ref,session:parent.session});
    }
  }
  for(const r of distinct.values()) {
    const label=labels[r.source+':'+r.session]||{};
    const task=id(label.task)||r.task;
    const completion=label.completion;
    const links=r.source==='orchestrator'?parents.get(JSON.stringify([r.project,r.session]))||[]:[];
    const ref=links.find(x=>x.session===completion?.session && x.turn===completion?.turn);
    // The parent turn may enclose the entire run. Its totals already occur
    // in the Codex session, so never add them to the session aggregate again.
    const coverage=['inclusive','exclusive'].includes(completion?.coverage)?completion.coverage:'unknown';
    const external=ref?{...ref,coverage,commit:id(completion.commit),
      checks:['passed','failed'].includes(completion.checks)?completion.checks:null}:null;
    const key=JSON.stringify([r.project,task||r.session,task?null:r.source]);
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push({...r,task,external,links,followups:valid(label.followups)?label.followups:r.followups,pair:r.pair||id(label.pair),complexity:['low','medium','high','critical'].includes(label.complexity)?label.complexity:r.complexity,
      kind:r.strategy==='Native'&&r.kind==null&&['feat','fix','perf','refactor','test','docs','build','ci','chore'].includes(label.kind)?label.kind:r.kind,
      domains:r.strategy==='Native'&&r.domains==null&&Array.isArray(label.domains)&&label.domains.length&&label.domains.every(d=>['ui','core','integration','data','security','release','docs'].includes(d))?unique(label.domains):r.domains,
      passed:r.strategy==='Native'&&r.passed==null&&valid(label.passed)?label.passed:r.passed,failed:r.strategy==='Native'&&r.failed==null&&valid(label.failed)?label.failed:r.failed,
      accepted:typeof label.accepted==='boolean'?label.accepted:r.accepted,
      firstPass:typeof label.firstPass==='boolean'?label.firstPass:r.firstPass,
      status:['ready','failed','blocked'].includes(label.status)?label.status:r.status});
  }
  const tasks=[];
  for(const list of groups.values()) {
    list.sort((a,b)=>String(a.start).localeCompare(String(b.start)));
    const last=list.at(-1);
    if((period||from||to) && !inRange(last.start)) continue;
    const t={...last,sessions:list.map(r=>r.session),attempts:list.length,
      attribution:last.task?'linked':'uncertain',partial:list.some(r=>r.partial)};
    for(const k of fields) t[k]=sum(list.map(r=>r[k]));
    t.knownTokens=sum(list.map(r=>r.knownTokens??r.total).filter(valid));
    t.receipts=list.flatMap(r=>r.receipts||[]);
    // A reference alone signals possible overlap, not completion. Preserve
    // child receipts but exclude them from aggregate token arithmetic.
    const linked=list.filter(r=>r.links.length);
    if(linked.length) {
      t.parentReferences=linked.flatMap(r=>r.links);
      t.runTotal=t.total;
      t.total=t.input=t.cached=t.output=null;
      t.partial=true;
    }
    if(t.external) {
      t.manualContinuations=1;
      t.runDurationMs=t.durationMs;
      t.runCalls=t.calls;
      // Keep aggregate calls attributed to the original source. The enclosing
      // Codex turn is already counted once in its own session.
      t.lifecycleCalls=sum([t.calls,1]);
      // A linked parent turn can overlap the nested run. Keep both timings.
      t.lifecycleDurationMs=t.external.start && t.external.end && t.start && t.durationMs!=null
        ?Math.max(Date.parse(t.external.end),Date.parse(t.start)+t.durationMs)-Math.min(Date.parse(t.start),Date.parse(t.external.start)):null;
      t.runStatus=last.status;
      t.status='completed-externally';
      // Only a confirmed meter relationship can establish a combined cost.
      t.knownLifecycleTokens=list.length!==1?null:t.external.coverage==='inclusive' && t.external.total>=t.knownTokens?t.external.total:
        t.external.coverage==='exclusive'?sum([t.runTotal,t.external.total]):null;
      if(t.external.coverage==='exclusive' && t.links.length===1 && list.length===1)
        t.total=t.runTotal; // The session aggregate already carries the parent.
      t.partial=true;
    }
    for(const k of ['mode','strategy','provider','model','effort','source','complexity','kind','parallelism']) t[k]=single([...new Set(list.map(r=>r[k]??null))]);
    t.domains=list.every(r=>r.domains!=null)?unique(list.flatMap(r=>r.domains)):null;
    t.roles=list.every(r=>r.roles!=null)?unique(list.flatMap(r=>r.roles)):null;
    for(const k of ['selected','supplied','used']) t[k]=list.every(r=>r[k]!=null)?unique(list.flatMap(r=>r[k])):null;
    if(list.length>1) {
      t.guardianAttempts=list.map(r=>({session:r.session,guardian:r.guardian}));
      t.firstPass=false;
    }
    if(t.accepted===false) t.firstPass=false;
    if(t.accepted==null) t.firstPass=null;
    if(t.accepted===true && (t.retries>0 || t.followups>0 || t.blocks>0)) t.firstPass=false;
    if(list.length>1 && !list.every(r=>valid(labels[r.source+':'+r.session]?.followups))) t.followups=null;
    tasks.push(tokens(t));
  }
  const cohorts=[];
  const dims=compare?['project','strategy','mode','provider','model','effort','complexity']:['project','strategy','mode'];
  for(const list of Object.values(Object.groupBy(tasks,r=>JSON.stringify(dims.map(k=>r[k]))))) {
    const comparable=list.filter(t=>!t.partial && t.task && valid(t.total));
    const stats=summary(list);
    if(compare) {
      for(const field of ['total','cached','uncached','output','durationMs'])
        stats[({total:'tokens',durationMs:'timeMs'})[field]||field]=distribution(comparable.map(t=>t[field]));
      stats.comparable=comparable.length;
      stats.tokensPerAccepted=comparable.length===list.length?stats.tokensPerAccepted:null;
    }
    cohorts.push({...Object.fromEntries(dims.map(k=>[k,list[0][k]])),...stats,
      evidence:{level:stats.n>=5&&stats.partial===0?'descriptive':stats.n>=5?'incomplete':'insufficient',sample:stats.n,
        complete:stats.n-stats.partial,tokenCoverage:stats.tokens.known,acceptanceKnown:stats.acceptanceKnown,
        reason:stats.n<5?'Fewer than five observations':stats.partial?'At least one task has incomplete data':'Descriptive sample only; not a causal or monetary estimate'}});
  }
  const pairs=[];
  if(compare) for(const [pair,arms] of Object.entries(Object.groupBy(tasks.filter(r=>r.pair),r=>r.pair))) {
    const base=arms.find(r=>r.strategy==='Native'||r.mode==='Codex'),candidate=arms.find(r=>['Direct','Standard','Full'].includes(r.mode));
    if(arms.length===2 && base?.total!=null && candidate?.total!=null && base.project===candidate.project && base.provider===candidate.provider && base.model && base.model!=='mixed' && base.model===candidate.model && base.effort && base.effort!=='mixed' && base.effort===candidate.effort && !base.partial && !candidate.partial)
      pairs.push({pair,mode:candidate.mode,baseline:base.total,candidate:candidate.total,delta:candidate.total-base.total,
        overheadPercent:Number(((candidate.total/base.total-1)*100).toFixed(2)),
        identical:base.digest&&candidate.digest?base.digest===candidate.digest:null,evidence:'one controlled pair; not a population estimate'});
  }
  const recommendations=adaptationRecommendations(tasks);
  const turns=[...distinct.values()].flatMap(r=>(r.turns||[]).filter(t=>!(period||from||to)||inRange(t.end)).map(t=>({...t,project:r.project})));
  return {turns,linkedTasks:linkedTasks(turns),savings:savingsAnalytics(tasks,{benchmark,rates}),period:period||(from||to?[from||'start',to||'present'].join(' to '):'all'),comparison:'descriptive',summary:summary(tasks),cohorts,pairs,recommendations,tasks};
}

export async function checkoutRecords() {
  const data=JSON.parse(await readFile(new URL('../docs/checkout-pilot.json',import.meta.url),'utf8'));
  return data.map(r=>tokens({...empty(),project:'checkout',provider:'Codex CLI',pair:'checkout-ui',task:r.session,
    source:r.mode==='Codex'?'codex':'orchestrator',strategy:r.mode==='Codex'?'Native':'Managed '+r.mode,model:'gpt-6-luna',effort:'low',complexity:null,kind:'ui',domains:['ui'],parallelism:'sequential',
    status:'ready',accepted:null,firstPass:null,selected:null,supplied:null,used:null,partial:false,
    calls:1,followups:0,blocks:0,retries:0,recoveries:0,failed:0,...r,total:r.input+r.output}));
}

export function printStats(result,{format='terminal'}={}) {
  const markdown=format==='chat';
  const fmt=n=>n==null?'unknown':Number(n.toFixed(2));
  const lines=[(markdown?'## ':'')+'Execution Analytics · '+result.period+' · descriptive, not evidence of savings'];
  for(const r of result.cohorts) lines.push([
    [r.project,r.strategy||'unknown',r.mode||'unknown',...('model' in r?[r.provider||'unknown',r.model||'unknown',r.effort||'unknown',r.complexity||'unknown']:[])].join(' / '),
    'n='+r.n+' linked='+r.linked+' partial='+r.partial,
    'tokens mean/median '+fmt(r.tokens.mean)+'/'+fmt(r.tokens.median)+' ('+r.tokens.known+'/'+r.n+')',
    'ms mean/median '+fmt(r.timeMs.mean)+'/'+fmt(r.timeMs.median)+' ('+r.timeMs.known+'/'+r.n+')',
    ...('comparable' in r?['comparable '+r.comparable+'/'+r.n+' · cached/uncached/output sums '+[r.cached,r.uncached,r.output].map(x=>fmt(x.sum)).join('/')]:[]),
    'ready '+(r.outcomes?r.successful+'/'+r.outcomes:'unknown'),'accepted '+(r.acceptanceKnown?r.accepted+'/'+r.acceptanceKnown:'unknown'),
    'tokens/accepted '+fmt(r.tokensPerAccepted),'first pass '+fmt(r.firstPassRate),
    'follow-ups '+fmt(r.interventions),'blocks '+fmt(r.blocks)+' (blocked outcomes '+r.blockedOutcomes+')',
    'Guardian warnings/errors '+fmt(r.warnings)+'/'+fmt(r.errors),
    'adaptive decisions '+r.adaptiveDecisions,
    'agent/tool calls '+fmt(r.calls)+'/'+fmt(r.toolCalls),
    'overhead prompt bytes '+fmt(r.overhead.promptBytes.mean)+' mean ('+r.overhead.promptBytes.known+'/'+r.n+') · CPU ms '+fmt(r.overhead.cpuMs.mean)+
      ' · process RSS bytes '+fmt(r.overhead.rssBytes.mean)+' · state writes '+fmt(r.overhead.stateWrites.mean)+' · state bytes '+fmt(r.overhead.stateBytesWritten.mean),
    'evidence '+r.evidence.level+' '+r.evidence.complete+'/'+r.evidence.sample+' complete'
  ].join(' · ').replace(/^/,markdown?'- ':'') );
  const latest=result.turns?.filter(t=>t.end).sort((a,b)=>a.end.localeCompare(b.end)).at(-1);
  if(latest) lines.push('Latest turn '+latest.turn+' · '+latest.status+' · tokens '+fmt(latest.total)+' · '+(latest.unknown.tokens||latest.method));
  const saving=result.savings?.summary;
  if(saving) lines.push('Savings · '+saving.source+' · '+(saving.tokensSaved==null?'Not measured':fmt(saving.tokensSaved)+' tokens across '+saving.measured+' tasks')+' · '+saving.confidence);
  for(const item of result.savings?.tasks||[]) lines.push('Run '+item.session+' · actual '+fmt(item.actualTokens)+' tokens / '+fmt(item.actualMs)+' ms · baseline '+(item.baselineTokens==null?'Not measured':fmt(item.baselineTokens)+' tokens / '+fmt(item.baselineMs)+' ms')+' · saved '+(item.tokensSaved==null?'Not measured':fmt(item.tokensSaved)+' tokens ('+fmt(item.tokensSavedPercent)+'%)')+' · '+item.source+' · sample '+item.sample);
  for(const item of result.savings?.benchmarkPairs||[]) lines.push('Paired benchmark · '+item.id+' / '+item.mode+' · '+fmt(item.tokensSaved)+' tokens · '+fmt(item.tokensSavedPercent)+'% · '+item.confidence);
  for(const p of result.pairs) lines.push((markdown?'- ':'')+'Matched '+p.pair+' · '+p.baseline+' → '+p.candidate+' ('+(p.delta>=0?'+':'')+p.overheadPercent+'%) · identical '+p.identical+' · '+p.evidence);
  for(const t of result.tasks.filter(t=>t.external))
    lines.push((markdown?'- ':'')+t.session+' · completed externally · checks '+(t.external.checks??'unknown')+' · meter coverage '+t.external.coverage+' · lifecycle tokens '+fmt(t.knownLifecycleTokens)+' · partial');
  for(const t of result.tasks) {
    if(t.adaptation?.applied) lines.push((markdown?'- ':'')+'Applied strategy adaptation · '+t.adaptation.from+' → '+t.adaptation.to+' · '+t.adaptation.reason);
    if(t.modelAdaptation?.applied) lines.push((markdown?'- ':'')+'Applied model adaptation · '+t.modelAdaptation.reason);
  }
  for(const t of result.tasks.filter(t=>t.guardian).slice(-5))
    lines.push((markdown?'- ':'')+formatGuardian(t.guardian,t.session));
  if(!result.tasks.length) lines.push((markdown?'- ':'')+'No matching records');
  if(result.tasks.some(r=>!r.task)) lines.push((markdown?'- ':'')+'Unlinked runs/sessions are observations, not confirmed tasks.');
  for(const item of result.recommendations||[]) lines.push((markdown?'- ':'')+'Recommendation · '+item.scope+' · '+item.action+' · '+item.reason);
  if(result.diagnostics) lines.push((markdown?'- ':'')+'History files '+result.diagnostics.historyFiles+' · unreadable '+result.diagnostics.unreadable+
    ' · cached '+result.diagnostics.cached+(result.diagnostics.cacheUnavailable?' · cache unavailable':''));
  return lines.join('\n');
}

// History is a projection of receipts, never a second input to aggregation.
export function history(result,{recent,task}) {
  if(recent!==undefined && (!/^[1-9]\d{0,3}$/.test(recent)||task!==undefined)) throw Error('Use --recent 1..9999 or --task ID');
  const rows=[...result.turns.map(t=>({...t,scope:'turn',title:'Native request · '+(t.model||'unknown'),id:t.turn,
    overhead:null,skillUse:t.used?.length?'confirmed':'unconfirmed'})),
    ...result.tasks.filter(t=>t.source==='orchestrator').map(t=>({
      ...t,id:t.task||t.session,title:[t.mode,t.kind||'managed run',...(t.domains||[])].filter(Boolean).join(' · '),
      scope:'managed task',coverage:t.partial?'partial':'metered',skillUse:t.used?.length?'confirmed':'unconfirmed'
    }))].sort((a,b)=>String(b.end||b.start||'').localeCompare(String(a.end||a.start||'')));
  if(recent!==undefined) return rows.slice(0,Number(recent));
  const matches=rows.filter(t=>t.id===task||t.session===task||t.task===task||t.sessions?.includes(task));
  if(!matches.length) throw Error('No matching task or turn');
  return matches;
}
export function historyText(rows,detail,chat) {
  return rows.map(t=>{
    const f=x=>x??'unknown';
    const line=(chat?'- ':'')+[t.start||t.end||'unknown',t.title,t.id,t.status||'unknown',f(t.durationMs)+' ms',f(t.total)+' tokens',t.unknown?.tokens||t.coverage].join(' · ');
    if(!detail) return line;
    return [line,'Session '+t.session+' · effort '+f(t.effort)+' · model '+f(t.model),
      'Input / cached / uncached / output '+[t.input,t.cached,t.uncached,t.output].map(f).join(' / '),
      'Tools '+f(t.tools??t.toolCalls)+' · repeats '+f(t.repetitions??t.guardian?.repetitions)+' · Guardian warnings / interventions '+f(t.guardian?.warnings)+' / '+f(t.guardian?.interventions),
      'Skills selected / supplied / used '+[t.selected,t.supplied,t.used].map(x=>x?.join(', ')||'unconfirmed').join(' / '),
      'Checks observed '+f(t.checks)+' · passed / failed '+f(t.passed)+' / '+f(t.failed)+' · accepted '+f(t.accepted),
      'Orchestrator CPU '+f(t.cpuMs)+' ms · prompt bytes '+f(t.promptBytes)].join('\n');
  }).join('\n')||'No matching records';
}
