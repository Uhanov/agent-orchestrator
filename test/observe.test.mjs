import test from 'node:test';
import assert from 'node:assert/strict';
import {ChildProcess} from 'node:child_process';
import {mkdtemp,realpath,mkdir,readFile,writeFile,appendFile,readdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {observe} from '../src/observe.mjs';

const line=e=>JSON.stringify(e)+'\n';
const event=(usage,ordinal,cumulative=true)=>line({ordinal,type:'event_msg',payload:{type:'token_count',
  info:{[cumulative?'total_token_usage':'last_token_usage']:{input_tokens:usage,cached_input_tokens:2,output_tokens:1}}}});
async function fixture(t) {
  const dir=await realpath(await mkdtemp(join(tmpdir(),'passive-')));
  const root=join(dir,'project'),home=join(dir,'history'),cache=join(dir,'cache');
  await mkdir(root);
  await writeFile(join(root,'user.txt'),'original');
  const file=join(home,'sessions','rollout-chat.jsonl');
  const events=[];
  const options={home,cache,thread:'chat',emit:r=>events.push(r)};
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const init=async data=>{
    await mkdir(join(home,'sessions'),{recursive:true});
    await writeFile(file,line({type:'session_meta',payload:{id:'chat',cwd:root,base_instructions:'SECRET'}})+data);
  };
  return {file,root,events,options,init};
}

test('passive observation reads only appended events with no dispatch, prompt, tests or worktree',async t=>{
  const {root,init,file,options,events}=await fixture(t);
  await init(event(10,1));
  const spawn=t.mock.method(ChildProcess.prototype,'spawn',()=>{throw Error('unexpected child');});
  const first=await readFile(file,'utf8');
  let notify;
  const next=new Promise(resolve=>{notify=resolve;});
  options.emit=r=>{events.push(r);if(r.sessionUsage?.total===21) notify();};
  const close=await observe(root,options);
  t.after(close);
  assert.equal(events.at(-1).threadMatch,true);
  const added=event(20,2)+event(20,2);
  await appendFile(file,added);
  let timer;
  try {
    await Promise.race([next,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('missing notification')),4000);})]);
  } finally {clearTimeout(timer);await close();}
  const r=events.at(-1);
  assert.deepEqual(r.sessionUsage,{input:20,cached:2,uncached:18,output:1,total:21});
  assert.equal(r.overhead.sourceBytes,Buffer.byteLength(first+added)+3*128);
  for(const key of ['agentCalls','promptBytes','checks','worktrees']) assert.equal(r.overhead[key],0);
  assert.equal(spawn.mock.callCount(),0);
  assert.deepEqual(await readdir(root),['user.txt']);
  assert.equal(await readFile(join(root,'user.txt'),'utf8'),'original');
  assert.equal(await readFile(file,'utf8'),first+added);
  await observe(root,{...options,once:true});
  assert.equal(events.at(-1).overhead.sourceBytes,0);
  assert.equal(events.at(-1).overhead.cacheWrites,0);
  assert.doesNotMatch(JSON.stringify(events),/SECRET/);
});

test('passive missing source, ambiguous increments and counter resets stay unknown',async t=>{
  const {root,init,options,events}=await fixture(t);
  const read=async()=>{await observe(root,{...options,once:true});return events.at(-1).sessionUsage;};
  assert.equal(await read(),null);
  await init(event(8,1,false)+event(8,1,false)+event(5,2,false));
  assert.equal((await read()).total,15);
  await init(event(8,1,false)+event(8,2)+event(9,3));
  assert.equal((await read()).total,10);
  await init(event(10,1)+event(2,2));
  assert.equal((await read()).total,null);
  await init(event(8,undefined,false));
  assert.equal((await read()).total,null);
});

