import test from 'node:test';
import assert from 'node:assert/strict';
import {executionRoute} from '../src/resources.mjs';
import {chooseWave} from '../src/scheduler.mjs';

const catalog={files:['cart.css','prices.mjs','receipt.mjs','auth.mjs','account.mjs'],
  tests:['receipt.test.mjs'],approved:new Map([['receipt.test.mjs',{}]]),rules:''};
const state=(title,extra={})=>({goal:{title,acceptance:[]},config:{quality:{gates:[]}},tasks:[],
  parallel:null,supervision:null,...extra});

test('simple exact goal routes to one executor and real evidence',()=>{
  const route=executionRoute(state('Change padding to 16px in cart.css'),catalog);
  assert.equal(route.mode,'Direct');
  assert.deepEqual(route.roles,['developer']);
  assert.deepEqual(route.task.paths,['cart.css']);
});

test('complex connected multi-file outcome gets one developer with focused proof',()=>{
  const route=executionRoute(state('Add totalWithShipping(items, shippingCents) in prices.mjs and expose total in receipt.mjs. Preserve subtotal and default shipping to zero.'),catalog);
  assert.equal(route.mode,'Direct');
  assert.deepEqual(route.roles,['developer']);
  assert.deepEqual(route.task.paths,['prices.mjs','receipt.mjs']);
  assert.equal(route.proof.focused,true);
});

test('risk or owner requested planning selects Full while text length alone does not',()=>{
  const long='Implement coherent cart and receipt behavior across prices.mjs and receipt.mjs, preserving the existing contract and correct totals for every supported input. '.repeat(3);
  const bounded=executionRoute(state(long),catalog);
  assert.equal(bounded.mode,'Direct');
  assert.equal(executionRoute(state('Plan first and review the architecture of auth.mjs and account.mjs'),catalog).mode,'Full');
});

test('parallel planning requires owner-configured workers and explicit separable scope',()=>{
  const goal='Fix both independent features';
  assert.equal(executionRoute(state(goal),catalog).mode,'Standard');
  const simple=executionRoute(state('Fix one feature',{parallel:{maxWorkers:2}}),catalog);
  assert.notEqual(simple.mode,'Full');
  assert.equal(simple.parallelPlan,false);
  const route=executionRoute(state(goal,{parallel:{maxWorkers:2}}),catalog);
  assert.equal(route.mode,'Full');
  assert.equal(route.parallelPlan,true);
  const plan={taskIndex:0,agentCalls:0,budgetTokens:0,config:{parallel:{maxWorkers:2,tokenReservePerWorker:1},limits:{maxAgentCalls:10,maxReportedTokens:1000},},tasks:[
    {paths:['ui'],dependsOn:[]},{paths:['api/service.mjs'],dependsOn:[]}],completed:[],attempt:0,feedback:''};
  assert.deepEqual(chooseWave(plan),[0,1]);
  plan.tasks[0].paths=['ui'];plan.tasks[1].paths=['ui/button/modal.mjs'];
  assert.deepEqual(chooseWave(plan),[]);
  plan.tasks[1].paths=['api/service.mjs'];plan.tasks[1].dependsOn=[1];
  assert.deepEqual(chooseWave(plan),[]);
});
