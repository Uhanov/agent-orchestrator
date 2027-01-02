import {createHash} from 'node:crypto';
import {mkdir,realpath} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {acquireLock,unlock,atomicJson,readJson} from './project.mjs';
import {observe} from './observe.mjs';

export async function observerService(project,{cache=process.env.AUTODEV_STATS_DIR||join(homedir(),'.cache','agent-orchestrator'),status=false,emit,...options}={}) {
  const root=await realpath(project);
  const dir=join(cache,'observer-'+createHash('sha256').update(root).digest('hex'));
  const file=join(dir,'status.json');
  const previous=await readJson(file).catch(()=>null);
  if(status) {
    if(!previous) return {health:'no stored observation'};
    let alive=false;
    try {process.kill(previous.pid,0);alive=true;} catch(e) {alive=e.code==='EPERM';}
    const active=Object.values(previous.events||{}).filter(x=>x.activeTurn).map(x=>x.activeTurn);
    const health=previous.health==='observing'&&!active.length?'idle':previous.health;
    return {...previous,active,health:!alive?'stopped':Date.now()-previous.checkedAt>90000?'stale':health};
  }
  const location=await realpath(cache).catch(()=>cache);
  if(location===root||location.startsWith(root+'/')) throw Error('Observer cache must be outside the project');
  await mkdir(dir,{recursive:true,mode:0o700});
  const lock={dir};
  try {await unlock(lock);} catch(e) {
    if(e.code!=='ENOENT') throw Error('Observer already running or lock unavailable. See observe --status');
  }
  const release=await acquireLock(lock);
  const state={pid:process.pid,health:'starting',startedAt:Date.now(),latest:previous?.latest,latestSample:previous?.latestSample,events:previous?.events||{}};
  let writes=Promise.resolve();
  function save() {
    state.checkedAt=Date.now();
    state.heartbeatAt=state.checkedAt;
    const snapshot=structuredClone(state);
    writes=writes.then(()=>atomicJson(file,snapshot,true)).catch(()=>console.error('Observer status write failed'));
  }
  const receive=r=>{
    state.health=r.session?r.storage==='memory'?'cache unavailable':'observing':r.status;
    if(r.session) state.sourceCheckedAt=Date.now();
    state.version=r.version;
    state.scope=r.scope;
    if(r.session && (r.lastEvent||'')>=(state.events[r.session]?.at||'')) state.events[r.session]={at:r.lastEvent,offset:r.offset,activeTurn:r.activeTurn,processedAt:Date.now()};
    for(const t of (r.latestCompleted?[r.latestCompleted]:r.completions)) if(!state.latest || t.end>state.latest.end || t.end===state.latest.end && t.turn!==state.latest.turn) {
      state.latest=t;
      state.latestSample={version:r.version,observerMs:r.observerMs,overhead:r.overhead};
    }
    state.overhead=r.overhead;
    save();
    emit(r);
  };
  save();
  try {
    const stop=await observe(root,{...options,cache,emit:receive,heartbeat:(ok,events)=>{
      state.sourceCheckedAt=Date.now();
      state.heartbeatAt=state.sourceCheckedAt;
      if(ok) for(const key of Object.keys(state.events)) if(!events[key]) delete state.events[key];
      for(const [key,event] of Object.entries(events)) if(state.events[key]?.offset!==event.offset) state.events[key]={...event,processedAt:Date.now()};
      if(!ok) state.health='source unavailable';
      else if(state.health==='source unavailable') state.health=Object.keys(events).length?'observing':'waiting for readable events';
      save();
    }});
    return async()=>{await stop();state.health='stopped';save();await writes;await release();};
  } catch(e) {await release();throw e;}
}
