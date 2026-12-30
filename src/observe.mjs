import { watch } from 'node:fs';
import { lstat, mkdir, readFile, readdir, realpath } from 'node:fs/promises';
import { join, resolve, relative, isAbsolute, sep, basename } from 'node:path';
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
  thread=process.env.CODEX_THREAD_ID, emit=console.log, once=false
}={}) {
  const started=performance.now(), initialCPU=process.cpuUsage();
  const root=await realpath(project);
  const counters={sourceReads:0,sourceBytes:0,cacheReads:0,cacheWrites:0,cacheBytesWritten:0,metadataChecks:0};
  const states=new Map(), dirty=new Set();
  let dir,watcher,timer,current,scope=once?'snapshot':'unavailable',closed=false,chain=Promise.resolve();
  function report(status,record=null,begin=started,cpu=initialCPU,storage=null) {
    const used=process.cpuUsage(cpu);
    emit({mode:'passive',status,scope,session:record?.session??null,threadMatch:thread&&record?thread===record.session:null,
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
    const target=join(cache,'observe-v1',key+'.json');
    let prev=states.get(file);
    if(!prev) {
      counters.cacheReads++;
      try {prev=JSON.parse(await readFile(target,'utf8'));} catch {}
    }
    const same=prev?.ino===info.ino && prev.size===info.size && prev.mtimeMs===info.mtimeMs;
    if(same && !initial && states.has(file)) return false;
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
    const record=codexHistory.record(value,basename(root));
    if(!record) return false;
    // Keep the new byte cursor in memory for tool chatter. Only publish
    // and checkpoint a changed observation, never replay the same meter.
    if(!initial && prev && JSON.stringify(record)===JSON.stringify(codexHistory.record(prev.value,basename(root)))) return false;
    current=file;
    if(!once && !watcher && !closed) followFile();
    let storage=same?'cached':'memory';
    const cacheRoot=await realpath(cache).catch(()=>resolve(cache));
    if(!same && !inside(root,cacheRoot) && !inside(resolve(home),cacheRoot)) {
      try {
        await mkdir(join(cache,'observe-v1'),{recursive:true,mode:0o700});
        await atomicJson(target,entry);
        counters.cacheWrites++;
        counters.cacheBytesWritten+=Buffer.byteLength(JSON.stringify(entry,null,2))+1;
        storage='saved';
      } catch { /* No permission changes. Keep the cursor in memory. */ }
    }
    report(record.total==null?'usage unknown':'observed',record,begin,cpu,storage);
    return true;
  }
  // Some sandboxed macOS clients allow file notifications but no directory
  // subscriptions. Follow that one session and disclose the narrower scope.
  function followFile() {
    scope='unavailable';
    if(!current || closed) return;
    const file=current;
    try {
      watcher=watch(file,()=>queue(null,file));
      scope='session';
      watcher.on('error',()=>{scope='unavailable';report('watch unavailable');void close();});
      queue(null,file);
    } catch {report('watch unavailable');}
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
          try {await update(file);} catch {states.delete(file);report('source unavailable');}
        }
      });
    },250);
  }
  const close=async()=>{closed=true;watcher?.close();clearTimeout(timer);await chain;};
  try {
    dir=await realpath(join(home,'sessions'));
    if(!once) {
      try {
        watcher=watch(dir,{recursive:true},queue);
        scope='directory';
        watcher.on('error',()=>{
          watcher?.close();watcher=null;
          followFile();
          if(current) report('directory watch unavailable');
        });
      } catch {scope='unavailable';}
    }
    // One directory inventory, then only files named by OS notifications.
    const files=(await readdir(dir,{recursive:true})).filter(f=>f.endsWith('.jsonl'));
    const matches=thread?files.filter(f=>f.endsWith(thread+'.jsonl')):[];
    if(!matches.length) {
      // Resumed conversations may live under an older creation date.
      const modified=new Map();
      for(const f of files) {
        counters.metadataChecks++;
        try {modified.set(f,(await lstat(join(dir,f))).mtimeMs);} catch {}
      }
      files.sort((a,b)=>(modified.get(b)||0)-(modified.get(a)||0));
    }
    for(const f of matches.length?matches:files) {
      try {if(await update(join(dir,f),true)) return close;} catch {report('source unavailable');}
    }
    report('no matching session');
  } catch {await close();report('source or watch unavailable');}
  return close;
}
