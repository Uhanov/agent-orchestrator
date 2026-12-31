import test from 'node:test';
import assert from 'node:assert/strict';
import {action,telemetry,passiveSummary,managedSummary,guardianMode,admission} from '../src/guardian.mjs';
import {registry,codexRegistry,executionStrategy} from '../src/capabilities.mjs';

test('duration alone cannot establish a hang, successful results renew progress',()=>{
  const guard={start:0};
  const read=(now)=>passiveSummary({guard},now);
  assert.equal(read(900000).progress,'unknown');
  for(let i=1;i<=5;i++) {
    action(guard,{command:'build',result:String(i),at:i*100000});
    assert.equal(read(i*100000).progress,'long productive');
    assert.equal(read(i*100000).level,'Normal');
  }
  guard.pending={tool:{}};
  assert.equal(read(900000).progress,'waiting for tool');
  guard.lastFailed=true;
  assert.equal(read(900000).progress,'possible hang');
  guard.pending={};guard.lastActivity=600000;
  assert.equal(read(900000).progress,'no observed progress');
  assert.equal(read(900000).verified,null);
  assert.equal(passiveSummary(null,123).durationMs,null);
});

test('same read, check, failure, revision, environment and large context fingerprints',()=>{
  const g={};
  const run=options=>action(g,{command:'private',result:'secret',at:10,...options});
  for(let i=0;i<3;i++) run({read:true});
  assert.equal(g.rereads,2);
  assert.equal(passiveSummary({guard:g}).level,'Warning');
  run({revision:2,check:true});
  assert.equal(g.repeat,null);
  run({revision:2,check:true});
  assert.equal(g.rechecks,1);
  run({revision:2,environment:2,check:true});
  assert.equal(g.repeat,null);
  run({failed:true});run({failed:true});
  assert.equal(g.repeat,'repeated failure');
  run({result:'x'.repeat(70000)});
  assert.equal(passiveSummary({guard:g}).level,'Notice');
  assert.doesNotMatch(JSON.stringify(g),/secret|private/);
});

test('tool and child replays count once, patch invalidates prior read',()=>{
  const a={seen:{}};
  const send=(type,p={})=>telemetry(a,{timestamp:'2026-01-01',payload:{type,...p}});
  const read=call_id=>{
    send('function_call',{call_id,arguments:'cat private'});
    send('function_call_output',{call_id,output:'secret'});
  };
  read('a');read('a');read('b');
  send('patch_apply_end',{success:true});read('c');
  for(let i=0;i<2;i++) send('collab_agent_spawn_end',{new_thread_id:'child'});
  const g=passiveSummary(a);
  assert.equal(g.tools,3);
  assert.equal(g.rereads,1);
  assert.equal(g.children,1);
  assert.equal(g.raw,null);
  assert.doesNotMatch(JSON.stringify(a),/private|secret/);
});

test('only authorized managed dispatch controls admission, no automatic owner acceptance',()=>{
  const passive=codexRegistry('.', {scope:'directory',session:'a'},null,true);
  assert.equal(guardianMode(passive,true),'Passive');
  assert.equal(guardianMode(registry({surface:'managed-dispatch'}),true),'Passive');
  const s={status:'running',unknownUsageCalls:0,config:{limits:{maxReportedTokens:100}},reportedTokens:140,budgetTokens:75};
  assert.match(admission(s,100,passive),/not authorized/);
  assert.equal(admission(s,100),null);
  assert.equal(managedSummary(s).remaining,25);
  s.budgetTokens=100;
  assert.match(admission(s,100),/budget/);
  assert.equal(managedSummary(s).level,'Critical');
  s.status='ready';s.budgetTokens=75;
  assert.equal(managedSummary(s).enough,null);
  s.finalEvidence=[{id:'one'}];
  s.gateHistory=[{stage:'final',checks:[{passed:false}]}];
  assert.equal(managedSummary(s).enough,null);
  s.gateHistory[0].checks[0].passed=true;
  assert.equal(managedSummary(s).enough,true);
  assert.equal(managedSummary(s).accepted,null);
  s.unknownUsageCalls=1;
  assert.equal(managedSummary(s).remaining,null);
});

test('gate reuse and different inputs are distinct from re-execution',()=>{
  const gate={id:'ui',passed:true,inputKey:'a'};
  const s={gateHistory:[{tree:'t',checks:[gate,{...gate,reused:true},{...gate,inputKey:'b'}]}]};
  assert.equal(managedSummary(s).rechecks,null);
  s.gateHistory.push({tree:'t',checks:[gate]});
  assert.equal(managedSummary(s).rechecks,1);
});

test('managed terminal command receipts never count replayed events twice',async()=>{
  const {commandObserver}=await import('../src/guardian.mjs');
  const {codexUsage}=await import('../src/tokenUsage.mjs');
  const observer=commandObserver();
  const command=id=>JSON.stringify({type:'item.completed',item:{type:'command_execution',id,
    command:'cat private',aggregated_output:'secret',exit_code:0}});
  codexUsage([command('x'),command('x'),command('y')].join('\n'),observer.consume);
  assert.equal(observer.summary().rereads,1);
  assert.equal(observer.summary().contextBytes,12);
  assert.doesNotMatch(JSON.stringify(observer.summary()),/private|secret/);
});

test('high cumulative spend during an active tool is not a hang or a hard budget',()=>{
  const guard={start:0,lastActivity:140000,progressAt:130000,burn:300000,pending:{current:{}}};
  assert.equal(passiveSummary({guard},150000).progress,'waiting for tool');
  guard.pending={};
  assert.equal(passiveSummary({guard},150000).level,'Normal');
  const g=managedSummary({status:'blocked',unknownUsageCalls:1,agentCalls:2,
    agentUsage:[{role:'planner',known:true,reportedTokens:287351},{role:'developer',known:false,timedOut:true}]});
  assert.equal(g.level,'Critical');
  assert.equal(g.timeout,true);
  assert.equal(g.plannerRisk,287351);
  assert.equal(g.raw,null);
});

test('native execution strategy never enables external control from observed subagents',()=>{
  const report=codexRegistry('/project',{scope:'session',session:'chat',signals:['subagents']},{status:'supported'},true);
  assert.equal(report.capabilities.subagents.client,'supported');
  assert.equal(report.capabilities.subagents.observe,'supported');
  assert.equal(report.capabilities.subagents.initiate,'unsupported');
  assert.equal(report.capabilities.subagents.control,'unsupported');
  assert.equal(executionStrategy(report,{explicitManaged:true,required:['subagents']}),'Unavailable');
  assert.equal(executionStrategy(report),'Native');
  assert.equal(executionStrategy(report,{explicitManaged:true,required:['budget']}),'Managed');
});

test('dynamic role specialties remain labels on one coding call',async()=>{
  const {specializeTask}=await import('../src/roles.mjs');
  assert.deepEqual(specializeTask({title:'Build a game UI with WebGL shaders',domains:['ui','core']}),
    ['Game Developer','3D Engineer','Fullstack Engineer']);
  assert.deepEqual(specializeTask({title:'Fix authorization checks',domains:['security']}),['Security Engineer']);
  assert.deepEqual(specializeTask({title:'Add focused tests',kind:'test',domains:[]}),['QA Engineer']);
});
