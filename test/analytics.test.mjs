import test from 'node:test';
import assert from 'node:assert/strict';
import {appendFile,mkdir,mkdtemp,readFile,readdir,writeFile,rm,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as zlib from 'node:zlib';
import {collect,analyze,checkoutRecords,runMetrics} from '../src/analytics.mjs';
import {git} from '../src/process.mjs';

test('saved Checkout evidence is paired separately from descriptive statistics',async()=>{
  const data=await checkoutRecords();
  const result=analyze(data,{compare:true});
  assert.deepEqual(result.tasks.map(t=>[t.total,t.uncached,t.calls]),[[52951,8135,1],[57245,14572,1]]);
  assert.equal(result.pairs[0].overheadPercent,8.11);
  assert.equal(result.pairs[0].identical,true);
  assert.equal(result.summary.acceptanceKnown,0);
  assert.equal(result.summary.tokensPerAccepted,null);
});

test('read-only rollout import, cumulative and incremental usage, cache, labels and privacy',async t=>{
  const root=await mkdtemp(join(tmpdir(),'stats-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await git(root,'init');
  const home=join(root,'history'),cache=join(root,'cache');
  const read=()=>collect(root,{home,cache});
  const dir=join(home,'sessions');
  await mkdir(dir,{recursive:true});
  const meta=session=>({type:'session_meta',payload:{id:session,cwd:root,timestamp:'2026-12-01',base_instructions:'SECRET_MESSAGE'}});
  const event=(type,props={})=>({type:'event_msg',payload:{type,...props}});
  const usage=(n,key='total_token_usage')=>event('token_count',{info:{[key]:{input_tokens:n,cached_input_tokens:2,output_tokens:1}}});
  const lines=rows=>rows.map(row=>JSON.stringify(row)).join('\r\n')+'\r\n';
  const file=join(dir,'a.jsonl');
  const first=lines([meta('a'),event('task_started',{turn_id:'t'}),event('user_message',{message:'SECRET_MESSAGE'}),
    {type:'turn_context',payload:{model:'gpt-6-luna',effort:'low'}},usage(10),usage(10),usage(20)]);
  await writeFile(file,first);
  assert.equal((await read()).records[0].total,null);
  const end=lines([event('task_complete',{turn_id:'t',duration_ms:25})]);
  await appendFile(file,end.slice(0,20));
  assert.equal((await read()).records[0].partial,true);
  await appendFile(file,end.slice(20));
  await copyFile(file,join(dir,'duplicate.jsonl'));
  const increment={...usage(4,'last_token_usage'),ordinal:1};
  const b=lines([meta('b'),increment,increment,{...increment,ordinal:2}]);
  await writeFile(join(dir,zlib.zstdCompressSync?'b.jsonl.zst':'b.jsonl'),zlib.zstdCompressSync?.(b)??b);
  const result=await read();
  assert.equal(result.diagnostics.duplicates,1);
  assert.deepEqual(result.records.map(x=>x.total).sort((a,b)=>a-b),[null,10]);
  assert.equal(result.records.find(r=>r.session==='a').durationMs,25);
  const again=await read();
  assert.deepEqual(result.records,again.records);
  assert.equal(again.diagnostics.processed,0);
  assert.equal(analyze(result.records).tasks.length,2);
  assert.equal(analyze(result.records,{period:'1d',now:Date.parse('2026-12-05')}).tasks.length,0);
  assert.equal(await readFile(file,'utf8'),first+end);
  assert.doesNotMatch(await readFile(join(cache,(await readdir(cache))[0]),'utf8'),/SECRET_MESSAGE|base_instructions/);
});

test('task lifecycle includes failed attempts, without implying owner acceptance',()=>{
  const attempt=(n,status)=>runMetrics({id:'s'+n,goal:{id:'stable'},status,createdAt:'2026-01-0'+n,
    [status==='ready'?'completedAt':'blockedAt']:'2026-01-0'+n,agentUsage:[{known:true,inputTokens:10,cachedInputTokens:3,outputTokens:2}],
    agentCalls:1,reportedTokens:12,unknownUsageCalls:0,execution:{mode:'Standard'},analyticsVersion:1,blockCount:n===1?1:0},'demo');
  const rows=[attempt(1,'blocked'),attempt(2,'ready')];
  const result=analyze(rows,{labels:{'orchestrator:s2':{accepted:true}}});
  assert.equal(result.tasks.length,1);
  assert.equal(result.summary.tokensPerAccepted,24);
  assert.equal(result.summary.firstPassRate,0);
  assert.equal(result.summary.blocks,1);
  assert.equal(analyze(rows).summary.acceptanceKnown,0);
  assert.equal(runMetrics({unknownUsageCalls:1,reportedTokens:0},'demo').total,null);
});

test('stats CLI returns JSON for the archived comparison without a provider',async()=>{
  const {execFileSync}=await import('node:child_process');
  const r=JSON.parse(execFileSync(process.execPath,['src/cli.mjs','stats','--checkout','--compare','--format','json']));
  assert.equal(r.pairs[0].delta,4294);
  assert.equal(r.summary.tokens.median,55098);
  assert.equal(r.summary.acceptanceKnown,0);
  assert.equal(r.cohorts[0].evidence.level,'insufficient');
  const chat=execFileSync(process.execPath,['src/cli.mjs','stats','--checkout','--compare','--format','chat'],{encoding:'utf8'});
  assert.match(chat,/^## Execution Analytics/);
  assert.doesNotMatch(chat,/\u001b\[/);
  assert.match(chat,/one controlled pair; not a population estimate/);
});

test('unknown usage, unlinked goals and mixed model cohorts cannot prove savings',async()=>{
  const [a,b]=await checkoutRecords();
  const unknown=runMetrics({id:'run3',status:'blocked',unknownUsageCalls:1,reportedTokens:5,agentCalls:2,
    execution:{mode:'Full'},goal:{title:'private'},agentUsage:[{known:true,inputTokens:4,outputTokens:1}]},'checkout');
  const report=analyze([a,{...b,model:'other'},unknown],{compare:true});
  assert.equal(report.pairs.length,0);
  assert.equal(report.tasks.length,3);
  assert.equal(report.summary.tokens.known,2);
  assert.equal(report.tasks[2].total,null);
  assert.equal(report.tasks[2].input,null);
  assert.doesNotMatch(JSON.stringify(report),/private/);
});

test('execution metrics separate orchestration overhead, provider work and Skill states',()=>{
  const record=runMetrics({id:'run-evidence',status:'ready',createdAt:'2026-01-01T00:00:00Z',completedAt:'2026-01-01T00:00:02Z',
    agentCalls:1,reportedTokens:12,unknownUsageCalls:0,agentUsage:[{role:'developer',known:true,reportedTokens:12,inputTokens:10,cachedInputTokens:4,outputTokens:2,
      promptBytes:123,toolCalls:3,skillsSupplied:[{id:'frontend'}],skillsUsed:['frontend'],model:'model-a'}],
    execution:{mode:'Direct',selectedSkills:['frontend'],task:{kind:'fix',domains:['ui']}},tasks:[{kind:'fix',domains:['ui'],acceptance:[{scope:'unit'}]}],
    gateHistory:[{stage:'final',checks:[{passed:true,reused:false}]}],verificationMs:20,orchestratorOverhead:{cpuMs:7,rssBytes:4096}},'cart');
  assert.equal(record.strategy,'Managed Direct');
  assert.equal(record.input,10);
  assert.equal(record.cached,4);
  assert.equal(record.uncached,6);
  assert.equal(record.output,2);
  assert.equal(record.toolCalls,3);
  assert.equal(record.promptBytes,123);
  assert.equal(record.cpuMs,7);
  assert.equal(record.rssBytes,4096);
  assert.deepEqual(record.selected,['frontend']);
  assert.deepEqual(record.supplied,['frontend']);
  assert.deepEqual(record.used,['frontend']);
});

test('recommendations stay baseline below five owner-accepted observations and distinguish explicit acceptance',()=>{
  const rows=[];
  for(let i=0;i<4;i++) rows.push({source:'orchestrator',session:'d'+i,task:'d'+i,project:'cart',strategy:'Managed Direct',mode:'Direct',
    model:'model-a',effort:'low',complexity:'low',kind:'ui',domains:['ui'],parallelism:'sequential',status:'ready',accepted:true,total:100,partial:false,start:'2026-01-01'});
  for(let i=0;i<5;i++) rows.push({source:'orchestrator',session:'s'+i,task:'s'+i,project:'cart',strategy:'Managed Standard',mode:'Standard',
    model:'model-a',effort:'low',complexity:'low',kind:'ui',domains:['ui'],parallelism:'sequential',status:'ready',accepted:true,total:200,partial:false,start:'2026-01-01'});
  const sparse=analyze(rows);
  assert.equal(sparse.recommendations[0].action,'keep deterministic routing');
  assert.equal(sparse.summary.acceptanceKnown,9);
  rows.push({source:'orchestrator',session:'d4',task:'d4',project:'cart',strategy:'Managed Direct',mode:'Direct',model:'model-a',effort:'low',
    complexity:'low',kind:'ui',domains:['ui'],parallelism:'sequential',status:'ready',accepted:true,total:100,partial:false,start:'2026-01-01'});
  const evidence=analyze(rows);
  assert.equal(evidence.recommendations[0].action,'consider Managed Direct');
  assert.equal(evidence.recommendations[0].applied,false);
});

test('linked external completion retains failed costs and excludes the rest of the parent session',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'handoff-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {codexHistory}=await import('../src/analytics.mjs');
  const root=await (await import('node:fs/promises')).realpath(dir);
  const run='20261230092404-61cadcfd';
  const event=(type,props)=>({type:'event_msg',timestamp:'2026-12-30T09:00:00Z',payload:{type,...props}});
  const count=n=>event('token_count',{info:{total_token_usage:{input_tokens:n,output_tokens:1}}});
  const data=[{type:'session_meta',payload:{id:'parent',cwd:root}},count(100),
    event('task_started',{turn_id:'t'}),count(130),
    event('task_complete',{turn_id:'t',duration_ms:500,last_agent_message:'SECRET_MESSAGE '+run}),count(180)]
    .map(x=>JSON.stringify(x)).join('\n')+'\n';
  const file=join(root,'history.jsonl');
  await writeFile(file,data);
  const cache=await codexHistory.read(file,root,null,Buffer.byteLength(data));
  assert.doesNotMatch(JSON.stringify(cache),/SECRET_MESSAGE/);
  const parent=codexHistory.record(cache,'demo');
  const blocked=runMetrics({id:run,status:'blocked',createdAt:'2026-12-30T09:00:00Z',blockedAt:'2026-12-30T09:06:00Z',
    reportedTokens:287351,agentCalls:2,unknownUsageCalls:1,execution:{mode:'Full'},
    agentUsage:[{role:'planner',known:true,inputTokens:285373,cachedInputTokens:240924,outputTokens:1978},
      {role:'developer',known:false,reportedTokens:0}]},'demo');
  const labels={['orchestrator:'+run]:{task:'repair',completion:{session:'parent',turn:'t',checks:'passed'}}};
  assert.equal(analyze([blocked,parent]).tasks[0].status,'blocked');
  const result=analyze([blocked,parent],{labels});
  const [task]=result.tasks;
  assert.equal(task.runStatus,'blocked');
  assert.equal(task.status,'completed-externally');
  assert.equal(task.blocks,1);
  assert.equal(task.durationMs,360000);
  assert.equal(task.total,null);
  assert.equal(task.receipts[1].total,null);
  assert.equal(task.knownTokens,287351);
  assert.equal(task.knownLifecycleTokens,null);
  labels['orchestrator:'+run].completion.coverage='exclusive';
  assert.equal(analyze([blocked,parent],{labels}).tasks[0].knownLifecycleTokens,null);
  const metered={...blocked,total:287351};
  assert.equal(analyze([metered,parent]).summary.tokens.sum,30);
  const exclusive=analyze([metered,parent,parent],{labels});
  assert.equal(exclusive.tasks[0].knownLifecycleTokens,287381);
  assert.equal(exclusive.summary.tokens.sum,287381);
  labels['orchestrator:'+run].completion.coverage='inclusive';
  const inclusive=analyze([{...metered,total:20,knownTokens:20},parent],{labels});
  assert.equal(inclusive.tasks[0].knownLifecycleTokens,30);
  assert.equal(inclusive.summary.tokens.sum,30);
  assert.equal(task.external.checks,'passed');
  assert.equal(task.accepted,null);
  assert.equal(result.summary.tokensPerAccepted,null);
  assert.equal(result.summary.blockedOutcomes,1);
  assert.equal(result.summary.tokens.sum,30);
});

test('split rollouts retain independent turns, missing opening is unknown and large bounded deltas survive',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'turn-history-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await git(dir,'init');
  const home=join(dir,'history'),cache=join(dir,'cache');
  await mkdir(join(home,'sessions'),{recursive:true});
  const msg=(type,props)=>({type:'event_msg',timestamp:'2027-01-02T10:00:00Z',payload:{type,...props}});
  const meter=n=>msg('token_count',{info:{total_token_usage:{input_tokens:n-1,cached_input_tokens:0,output_tokens:1}}});
  const file=async(name,turn_id,n,opening)=>writeFile(join(home,'sessions',name+'.jsonl'),
    [{type:'session_meta',payload:{id:'shared',cwd:dir}},...(opening?[meter(opening)]:[]),msg('task_started',{turn_id}),
    meter(n),meter(n),msg('task_complete',{turn_id,duration_ms:21000})].map(x=>JSON.stringify(x)).join('\n')+'\n');
  await file('a','first',1488727408);
  await file('b','second',1436878329);
  await file('c','large',1488727508,100);
  await file('copy','large',1488727508,100);
  const {history}=await import('../src/analytics.mjs');
  const data=analyze((await collect(dir,{home,cache})).records,{compare:true});
  assert.equal(history(data,{recent:'10'}).length,3);
  assert.equal(history(data,{task:'first'})[0].unknown.tokens,'missing opening counter');
  assert.equal(history(data,{task:'second'})[0].total,null);
  assert.equal(history(data,{task:'large'})[0].total,1488727408);
  assert.equal(data.cohorts[0].tokens.known,0);
  assert.equal(data.summary.tokens.sum,null);
});