test('local directory fallback follows simultaneous chats, replacement and ambiguous workspaces',async t=>{
  const {watch}=await import('node:fs');
  const {root,init,file,options,events}=await fixture(t);
  await init(event(10,1));
  const other=join(options.home,'sessions','second.jsonl');
  const session=(id,cwd,n)=>line({type:'session_meta',payload:{id,cwd}})+event(n,1);
  const close=await observe(root,{...options,reconcileMs:350,subscribe(path,...args){
    if(args[0]?.recursive) throw Error('recursive watch denied');
    return watch(path,...args);
  }});
  t.after(close);
  assert.equal(events[0].scope,'limited');
  const waitFor=async predicate=>{
    for(let i=0;i<80;i++) {
      if(events.some(predicate)) return;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.fail('missing change');
  };
  await mkdir(join(root,'nested'));
  await writeFile(other+'.jsonl',session('ambiguous',join(root,'nested'),999));
  await writeFile(other,session('two',root,30));
  await appendFile(file,event(20,2));
  await waitFor(r=>r.session==='chat' && r.sessionUsage.total===21);
  await waitFor(r=>r.session==='two' && r.sessionUsage.total===31);
  await rm(other);
  await writeFile(other,session('three',root,40));
  await waitFor(r=>r.session==='three' && r.sessionUsage.total===41);
  assert.ok(!events.some(r=>r.session==='ambiguous'));
  assert.equal(events.filter(r=>r.session==='two').length,1);
});

test('observation recovers after missing history without launching a client',async t=>{
  const {root,init,options,events}=await fixture(t);
  const close=await observe(root,{...options,reconcileMs:350,subscribe(){throw Error('denied');}});
  t.after(close);
  assert.equal(events[0].status,'source unavailable');
  await init(event(10,1));
  for(let i=0;i<60 && events.length===1;i++) await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(events.at(-1).session,'chat');
  assert.equal(events.at(-1).sessionUsage.total,11);
});

test('Guardian notifies once per repeated check and keeps session and turn meters separate',async t=>{
  const {root,init,file,options,events}=await fixture(t);
  const tool=n=>line({type:'event_msg',payload:{type:'exec_command_begin',call_id:String(n),command:['npm test']}})+
    line({type:'event_msg',payload:{type:'exec_command_end',call_id:String(n),exit_code:0,aggregated_output:'secret'}});
  await init(event(10,1)+line({type:'event_msg',timestamp:new Date().toISOString(),payload:{type:'task_started',turn_id:'t'}})+
    event(20,2)+event(20,2)+tool(1)+tool(2));
  const close=await observe(root,options);
  t.after(close);
  assert.equal(events[0].guardian.raw,10);
  assert.equal(events[0].guardian.notify,true);
  await appendFile(file,tool(3));
  for(let i=0;i<60 && events.length===1;i++) await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(events.at(-1).guardian.rechecks,2);
  assert.equal(events.at(-1).guardian.notify,false);
  assert.equal(events.at(-1).sessionUsage.total,21);
  assert.doesNotMatch(JSON.stringify(events),/secret/);
});

const msg=(type,turn_id,task_id)=>line({type:'event_msg',payload:{type,turn_id,task_id}});
test('automatic terminal receipts survive reconnect and isolate tasks and child costs',async t=>{
  const {root,init,file,options,events}=await fixture(t);
  await init(event(10,1)+msg('task_started','a','one')+event(20,2));
  await observe(root,{...options,once:true});
  assert.deepEqual(events.at(-1).completions,[]);
  const close=await observe(root,options);
  t.after(close);
  await appendFile(file,event(20,2)+line({type:'event_msg',payload:{type:'collab_agent_spawn_end',new_thread_id:'child'}})+
    msg('task_complete','a')+msg('task_started','b','one')+event(35,3)+msg('task_complete','b')+
    msg('task_started','c','two')+event(4,4,false)+event(4,4,false)+msg('turn_aborted','c'));
  for(let i=0;i<60&&!events.at(-1).completions.length;i++) await new Promise(resolve=>setTimeout(resolve,50));
  const rows=events.at(-1).completions;
  assert.deepEqual(rows.map(r=>r.total),[10,15,5]);
  assert.equal(rows[0].children,1);
  assert.equal(rows[0].childTokens,null);
  assert.equal(rows[2].status,'cancelled');
  const {linkedTasks}=await import('../src/analytics.mjs');
  assert.deepEqual(linkedTasks(rows).map(t=>t.total),[25,5]);
  await close();
  await observe(root,{...options,once:true});
  assert.equal(events.at(-1).completions[0].turn,'c');
  assert.equal(events.at(-1).overhead.sourceBytes,0);
});
test('late cumulative baseline, reset and missing usage stay unknown',async t=>{
  const {root,init,options,events}=await fixture(t);
  for(const data of [event(10,1),'',event(30,2)+event(10,3)]) {
    await init(msg('task_started','x')+data+msg('task_complete','x'));
    await observe(root,{...options,once:true});
    const [r]=events.at(-1).completions;
    assert.equal(r.total,null);
    assert.ok(r.unknown.tokens);
  }
});

test('persistent observer recovers silent notifications and downtime, rejects duplicates, serves offline status',async t=>{
  const {observerService}=await import('../src/observerService.mjs');
  const {root,init,file,options,events}=await fixture(t);
  await init(event(10,1)+msg('task_started','first'));
  const opts={...options,reconcileMs:100,subscribe:()=>({on(){},close(){}})};
  const status=()=>observerService(root,{cache:opts.cache,status:true});
  const stop=await observerService(root,opts);
  try {
    await assert.rejects(observerService(root,opts),/already running/);
    await appendFile(file,event(30,2)+msg('task_complete','first'));
    for(let i=0;i<60&&!(await status()).latest;i++) await new Promise(resolve=>setTimeout(resolve,50));
    const live=await status();
    assert.equal(live.latest.total,20);
    assert.ok(live.heartbeatAt && live.sourceCheckedAt);
    assert.equal(live.health,'idle');
    assert.deepEqual(live.active,[]);
    assert.equal(events.at(-1).overhead.agentCalls,0);
  } finally {await stop();}
  await appendFile(file,msg('task_started','second')+event(40,3)+msg('task_complete','second'));
  const restart=await observerService(root,opts);
  await restart();
  await rm(file);
  const state=await status();
  assert.equal(state.latest.turn,'second');
  assert.equal(state.latest.total,10);
  assert.equal(state.health,'stopped');
});
