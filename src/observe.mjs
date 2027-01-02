import {passiveSummary} from './guardian.mjs';
import { watch } from 'node:fs';
import { open, lstat, mkdir, readFile, readdir, realpath } from 'node:fs/promises';
import { join, resolve, relative, isAbsolute, sep, basename, dirname } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';
import { codexHistory } from './analytics.mjs';
import { atomicJson } from './project.mjs';

const inside=(root,file)=>{
  const path=relative(root,file);
  return path!== '..' && !path.startsWith('..'+sep) && !isAbsolute(path);
};

// Foreground, event-driven and read-only with respect to the host. A snapshot
// measures observer work only. The observed meter belongs to the whole session.
export async function observe(project,{
  home=process.env.CODEX_HOME||join(homedir(),'.codex'),
  cache=process.env.AUTODEV_STATS_DIR||join(homedir(),'.cache','agent-orchestrator'),
  thread=process.env.CODEX_THREAD_ID, emit=console.log, once=false, subscribe=watch, heartbeat=()=>{}, reconcileMs=30000
}={}) {
  const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
  const connected=Date.now();
  const started=performance.now(), initialCPU=process.cpuUsage();
  const root=await realpath(project);
  const counters={sourceReads:0,sourceBytes:0,cacheReads:0,cacheWrites:0,cacheBytesWritten:0,metadataChecks:0};
  const notices=new Map(), deadlines=new Map();
  const states=new Map(), dirty=new Set();
  const local=new Map(), active=new Map(), recent=new Map();
  let directoryDenied=false;
  let dir,watcher,timer,recovery,current,scope=once?'snapshot':'unavailable',closed=false,chain=Promise.resolve();
  function report(status,record=null,begin=started,cpu=initialCPU,storage=null,clock=false,completions=[]) {
    const used=process.cpuUsage(cpu);
    const value=states.get(current)?.value;
    const signals=[];
    if(record) {
      if(value.started) signals.push('progress');
      if(value.skills?.length) signals.push('skills');
      for(const type of value.signals||[]) signals.push(({exec_command_end:'tools',mcp_tool_call_end:'mcp',
        collab_agent_spawn_end:'subagents',plan_update:'planning'})[type]);
    }
    const guardian=passiveSummary(record?value:null,Date.now());
    if(!once && record && !clock) {
      clearTimeout(deadlines.get(current));
      deadlines.delete(current);
      const g=value.guard;
      if(g?.lastFailed && guardian.progress==='waiting for tool' && g.lastActivity!=null) {
        const file=current;
        deadlines.set(file,setTimeout(()=>{
          deadlines.delete(file);
          if(closed || states.get(file)?.value!==value) return;
          current=file;
          report(status,record,performance.now(),process.cpuUsage(),storage,true);
        },Math.min(60001,Math.max(1,g.lastActivity+60001-Date.now()))));
      }
    }
    const key=JSON.stringify([guardian.turn,guardian.reason]);
    guardian.notify=!!guardian.reason && notices.get(record?.session)!==key;
    if(record) notices.set(record.session,key);
    emit({latestCompleted:value?.turns?.at(-1)??null,activeTurn:value?.active?.turn??null,lastEvent:value?.lastEvent??null,offset:value?.offset??null,version,completions,observerMs:performance.now()-started,strategy:'Native',management:'unavailable for the existing chat',guardian,signals,liveUpdate:!clock && !!record && begin!==started,mode:'passive',status,scope,session:record?.session??null,threadMatch:thread&&record?thread===record.session:null,
      sessionUsage:record?{input:record.input,cached:record.cached,uncached:record.uncached,output:record.output,total:record.total}:null,
      partial:record?.partial??true,storage,overhead:{agentCalls:0,promptBytes:0,checks:0,worktrees:0,
        cpuMs:(used.user+used.system)/1000,elapsedMs:performance.now()-begin,rssBytes:process.memoryUsage.rss(),
        peakRssKiB:process.resourceUsage().maxRSS,...counters}});
  }
  async function update(file,initial=false) {
    const begin=initial?started:performance.now(),cpu=initial?initialCPU:process.cpuUsage();
    if(!inside(dir,file)||!file.endsWith('.jsonl')) return false;
    counters.metadataChecks++;
    const info=await lstat(file);
    if(!info.isFile() || !info.size || !inside(dir,await realpath(file))) return false;
    const key=createHash('sha256').update(JSON.stringify([root,file])).digest('hex');
    const target=join(cache,'observe-v4',key+'.json');
    let prev=states.get(file);
    if(!prev) {
      counters.cacheReads++;
      try {prev=JSON.parse(await readFile(target,'utf8'));} catch {}
    }
    const same=prev?.ino===info.ino && prev.size===info.size && prev.mtimeMs===info.mtimeMs;
    if(same && !initial && states.has(file)) {
      if(!watcher && prev.value.session && !prev.value.nestedWorkspace) followFile(file,info.ino);
      return false;
    }
    let value=prev?.value;
    if(!same) {
      const cursor=prev?.ino===info.ino && prev.size<info.size?prev.value:null;
      if(cursor?.skip) return false;
      value=await codexHistory.read(file,root,cursor,info.size,bytes=>{
        counters.sourceReads++;counters.sourceBytes+=bytes;
      });
    }
    const entry={ino:info.ino,size:info.size,mtimeMs:info.mtimeMs,value};
    states.set(file,entry);
    const completed=value.turns||[];
    const prior=prev?.value.turns?.at(-1);
    const index=prior?completed.findLastIndex(t=>t.turn===prior.turn):-1;
    const fresh=index>=0?completed.slice(index+1):prev && !prior?completed:completed.slice(-1);
    const completions=once?completed.slice(-1):fresh;
    if(!once && !prev && !initial && completed.length>1) {
      completions.unshift(...completed.slice(0,-1).filter(t=>Date.parse(t.end)>=connected));
    }
    const record=codexHistory.record(value,basename(root),{sessionMeter:true});
    if(!record || value.nestedWorkspace) return false;
    if(!once && !watcher) followFile(file,info.ino);
    // Keep the new byte cursor in memory for tool chatter. Only publish
    // and checkpoint a changed observation, never replay the same meter.
    if(!completions.length && !initial && prev && JSON.stringify(value.signals)===JSON.stringify(prev.value.signals) && JSON.stringify({...record,turns:null})===JSON.stringify({...codexHistory.record(prev.value,basename(root),{sessionMeter:true}),turns:null})) return false;
    current=file;
    if(!once && !watcher && !closed) followDirectory(dirname(file));
    let storage=same?'cached':'memory';
    const cacheRoot=await realpath(cache).catch(()=>resolve(cache));
    if(!same && !inside(root,cacheRoot) && !inside(resolve(home),cacheRoot)) {
      try {
        await mkdir(join(cache,'observe-v4'),{recursive:true,mode:0o700});
        // Preserve the cursor and deduplication state. Only the latest receipt
        // is needed to detect new completions after restart.
        const saved={...entry,value:{...value,turns:completed.slice(-1)}};
        counters.cacheBytesWritten+=await atomicJson(target,saved,true);
        counters.cacheWrites++;

        storage='saved';
      } catch { /* No permission changes. Keep the cursor in memory. */ }
    }
    report(record.total==null?'usage unknown':'observed',record,begin,cpu,storage,false,completions);
    return true;
  }
  // Some hosts reject recursive subscriptions. Watch rollout directories
  // separately and reconcile only the current date and known active paths.
  function followFile(file,ino) {
    if(closed || active.get(file)?.ino===ino) return;
    active.get(file)?.w.close();
    active.delete(file);
    if(active.size>=32) return;
    try {
      const w=subscribe(file,(event)=>{
        if(event==='rename') release();
        queue(null,file);
      });
      function release() {
        w.close();
        if(active.get(file)?.w===w) active.delete(file);
      }
      w.on('error',release);
      active.set(file,{w,ino});
      queue(null,file);
    } catch { /* Reconcile known paths on the next tick. */ }
  }
  function followDirectory(path) {
    if(closed || directoryDenied || local.has(path) || local.size>=64) return;
    try {
      const w=subscribe(path,(_,name)=>{
        if(name?.endsWith('.jsonl')) queue(null,join(path,name));
        else if(name && /^\d{2,4}$/.test(name)) void refresh();
      });
      local.set(path,w);
      w.on('error',err=>{w.close();local.delete(path);if(err.code==='EMFILE') directoryDenied=true;});
    } catch { /* Missing day or exhausted watcher quota. */ }
  }
  async function refresh(initial=false) {
    if(closed) return;
    if(!initial) {
      let readable=true;
      try {
        await readdir(dir);
        for(const [file,entry] of states) if(entry.value.session&&!entry.value.nestedWorkspace) {
          const handle=await open(file,'r');
          await handle.close();
        }
      } catch {readable=false;}
      const events=Object.create(null);
      for(const {value} of states.values()) {
        if(!value.session||value.nestedWorkspace) continue;
        const prior=events[value.session];
        if(!prior||(value.lastEvent||'')>=(prior.at||'')) events[value.session]={at:value.lastEvent,offset:value.offset,activeTurn:value.active?.turn??null};
      }
      heartbeat(readable,events);
    }
    const now=new Date();
    const day=join(dir,String(now.getFullYear()),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0'));
    for(const path of [dir,dirname(dirname(day)),dirname(day),day]) {
      if(await realpath(path).catch(()=>null)!==path) continue;
      if(!watcher) followDirectory(path);
      if(!initial && (path===dir || path===day)) {
        for(const name of await readdir(path).catch(()=>[]))
          if(name.endsWith('.jsonl') && !recent.has(join(path,name))) queue(null,join(path,name));
      }
    }
    for(const [file,mtime] of recent) {
      if(states.has(file)) {recent.delete(file);continue;}
      counters.metadataChecks++;
      const info=await lstat(file).catch(()=>null);
      if(!info) recent.delete(file);
      else if(info.mtimeMs!==mtime) queue(null,file);
    }
    for(const [file,entry] of states) {
      if(entry.value.session && !entry.value.nestedWorkspace) queue(null,file);
    }
  }
  function fallback() {
    watcher?.close();watcher=null;
    scope='limited';
    if(closed) return;
    followDirectory(dir);
    if(current) {
      followDirectory(dirname(current));
      followFile(current,states.get(current)?.ino);
    }
    void refresh(true);
    recovery??=setInterval(refresh,reconcileMs);
  }
  function queue(_,name) {
    if(closed || !name?.endsWith('.jsonl')) return;
    dirty.add(resolve(dir,name));
    if(timer) return;
    timer=setTimeout(()=>{
      timer=null;
      const batch=[...dirty];dirty.clear();
      chain=chain.then(async()=>{
        for(const file of batch) {
          try {await update(file);} catch {if(states.delete(file)) report('source unavailable');}
        }
      });
    },250);
  }
  const close=async()=>{closed=true;for(const t of deadlines.values()) clearTimeout(t);watcher?.close();clearInterval(recovery);for(const w of local.values()) w.close();for(const {w} of active.values()) w.close();clearTimeout(timer);await chain;};
  try {
    const base=join(home,'sessions');
    dir=await realpath(base).catch(()=>null);
    if(!dir && !once) {
      dir=resolve(base);
      fallback();
      report('source unavailable');
      return close;
    }
    if(!dir) throw Error('missing history');
    if(!once) {
      try {
        watcher=subscribe(dir,{recursive:true},queue);
        scope='directory';
        watcher.on('error',()=>{
          fallback();
          if(current) report('directory watch unavailable');
        });
      } catch {fallback();}
    }
    // One history inventory. Fallback reconciles a bounded set of directories.
    const files=(await readdir(dir,{recursive:true})).filter(f=>f.endsWith('.jsonl'));
    // Resume a bounded set of older chats when macOS denies directory events.
    if(!once && !watcher) {
      for(const f of files.slice().sort().reverse().slice(0,16)) {
        const file=join(dir,f);
        counters.metadataChecks++;
        const info=await lstat(file).catch(()=>null);
        if(info) recent.set(file,info.mtimeMs);
      }
    }
    if(!once && !watcher) {
      for(const f of files.sort().reverse()) {
        const path=dirname(join(dir,f));
        if(directoryDenied || local.size>=64) break;
        if(!local.has(path) && await realpath(path).catch(()=>null)===path) followDirectory(path);
      }
    }
    const matches=thread?files.filter(f=>f.endsWith(thread+'.jsonl')):[];
    if(!matches.length || !once) {
      // Resumed conversations may live under an older creation date.
      const modified=new Map();
      for(const f of files) {
        counters.metadataChecks++;
        try {modified.set(f,(await lstat(join(dir,f))).mtimeMs);} catch {}
      }
      files.sort((a,b)=>(modified.get(b)||0)-(modified.get(a)||0));
    }
    let found=false;
    for(const f of matches.length?[...matches,...files.filter(f=>!matches.includes(f))]:files) {
      try {if(await update(join(dir,f),true)) {
        found=true;
        if(once) return close;
      }
      if(found && states.size>=8) break;} catch {report('source unavailable');}
    }
    if(!once && !recovery) recovery=setInterval(refresh,reconcileMs);
    if(!found) report('no matching session');
  } catch {await close();report('source or watch unavailable');}
  return close;
}
