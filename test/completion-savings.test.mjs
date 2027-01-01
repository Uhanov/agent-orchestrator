import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,basename} from 'node:path';
import {completionSavings} from '../src/completionSavings.mjs';
import {runMetrics,analyze} from '../src/analytics.mjs';
import {formatSavings} from '../src/presentation.mjs';
const task={kind:'fix',title:'fix css',domains:['ui'],paths:['a.css'],acceptance:[{scope:'inspection'}]};
const state={id:'run-1',goal:{id:'goal-1'},status:'ready',createdAt:'2026-02-01',completedAt:'2026-02-02',execution:{mode:'Direct',task},tasks:[task],config:{codex:{command:['codex','--effort','low'],models:{}}},gateHistory:[{stage:'final',checks:[{passed:true}]}],agentUsage:[{role:'developer',known:true,model:'m',inputTokens:110,cachedInputTokens:40,outputTokens:10}],agentCalls:1,reportedTokens:120,unknownUsageCalls:0,analyticsVersion:1};
test('completion reuses owner-confirmed native evidence without model calls',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'saving-completion-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const project={root:dir,dir},record=runMetrics(state,basename(dir));
 let calls=0;const native=Array.from({length:5},(_,i)=>({...record,source:'codex',strategy:'Native',session:'s'+i,task:null,start:'2026-01-01',total:100,input:90,output:10,durationMs:1000,accepted:null,kind:null,domains:null,complexity:null,passed:null,failed:null,status:null}));
 const labels=Object.fromEntries(native.map((r,i)=>['codex:'+r.session,{task:'t'+i,accepted:true,status:'ready',kind:'fix',domains:['ui'],complexity:'low',passed:1,failed:0}]));
 const collectHistory=async()=>{calls++;return {records:native}};
 const missing=await completionSavings(project,state,{collectHistory});assert.equal(missing.source,'Not measured');assert.equal(calls,0);
 await writeFile(join(dir,'analytics-labels.json'),JSON.stringify(labels));
 const savings=await completionSavings(project,state,{collectHistory});assert.equal(calls,1);assert.equal(savings.tokensSaved,-20);assert.equal(savings.sample,5);assert.match(savings.confidence,/provisional/);assert.match(formatSavings(savings),/-20 tokens/);
 const blocked=await completionSavings(project,{...state,status:'blocked'},{collectHistory});assert.equal(blocked.source,'Not measured');assert.equal(calls,1);
});

test('owner labels cannot overwrite managed gate results',()=>{
 const r=runMetrics({...state,id:'rejected',status:'blocked',blockedAt:'2026-02-02',gateHistory:[{stage:'final',checks:[{passed:false}]}]},'project');
 const result=analyze([r],{labels:{'orchestrator:rejected':{passed:1,failed:0,kind:'docs',domains:['docs']}}});
 assert.equal(result.tasks[0].failed,1);assert.equal(result.tasks[0].kind,'fix');assert.deepEqual(result.tasks[0].domains,['ui']);
});
