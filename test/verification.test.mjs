import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, validateConfig } from '../src/project.mjs';
import { selectGates } from '../src/quality.mjs';
import { parseVerificationConstraints, selectVerificationProfile } from '../src/verification.mjs';

const adaptive = { ...structuredClone(DEFAULT_CONFIG), verification:{mode:'adaptive'}, checks:{task:[['npm','run','lint']],final:[['npm','test']]} };

test('adaptive verification maps small UI, ordinary modules and critical changes to profiles',()=>{
  const low = selectVerificationProfile(adaptive,{goal:{title:'Adjust UI spacing',acceptance:['The component layout remains correct']},tasks:[{title:'Adjust component spacing',description:'UI layout',domains:['ui'],paths:['src/components/Badge.vue'],acceptance:[{description:'Layout is correct',scope:'inspection'}]}],paths:['src/components/Badge.vue'],domains:['ui']});
  assert.equal(low.requiredProfile,'targeted');
  assert.equal(low.selectedProfile,'targeted');
  const standard = selectVerificationProfile(adaptive,{goal:{title:'Update settings behavior',acceptance:['Value persists']},tasks:[{title:'Update settings',domains:['core'],paths:['src/settings.ts'],acceptance:[{description:'Value persists',scope:'unit'}]}],paths:['src/settings.ts'],domains:['core']});
  assert.equal(standard.selectedProfile,'standard');
  const critical = selectVerificationProfile(adaptive,{goal:{title:'Fix authentication permissions',acceptance:['Access is verified']},tasks:[{title:'Fix authorization',domains:['security'],paths:['src/auth.ts'],acceptance:[{description:'Access is verified',scope:'integration'}]}],paths:['src/auth.ts'],domains:['security']});
  assert.equal(critical.requiredProfile,'full');
  assert.equal(critical.selectedProfile,'standard');
});

test('plain English and Russian goal text constrains profile selection, including conflicts',()=>{
  assert.equal(parseVerificationConstraints('without the full regression test suite').fullProhibited,true);
  assert.equal(parseVerificationConstraints('No full tests').fullProhibited,true);
  assert.equal(parseVerificationConstraints("Don't run the build").fullProhibited,true);
  assert.equal(parseVerificationConstraints('не запускай полный набор тестов').fullProhibited,true);
  assert.equal(parseVerificationConstraints('только целевые проверки').targetedOnly,true);
  assert.equal(parseVerificationConstraints('Full regression suite only on my direct request').fullProhibited,true);
  const goal={title:'Fix authentication without the full regression test suite',acceptance:['Permissions remain safe']};
  const decision=selectVerificationProfile(adaptive,{goal,tasks:[{title:'Fix auth',domains:['security'],acceptance:[{description:'Access safe',scope:'unit'}]}]});
  assert.equal(decision.requiredProfile,'full');
  assert.equal(decision.selectedProfile,'standard');
  assert.equal(decision.blocked,true);
  assert.match(decision.blockReason,/cannot be accepted safely/);
  const conflict=selectVerificationProfile(adaptive,{goal:{title:'Run the full regression suite; do not run the full regression suite',acceptance:[]}});
  assert.equal(conflict.selectedProfile,'standard');
  assert.equal(conflict.blocked,true);
});

test('expanded planned or actual scope raises the selected profile',()=>{
  const task={title:'Update files',domains:['core'],acceptance:[{description:'Changes are correct',scope:'inspection'}]};
  const planned=selectVerificationProfile(adaptive,{goal:{title:'Small edit',acceptance:[]},tasks:Array.from({length:4},(_,i)=>({...task,title:`Task ${i+1}`}))});
  assert.equal(planned.selectedProfile,'standard');
  const changed=selectVerificationProfile(adaptive,{goal:{title:'Small edit',acceptance:[]},tasks:[task],paths:Array.from({length:13},(_,i)=>`src/module-${i}.js`)});
  assert.equal(changed.selectedProfile,'standard');
});

