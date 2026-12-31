import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_CONFIG,validateConfig} from '../src/project.mjs';
import {resourceConfig,route,taskLevel,createResourceState,executionHistory,executionRoute,verificationDigest,recordCall,rejectCandidate,repeatedCandidate,compactReceipts,resourcePrompt,ADAPTATION_MIN_SAMPLE} from '../src/resources.mjs';
const models={economy:'small',standard:'mid',advanced:'large',premium:'best'};
const config=resourceConfig({models});
const docs={title:'Update guide',description:'Clarify wording',kind:'docs',acceptance:[{scope:'inspection'}]};
test('owner config rejects malformed tiers and nonmonotone budgets',()=>{
  assert.throws(()=>resourceConfig({models:{economy:'small'}}));
  assert.throws(()=>resourceConfig({models,taskTokens:{low:90000}}));
  assert.throws(()=>resourceConfig({models,visualTarget:80}));
  assert.equal(resourceConfig(undefined),undefined);
});
test('adaptation can be disabled without changing verification policy',()=>{
  const config={...structuredClone(DEFAULT_CONFIG),checks:{task:[],final:[['node','--version']]},adaptation:{enabled:false}};
  assert.equal(validateConfig(config).adaptation.enabled,false);
  assert.throws(()=>validateConfig({...config,adaptation:{enabled:'false'}}),/Invalid adaptation setting/);
  assert.throws(()=>validateConfig({...config,adaptation:{enabled:true,minimumSample:1}}),/Invalid adaptation setting/);
});
test('adaptation evidence fingerprint changes with owner limits and Codex permissions',()=>{
  assert.notEqual(verificationDigest({limits:{maxAgentCalls:3},codex:{sandbox:'read-only'}}),
    verificationDigest({limits:{maxAgentCalls:4},codex:{sandbox:'read-only'}}));
  assert.notEqual(verificationDigest({limits:{maxAgentCalls:3},codex:{sandbox:'read-only'}}),
    verificationDigest({limits:{maxAgentCalls:3},codex:{sandbox:'workspace-write'}}));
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

test('model adaptation needs five complete technical passes and uses only configured models',()=>{
  const task={title:'Update calculation',kind:'fix',domains:['core'],paths:['src/calc.mjs'],acceptance:[{scope:'unit'}]};
  const projectConfig={codex:{command:['--effort','low']},quality:{gates:[]}};
  const make=(model,tokens)=>({status:'ready',unknownUsageCalls:0,tasks:[task],completed:[{}],finalEvidence:[{}],
    gateHistory:[{stage:'final',checks:[{passed:true}]}],config:projectConfig,
    resources:{calls:[{role:'developer',taskIndex:0,level:'medium',model,tokens,known:true}]}});
  const runs=[...Array(ADAPTATION_MIN_SAMPLE)].map(()=>make('mid',1000));
  runs.push(...Array(ADAPTATION_MIN_SAMPLE).fill(null).map(()=>make('small',700)));
  const history=createResourceState(runs,config).modelEvidence;
  const verification=verificationDigest(projectConfig);
  const selected=route({...config,modelEvidence:history},{role:'developer',task,effort:'low',verification});
  assert.equal(selected.model,'small');
  assert.equal(selected.tier,'economy');
  assert.equal(selected.adaptation.applied,true);
  assert.equal(selected.adaptation.sample.candidate,5);
  assert.equal(route({...config,mode:'quality-first',modelEvidence:history},{role:'developer',task,effort:'low',verification}).model,'large');
  assert.equal(route({...config,modelEvidence:history.slice(1)},{role:'developer',task,effort:'low',verification}).model,'mid');
  assert.equal(route({...config,modelEvidence:history,adaptationEnabled:false},{role:'developer',task,effort:'low',verification}).model,'mid');
});

test('execution history upgrades Direct only after comparable repeated failures and cheaper successful Standard runs',()=>{
  const task={title:'Change padding to 16px in cart.css',kind:'fix',domains:['core','ui'],paths:['cart.css'],acceptance:[{scope:'inspection'}]};
  const projectConfig={codex:{command:['--effort','low'],models:{developer:'mid'}},quality:{gates:[]}};
  const make=(mode,index,success,total)=>({id:mode+index,status:success?'ready':'blocked',unknownUsageCalls:0,reportedTokens:total,
    execution:{mode},tasks:[task],agentCalls:1,agentUsage:[{role:'developer',model:'mid',known:true}],config:projectConfig,
    finalEvidence:success?[{}]:[],gateHistory:success?[{stage:'final',checks:[{passed:true}]}]:[]});
  const history=executionHistory([
    ...Array(5).fill(null).map((_,i)=>make('Direct',i,i===0,3000)),
    ...Array(5).fill(null).map((_,i)=>make('Standard',i,true,1000))
  ]);
  const state={goal:{title:task.title,acceptance:[]},config:projectConfig,tasks:[],parallel:null,supervision:null,executionHistory:history};
  const selected=executionRoute(state,{files:['cart.css'],tests:[],rules:''});
  assert.equal(selected.mode,'Standard');
  assert.deepEqual(selected.roles,['developer','reviewer']);
  assert.equal(selected.adaptation.applied,true);
  assert.equal(selected.adaptation.sample.direct,5);
  const sparse=executionRoute({...state,executionHistory:history.filter(x=>x.mode!=='Standard')},{files:['cart.css'],tests:[],rules:''});
  assert.equal(sparse.mode,'Direct');
  assert.equal(executionRoute({...state,config:{...state.config,adaptation:{enabled:false}}},{files:['cart.css'],tests:[],rules:''}).mode,'Direct');
});
test('execution history rejects a strategy comparison dominated by a token outlier',()=>{
  const task={title:'Change padding to 16px in cart.css',kind:'fix',domains:['core','ui'],paths:['cart.css'],acceptance:[{scope:'inspection'}]};
  const projectConfig={codex:{command:['--effort','low'],models:{developer:'mid'}},quality:{gates:[]}};
  const make=(mode,index,success,total)=>({id:mode+index,status:success?'ready':'blocked',unknownUsageCalls:0,reportedTokens:total,
    execution:{mode},tasks:[task],agentUsage:[{role:'developer',model:'mid',known:true}],config:projectConfig,
    finalEvidence:success?[{}]:[],gateHistory:success?[{stage:'final',checks:[{passed:true}]}]:[]});
  const history=executionHistory([
    make('Direct',0,false,3000),make('Direct',1,false,3000),make('Direct',2,false,3000),make('Direct',3,false,3000),make('Direct',4,true,12000),
    ...Array(ADAPTATION_MIN_SAMPLE).fill(null).map((_,i)=>make('Standard',i,true,1000))
  ]);
  const state={goal:{title:task.title,acceptance:[]},config:projectConfig,tasks:[],parallel:null,supervision:null,executionHistory:history};
  const selected=executionRoute(state,{files:['cart.css'],tests:[],rules:''});
  assert.equal(selected.mode,'Direct');
  assert.equal(selected.adaptation,undefined);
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
