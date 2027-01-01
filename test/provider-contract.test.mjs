import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepare,attempt,baseline,managed} from '../scripts/benchmark/run.mjs';
import {containerArgs} from '../scripts/benchmark/isolated.mjs';
import {adapterCapabilities,benchmarkProvider,modelFor,effortFor,REQUIRED_CAPABILITIES} from '../src/providers.mjs';
import {validateConfig,MANAGED_DEFAULTS} from '../src/project.mjs';
import {applyPreferences} from '../src/preferences.mjs';
import {callProvider} from '../src/roles.mjs';

const provider={kind:'json-cli',name:'local',trustedAdapter:true,command:['fixture'],capabilities:[...REQUIRED_CAPABILITIES]};
const config={...MANAGED_DEFAULTS,provider,checks:{task:[],final:[['node','--version']]}};
test('neutral model preferences, legacy compatibility and explicit capability gaps',()=>{
  const base=validateConfig(config);
  const c=applyPreferences(base,{models:{developer:'vendor/model'}});
  assert.equal(modelFor(c,'developer'),'vendor/model');
  assert.equal(modelFor(base,'developer'),undefined);
  assert.equal(effortFor(c),null);
  assert.equal(adapterCapabilities(c).parallel,null);
  assert.equal(adapterCapabilities(c).models,null);
  assert.throws(()=>validateConfig({...base,parallel:{maxWorkers:2,tokenReservePerWorker:5}}),/parallel/);
  assert.throws(()=>benchmarkProvider(provider,'model'),/direct/);
  assert.throws(()=>benchmarkProvider({...provider,capabilities:[...provider.capabilities,'direct','model-selection']},'model','high'),/effort/);
  assert.equal(modelFor({...config,codex:{models:{planner:'old'}}},'discovery'),'old');
  assert.throws(()=>validateConfig({...base,provider:{...provider,trustedAdapter:false}}),/trusted/);
  assert.throws(()=>validateConfig({...base,provider:{...provider,capabilities:['direct']}}),/capabilities/);
  assert.ok(!containerArgs('image','/root','worker').join(' ').includes('CODEX'));
  assert.ok(containerArgs('image','/root','worker',['LOCAL_TOKEN']).includes('LOCAL_TOKEN'));
});
test('all benchmark modes use one trusted JSON adapter without a Codex block, credential or effort',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'provider-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const agent=join(dir,'agent.mjs'),adapter=join(dir,'provider.json');
  await writeFile(agent,`
    import {readFile,writeFile} from 'node:fs/promises';
    import assert from 'node:assert/strict';
    const r=JSON.parse(await readFile(process.argv.at(-1)));
    assert.equal(r.workspace,process.cwd());
    assert.equal(r.model,'local/model');
    assert.equal(r.effort,undefined);
    assert.equal(r.sandbox,'workspace-write');
    if(r.operation==='direct') {
      assert.equal(r.schema,null);
      assert.ok(r.prompt.startsWith('Fix store price'));
    } else assert.ok(r.schema.properties.summary);
    await writeFile('price.mjs',"export function formatPrice(c){return '$'+(c/100).toFixed(2)}");
    await writeFile(r.responsePath,JSON.stringify({version:1,value:{status:r.operation?'completed':'implemented',summary:'ok',question:''},
      usage:{inputTokens:17,outputTokens:4}}));
  `);
  await writeFile(adapter,JSON.stringify({...provider,command:[process.execPath,agent],capabilities:[...provider.capabilities,'direct','model-selection']}));
  const data=await prepare({adapter,model:'local/model'});
  assert.equal(data.plan.effort,null);
  assert.equal(data.plan.provider,'local');
  assert.ok(!JSON.stringify(data.plan).includes(dir));
  const tree=await attempt(data,data.plan.schedule[0]);
  for(const item of data.plan.schedule) {
    const row=await attempt(data,item,async(root,mode,task,command)=>{
      assert.equal(JSON.parse(await readFile(join(root,'.autodev/config.json'))).codex,undefined);
      return mode==='Baseline'?baseline(root,data.plan,command,task):managed(root,mode,task);
    },tree);
    assert.equal(row.success,true,JSON.stringify(row));
    assert.equal(row.total,21);
    assert.equal(row.cached,null);
    assert.equal(row.cost,null);
    assert.equal(row.calls,1);
    if(item.mode.endsWith('Skills')) assert.deepEqual(row.supplied,['domain']);
  }
  const bad={...provider,capabilities:[...provider.capabilities,'direct'],command:[process.execPath,'-e',
    "const fs=require('fs');const r=JSON.parse(fs.readFileSync(process.argv.at(-1)));fs.writeFileSync(r.responsePath,JSON.stringify({version:1,value:{status:'completed'},usage:{inputTokens:1,cachedInputTokens:2,outputTokens:0}}))",'--']};
  const receipt=await callProvider({direct:true,role:'developer',config:{provider:bad},cwd:dir,directory:join(dir,'receipts'),prompt:'test',timeoutMs:5000});
  assert.equal(receipt.usage.known,false);
});
