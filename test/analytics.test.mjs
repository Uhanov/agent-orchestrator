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
  assert.equal((await read()).records[0].total,21);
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
  assert.deepEqual(result.records.map(x=>x.total).sort((a,b)=>a-b),[10,21]);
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
