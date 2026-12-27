import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, selectGates, evidenceError, criteriaFor, contextFiles } from '../src/quality.mjs';
import { DEFAULT_CONFIG, validateConfig } from '../src/project.mjs';
const argv=['node','test.js'];
const config={...DEFAULT_CONFIG,checks:{task:[argv],final:[argv]},quality:{gates:[
  {id:'auth',argv,scope:'integration',stage:'both',domains:['security']},
  {id:'browser',argv,scope:'browser',stage:'final',paths:['src/pages']}
],contextByDomain:{security:['docs/auth.md'],ui:['docs/ui.md']}}};
test('path-derived risks are additive and select owner gates without skipping legacy',()=>{
  const domains=classify(['docs'],['src/auth/session.ts','src/pages/Home.vue']);
  assert.deepEqual(domains,['core','docs','security','ui']);
  assert.deepEqual(selectGates(config,'task',[],domains).gates.map(g=>g.id),['legacy-task-1','auth']);
  assert.deepEqual(selectGates(config,'final',['src/pages/Home.vue'],domains).gates.map(g=>g.id),['legacy-final-1','auth','browser']);
  assert.deepEqual(selectGates(config,'final',['README.md'],['docs']).skipped,['auth','browser']);
  assert.deepEqual(contextFiles(config,['security']),['docs/auth.md']);
});
test('quality config rejects duplicate IDs, unsafe scopes and unbounded paths',()=>{
  assert.equal(validateConfig(config),config);
  for(const g of [{...config.quality.gates[0],cache:true},{...config.quality.gates[0],paths:['../escape']},{...config.quality.gates[0],id:'legacy-task-1'},{...config.quality.gates[0],argv:'npm test'}]) assert.throws(()=>validateConfig({...config,quality:{gates:[g]}}));
  assert.throws(()=>validateConfig({...config,quality:{gates:[config.quality.gates[0],config.quality.gates[0]]}}));
});
test('criterion ledger rejects missing, duplicate, weaker, failed and unverified evidence',()=>{
  const criteria=criteriaFor({acceptance:[{description:'browser works',scope:'browser'}]},0);
  const e={id:'task-1-1',scope:'browser',status:'verified',details:'asserted navigation',checkIds:['browser']};
  const receipts=[{id:'browser',scope:'browser',passed:true}];
  const check=(evidence,checks=receipts)=>evidenceError(criteria,{verdict:'pass',evidence},checks);
  assert.equal(check([e]),null);
  for(const evidence of [[],[e,e],[{...e,scope:'inspection'}],[{...e,status:'not_verified'}],[{...e,status:'failed'}],[{...e,checkIds:[]}],[{...e,checkIds:['fake']}]] ) assert.ok(check(evidence));
  assert.ok(check([e],[{...receipts[0],passed:false}]));
  assert.ok(check([e],[{...receipts[0],scope:'unit'}]));
});