test('legacy configurations retain full mandatory gates unless the owner explicitly limits this run',()=>{
  const legacy={...structuredClone(DEFAULT_CONFIG),checks:{task:[['npm','run','lint']],final:[['npm','test']]}};
  const decision=selectVerificationProfile(legacy,{goal:{title:'Small UI spacing fix',acceptance:[]}});
  assert.equal(decision.policy,'legacy-mandatory');
  assert.equal(decision.selectedProfile,'full');
  assert.equal(validateConfig({...adaptive,quality:{gates:[{id:'unit',argv:['npm','test'],stage:'both',scope:'unit',profile:'standard'}]}}).verification.mode,'adaptive');
  assert.throws(()=>validateConfig({...adaptive,quality:{gates:[{id:'unit',argv:['npm','test'],stage:'both',scope:'unit',profile:'fast'}]}}),/quality gate/);
});

test('profile selection includes lower-tier gates and records gates skipped above the selected tier',()=>{
  const config={...adaptive,quality:{gates:[
    {id:'focused',argv:['npm','run','test:changed'],stage:'both',scope:'unit',profile:'targeted'},
    {id:'module',argv:['npm','run','test:unit'],stage:'both',scope:'unit',profile:'standard'},
    {id:'full-suite',argv:['npm','test'],stage:'final',scope:'unit',profile:'full'}
  ]}};
  const result=selectGates(config,'final',['src/view.ts'],['core'],{profile:'standard',adaptive:true});
  assert.deepEqual(result.gates.map(g=>g.id),['focused','module']);
  assert.deepEqual(result.skipped,['legacy-final-1','full-suite']);
  assert.match(result.skippedReasons['full-suite'],/Requires full/);
  assert.equal(selectGates(config,'final',['src/view.ts'],['core']).gates.length,4);
});


test('negated requests do not introduce a Full minimum', () => {
  for (const text of ['do not run the full regression suite', "don't execute the full test suite", 'never perform the complete regression suite', 'не запускай полный набор тестов']) {
    const parsed = parseVerificationConstraints(text);
    assert.equal(parsed.fullProhibited, true, text);
    assert.equal(parsed.fullRequested, false, text);
  }
  assert.equal(parseVerificationConstraints('Run the full regression suite').fullRequested, true);
  assert.equal(parseVerificationConstraints('Do not run the full regression suite; execute the full test suite').fullRequested, true);
});

test('structured targeted and full modes select owner-configured gates and detect conflicts', () => {
  const config = {...adaptive, verification:{mode:'targeted'}, quality:{gates:[
    {id:'focused',argv:['npm','run','test:changed'],stage:'both',scope:'unit',profile:'targeted'},
    {id:'standard',argv:['npm','run','test:unit'],stage:'both',scope:'unit',profile:'standard'},
    {id:'full',argv:['npm','test'],stage:'final',scope:'unit',profile:'full'}
  ]}};
  validateConfig(config);
  const goal = {title:'Adjust UI spacing',acceptance:['Layout remains correct']};
  const targeted = selectVerificationProfile(config,{goal,domains:['ui']});
  assert.equal(targeted.selectedProfile,'targeted');
  assert.equal(targeted.conflict,false);
  assert.deepEqual(selectGates(config,'final',[],['ui'],{profile:targeted.selectedProfile,adaptive:true}).gates.map(g=>g.id),['focused']);
  const fullConfig = {...config,verification:{mode:'full'}};
  validateConfig(fullConfig);
  const full=selectVerificationProfile(fullConfig,{goal});
  assert.equal(full.selectedProfile,'full');
  assert.equal(full.conflict,false);
  assert.equal(selectVerificationProfile(fullConfig,{goal:{title:'Do not run the full regression suite'}}).conflict,true);
  assert.equal(selectVerificationProfile(config,{goal:{title:'Run the full regression suite'}}).conflict,true);
});

test('risk and conditional instructions never authorize a full regression',()=>{
  for (const title of ['Do not automatically run the full suite','Run the full regression suite only when requested','Never run the full test suite','Не запускай полную регрессию']) {
    assert.equal(selectVerificationProfile(adaptive,{goal:{title}}).fullAuthorized,false,title);
  }
  for (const title of ['Run the full regression suite','Выполни полную регрессию']) {
    assert.equal(selectVerificationProfile(adaptive,{goal:{title}}).fullAuthorized,true,title);
  }
});
