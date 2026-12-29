import test from 'node:test';
import assert from 'node:assert/strict';
import {resourceConfig,route,taskLevel,createResourceState,recordCall,rejectCandidate,repeatedCandidate,compactReceipts,resourcePrompt} from '../src/resources.mjs';
const models={economy:'small',standard:'mid',advanced:'large',premium:'best'};
const config=resourceConfig({models});
const docs={title:'Update guide',description:'Clarify wording',kind:'docs',acceptance:[{scope:'inspection'}]};
test('owner config rejects malformed tiers and nonmonotone budgets',()=>{
  assert.throws(()=>resourceConfig({models:{economy:'small'}}));
  assert.throws(()=>resourceConfig({models,taskTokens:{low:90000}}));
  assert.throws(()=>resourceConfig({models,visualTarget:80}));
  assert.equal(resourceConfig(undefined),undefined);
});
test('routing is conservative, risk overrides economy and actual paths override plan',()=>{
  assert.equal(route(config,{role:'developer',task:docs}).tier,'economy');
  assert.equal(route(config,{role:'developer',task:{...docs,kind:'fix'}}).tier,'standard');
  assert.equal(route({...config,mode:'economy'},{role:'developer',task:docs,paths:['src/auth/session.js']}).tier,'premium');
  assert.equal(route(config,{role:'developer',task:docs,goal:{title:'Fix billing'}}).tier,'premium');
  assert.equal(route(config,{role:'developer',task:docs,attempt:2}).tier,'advanced');
  assert.equal(route({...config,mode:'quality-first'},{role:'developer',task:docs}).tier,'standard');
  assert.equal(taskLevel({...docs,domains:['integration']}),'high');
  assert.equal(route(config,{role:'reviewer',task:docs,minimumLevel:'critical'}).tier,'premium');
});
test('cross-run median excludes blocked, incompatible and unknown samples; only adjusts warning',()=>{
  const call={taskIndex:0,level:'low',tier:'economy',model:models.economy,tokens:100,known:true};
  const good={status:'ready',tasks:[docs],completed:[{}],resources:{calls:[call]}};
  const s=createResourceState([good,good,good,{...good,status:'blocked'},{...good,resources:{calls:[{...call,known:false}]}},{...good,resources:{calls:[{...call,model:'other'}]}}],config);
  assert.deepEqual(s.history.low,{count:3,median:100});
  recordCall(s,config,{...call,n:1,role:'developer',tokens:5000,elapsedMs:1000});
  assert.ok(s.alerts.some(a=>a.kind==='budget-warning'));
  assert.ok(s.alerts.some(a=>a.kind==='rate-warning'));
  assert.equal(s.stop,null);
});
test('cycle detection catches A-B-A only within same task; compact evidence retains provenance',()=>{
  const s=createResourceState();
  rejectCandidate(s,0,'A');rejectCandidate(s,0,'B');
  assert.equal(repeatedCandidate(s,0,'A'),true);
  assert.equal(repeatedCandidate(s,1,'A'),false);
  const checks=compactReceipts([{id:'gate',tree:'A',scope:'unit',passed:true,output:'x'.repeat(8000)},{id:'failed',passed:false,output:'x'.repeat(8000)}],config);
  assert.equal(checks[0].output,'');assert.equal(checks[0].tree,'A');
  assert.equal(checks[1].output.length,config.outputChars);
  assert.match(resourcePrompt(config),/Never claim a numeric score/);
});

test('owner review and architectural risks override short task wording',async()=>{
  const {executionRoute}=await import('../src/resources.mjs');
  const select=(title,rules='')=>executionRoute({tasks:[],config:{},goal:{title,acceptance:[]}},
    {files:['cart.css','auth.css','README.md'],tests:[],rules}).mode;
  assert.equal(select('Change padding to 8px in cart.css'),'Direct');
  assert.equal(select('Replace "Tiny" with "Small" in README.md'),'Direct');
  assert.equal(select('Change padding to 8px in cart.css','Independent review required.'),'Standard');
  assert.equal(select('Change padding to 8px in auth.css'),'Full');
  assert.equal(select('Change padding to 8px in cart.css with architecture refactor'),'Full');
});
