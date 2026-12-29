import test from 'node:test';
import assert from 'node:assert/strict';
import { rateLimitDenial, recoverableProviderPause } from '../src/providerPause.mjs';

const message = 'You’ve hit your usage limit. Try again later.';
const events = [{type:'thread.started'},{type:'turn.started'},{type:'error',message},{type:'turn.failed',error:{message}}];
const receipt = {code:1,stdout:events.map(e=>JSON.stringify(e)).join('\n')};
const task = {title:'Fix UI'};
const state = {status:'blocked',phase:'task:Fix UI',unknownUsageCalls:1,attempt:1,agentCalls:2,agentUsage:[{n:1,role:'planner',known:true},{n:2,role:'developer',known:false}],worktree:'/fixture',tasks:[task],taskIndex:0,completed:[]};
const plan = {status:'ready',tasks:[task]};
const invocation = {role:'developer',cwd:'/fixture',sandbox:'workspace-write'};

test('provider admission denial permits manual Developer resume with saved plan',()=>{
  assert.deepEqual(recoverableProviderPause(state,receipt,plan,invocation),{message,role:'developer'});
  assert.equal(recoverableProviderPause(state,receipt,{...plan,tasks:[{title:'Other'}]},invocation),null);
  assert.equal(recoverableProviderPause(state,receipt,plan,{...invocation,cwd:'/other'}),null);
  assert.equal(recoverableProviderPause({...state,unknownUsageCalls:2},receipt,plan,invocation),null);
});
test('partial execution or ambiguous provider error cannot be retried as admission failure',()=>{
  const partial={...receipt,stdout:[...events.slice(0,2),{type:'item.started',item:{type:'command_execution'}},...events.slice(2)].map(e=>JSON.stringify(e)).join('\n')};
  assert.equal(rateLimitDenial(partial),null);
  assert.equal(rateLimitDenial({...receipt,timedOut:true}),null);
  assert.equal(rateLimitDenial({...receipt,stdout:receipt.stdout.replace('usage limit','unexpected error')}),null);
});
test('Planner and Reviewer resume at their unfinished stages',()=>{
  const planner={...state,phase:'planning',tasks:[],agentCalls:1,agentUsage:[{n:1,role:'planner',known:false}]};
  assert.equal(recoverableProviderPause(planner,receipt,null,{...invocation,role:'planner',sandbox:'read-only'}).role,'planner');
  const reviewer={...state,agentCalls:3,agentUsage:[...state.agentUsage,{n:3,role:'reviewer',known:false}],gateHistory:[{stage:'task',tree:'tree',checks:[{passed:true}]}]};
  assert.equal(recoverableProviderPause(reviewer,receipt,plan,{...invocation,role:'reviewer',sandbox:'read-only'}).reviewStage,'task');
  assert.equal(recoverableProviderPause({...reviewer,gateHistory:[]},receipt,plan,{...invocation,role:'reviewer',sandbox:'read-only'}),null);
});

test('admission recovery compares normalized text plans and preserves scope checks', () => {
  const saved = {...state, goal:{acceptance:[]}, tasks:[{...task, goalCriteria:[]}]};
  const raw = {...plan, tasks:[{...task, goalCriteria:[1,2,3]}]};
  assert.equal(recoverableProviderPause(saved,receipt,raw,invocation)?.role,'developer');
  assert.equal(recoverableProviderPause({...saved,goal:{acceptance:['explicit']}},receipt,raw,invocation),null);
  assert.equal(recoverableProviderPause(saved,receipt,{...raw,tasks:[{...raw.tasks[0],paths:['other']}]},invocation),null);
});
