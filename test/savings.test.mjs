import test from 'node:test';
import assert from 'node:assert/strict';
import {savingsAnalytics} from '../src/savings.mjs';
const base={project:'p',provider:'agent',model:'m',effort:'low',kind:'ui',complexity:'low',domains:['ui'],status:'ready',accepted:true,failed:0,passed:1,partial:false,attribution:'linked',input:90,cached:40,output:10,total:100,durationMs:1000,start:'2026-01-01',strategy:'Native',source:'codex'};
const target={...base,session:'run',task:'target',start:'2026-02-01',strategy:'Managed Direct',source:'orchestrator',total:120,input:110,durationMs:1200};
const prior=Array.from({length:5},(_,i)=>({...base,session:'s'+i,task:'t'+i}));
test('historical comparisons require matching accepted independent evidence and preserve negative savings',()=>{
 let x=savingsAnalytics([...prior,target]);
 assert.equal(x.tasks[0].tokensSaved,-20);assert.equal(x.tasks[0].tokensSavedPercent,-20);assert.equal(x.tasks[0].timeSavedMs,-200);assert.equal(x.tasks[0].sample,5);
 assert.equal(savingsAnalytics([...prior.slice(1),target]).tasks[0].source,'Not measured');
 assert.equal(savingsAnalytics([...prior,{...target,model:'other'}]).tasks[0].baselineTokens,null);
 assert.equal(savingsAnalytics([...prior,{...target,accepted:null}]).tasks[0].baselineTokens,null);
 assert.equal(savingsAnalytics([...prior,{...target,partial:true}]).tasks[0].tokensSaved,null);
 const rates={currency:'USD',models:{m:{input:2,cached:1,output:3}}};
 x=savingsAnalytics([...prior,target],{rates});assert.ok(x.tasks[0].costSaved<0);
});
test('paired benchmarks require matching inputs and successful independent checks',()=>{
 const row={id:'a',round:1,tree:'tree',taskHash:'task',check:true,acceptance:true,regression:true,scope:true,success:true,total:100,ms:100,calls:1};
 const benchmark={plan:{image:'image',commit:'revision',count:2,calls:1,minutes:1,tokens:1000,schedule:[{id:'a',round:1,mode:'Baseline'},{id:'a',round:1,mode:'Orchestrator'}]},environment:{agentVersion:'agent-1',startedAt:'2026-01-01'},rows:[{...row,mode:'Baseline'},{...row,mode:'Orchestrator',total:120,ms:110}]};
 assert.equal(savingsAnalytics([],{benchmark}).benchmarkPairs[0].tokensSaved,-20);
 benchmark.rows[1].acceptance=false;assert.equal(savingsAnalytics([],{benchmark}).benchmarkPairs.length,0);
 benchmark.rows[1].acceptance=true;benchmark.rows[1].tree='different';assert.equal(savingsAnalytics([],{benchmark}).benchmarkPairs.length,0);
});
