import { realpath, readFile, writeFile } from 'node:fs/promises';
const args = process.argv.slice(2);
if (args.at(-1)==='--help') {
  if (args[0]==='global-options') {
    console.log(args.includes('exec')?'Usage: codex exec':'-a, --ask-for-approval POLICY\n-s, --sandbox MODE\n-C, --cd DIR\n-m, --model ID');
  } else console.log(args.includes('exec')?'--sandbox MODE\n--cd DIR\n--model ID':'--ask-for-approval POLICY');
  process.exit(0);
}
if (args.at(-1)==='--version') {
  console.log('fake-codex');
  process.exit(0);
}
const schema = JSON.parse(await readFile(args[args.indexOf('--output-schema') + 1], 'utf8'));
const path = args[args.indexOf('--output-last-message') + 1];
if (args.at(-1)!=='-') throw Error('Expected prompt on stdin');
let prompt='';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) prompt+=chunk;
if (!prompt.startsWith('Workspace: ')) throw Error('Incomplete prompt');
const scenario = JSON.parse(await readFile('scenario.json','utf8')).scenario;
const props = schema.properties;
if (scenario==='timeout-edits' && props.tasks) {
  if (!prompt.includes('Leave root-cause diagnosis') || prompt.includes("readFileSync('feature.txt'"))
    throw Error('Unbounded planning context');
}
if (scenario==='timeout-edits' && props.summary) {
  await writeFile('feature.txt','partial');
  console.log(JSON.stringify({type:'turn.started'}));
  await new Promise(resolve=>setTimeout(resolve,30000));
}
if (scenario==='partial-provider' && props.summary) {
  if (await readFile('feature.txt','utf8')==='old') {
    await writeFile('feature.txt','partial');
    console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:10,output_tokens:5}}));
    process.exit(1);
  }
  if (!prompt.includes('retained partial edits')) throw Error('Missing continuation instruction');
}
if (scenario==='review-outage' && props.verdict && !prompt.includes('FINAL goal-level') && !prompt.includes('provider restored')) {
  console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:10,output_tokens:5}}));
  process.exit(1);
}
if (scenario === 'cancel') await new Promise(resolve=>setTimeout(resolve,10000));
if (scenario === 'text-contract') {
  if (props.tasks && (!prompt.includes('Plan only.') || !prompt.includes('Set goalCriteria to []'))) throw new Error('Missing planning contract');
  if (props.summary && (!prompt.includes('Leave edits unstaged') || !prompt.includes('verification and commit are pending'))) throw new Error('Missing developer handoff');
}
if (scenario === 'workspace-access') {
  const expected = props.summary ? 'workspace-write' : 'read-only';
  if (await realpath(args[args.indexOf('--cd') + 1]) !== await realpath(process.cwd())) throw new Error('Wrong explicit workspace');
  if (args[args.indexOf('--sandbox') + 1] !== expected) throw new Error('Wrong sandbox');
  if (!prompt.includes('Sandbox: ' + expected) || !prompt.includes('attempt a read-only command')) throw new Error('Missing workspace guidance');
}
let result;
if ((props.tasks || props.action) && prompt.includes('"disposition":"out-of-scope"')) throw new Error('Out-of-scope candidate leaked into planning');
if (scenario === 'scoped-context') {
  const count = prompt.split('UI_CONTEXT_MARKER').length-1;
  if (count !== (props.tasks ? 0 : 1) || prompt.includes('SECURITY_CONTEXT_MARKER')) throw new Error('Wrong scoped context');
}
if (props.findings && !props.verdict) {
  if (scenario === 'discovery-write') await writeFile('feature.txt','tampered');
  const f={title:'Incorrect feature value',path:scenario === 'discovery-protected' ? '.autodev/config.json' : 'feature.txt',excerpt:scenario === 'discovery-fake' ? 'missing excerpt' : 'old',rationale:'Feature should equal ok.',category:'bug',disposition:'in-scope'};
  result={findings:[f,f,{...f,category:'docs',disposition:'out-of-scope'}]};
} else if (props.action) {
  const checkpoint=JSON.parse(prompt.split('Checkpoint: ')[1].split('\nDiscovery candidates')[0]);
  if (scenario === 'supervisor-write') await writeFile('feature.txt','tampered');
  const extension={title:scenario === 'supervisor-duplicate'?'Fix feature':'Verify follow-up',description:'Complete the original goal',kind:'test',domains:[],goalCriteria:[],acceptance:[{description:'feature remains ok',scope:'inspection'}]};
  const extend=['supervised-extend','supervisor-duplicate','supervisor-limit'].includes(scenario) && checkpoint.plannedTasks.length===1;
  result=scenario === 'supervisor-blocked' ? {action:'blocked',reason:'Product decision needed',tasks:[],question:'Approve expected value?'} : {action:extend?'extend':'finish',reason:extend?'Additional validation necessary':'Ready for final checks',tasks:extend?[extension]:[],question:''};
} else if (scenario==='route-css' && props.tasks?.items?.properties?.dependsOn) {
  const title=JSON.parse(prompt.split('Goal: ')[1].split('\nProject context:')[0]).title;
  const task={title,description:title,kind:'fix',domains:['ui'],goalCriteria:[],acceptance:[{description:title,scope:'inspection'}],paths:['cart.css'],dependsOn:[]};
  result={status:'ready',question:'',tasks:[task,task]};
} else if (props.tasks?.items?.properties?.dependsOn) {
  const task=(title,file,dependsOn=[])=>({title,description:'Set '+file+' to ok',kind:'fix',domains:[],goalCriteria:[],acceptance:[{description:file+' equals ok',scope:'inspection'}],paths:[file],dependsOn});
  result={status:'ready',question:'',tasks:[task('First','feature.txt'),task('Second',scenario==='parallel-overlap'?'feature.txt':'second.txt',scenario==='parallel-dependent'?[1]:scenario==='parallel-invalid'?[2]:[])]};
} else if (scenario.startsWith('route-') && props.tasks) {
  const title=JSON.parse(prompt.split('Goal: ')[1].split('\nProject context:')[0]).title;
  result={status:'ready',question:'',tasks:[{title,description:'Implement cart change',kind:'fix',domains:[],goalCriteria:[],
    acceptance:[{description:title,scope:scenario==='route-css'?'inspection':'unit'}]}]};
} else if (scenario.startsWith('route-') && props.summary) {
  const edit=async(file,from,to)=>writeFile(file,(await readFile(file,'utf8')).replace(from,to));
  if (scenario==='route-css') await edit('cart.css','padding: 12px','padding: 16px');
  if (scenario==='route-ui') await edit('cart.mjs','<button>','<button${items.length===0?\' disabled\':\'\'}>');
  if (scenario==='route-logic') await edit('prices.mjs','sum + item.cents','sum + item.cents * (item.quantity ?? 1)');
  if (scenario==='route-modules') {
    await edit('prices.mjs','export function subtotal','export const totalWithShipping=(items,shippingCents=0)=>subtotal(items)+shippingCents;\nexport function subtotal');
    await edit('receipt.mjs','{ subtotal }','{ subtotal, totalWithShipping }');
    await edit('receipt.mjs','receipt(items)','receipt(items,shippingCents)');
    await edit('receipt.mjs','subtotal: subtotal(items)','subtotal: subtotal(items), total:totalWithShipping(items,shippingCents)');
  }
  if (prompt.includes('fixture layout advice')) console.log(JSON.stringify({type:'skill.used',id:'frontend-design'}));
  result={status:'implemented',summary:'Cart edit',question:''};
} else if (scenario === 'cart-recovery' && props.tasks) {
  result = {status:'ready',question:'',tasks:[{
    title:'Clamp discounts', description:'Limit discounts to 0–100 percent.',
    kind:'fix', domains:[], goalCriteria:[1], acceptance:[{description:'Clamp percentage and round cents',scope:'unit'}]
  }]};
} else if (scenario === 'cart-recovery' && props.summary) {
  if (!prompt.includes('retry same scope')) {
    console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:10,output_tokens:5}}));
    process.exit(1);
  }
  const prices = await readFile('prices.mjs','utf8');
  await writeFile('prices.mjs', prices.replace('percent / 100', 'Math.min(100, Math.max(0, percent)) / 100'));
  result = {status:'implemented',summary:'Clamped discount',question:''};
} else if (props.tasks) {
  result = scenario === 'decision' && !prompt.includes('approved detail') ? { status:'blocked', tasks:[], question:'Need detail?' } : { status:'ready', tasks:[{ title:'Fix feature', description:'Write the correct value', kind:scenario === 'resource-docs' ? 'docs' : 'fix', domains:scenario === 'resource-critical' ? ['security'] : scenario === 'scoped-context' ? ['ui'] : [], goalCriteria:scenario === 'omit-goal' ? [] : JSON.parse(prompt.split('Goal: ')[1].split('\nProject context:')[0]).acceptance.map((_,i)=>i+1), acceptance:[{description:'feature equals ok',scope:scenario === 'qa-feature' ? 'integration' : scenario === 'typed' || scenario === 'fake-evidence' ? 'unit' : 'inspection'}] }], question:'' };
} else if (props.summary) {
  if (scenario === 'protected') await writeFile('.autodev/config.json', '{}');
  if(scenario.startsWith('parallel-')) {
    const task=JSON.parse(prompt.split('Current task: ')[1].split('\nPrior feedback')[0]);
    const file=task.paths[0];
    const start=Date.now();
    if (scenario==='parallel-outside' && task.title==='Second') await writeFile('outside.txt','bad');
    if (scenario==='parallel-blocked' && task.title==='Second') result={status:'blocked',summary:'Needs decision',question:'Need owner decision'};
    else {
      await new Promise(resolve=>setTimeout(resolve,500));
      await writeFile(file,'ok');
      result={status:'implemented',summary:'Updated '+file,question:''};
      console.log(JSON.stringify({type:'fixture.activity',start,end:Date.now()}));
    }
  } else {
  const existing = await readFile('feature.txt','utf8');
  const value = (scenario === 'repair' && existing === 'old') || scenario === 'always-fail' ? 'wrong' : 'ok';
  await writeFile('feature.txt', value);
  result = { status:'implemented', summary:'Updated feature', question:'' };
  }
} else {
  result = scenario==='parallel-review-blocked' && !prompt.includes('FINAL goal-level') && prompt.includes('"title":"First"') && !prompt.includes('approved review')
    ? {verdict:'blocked',findings:['Need owner approval'],evidence:[],lesson:''}
    : scenario === 'review-reject' && !prompt.includes('FINAL goal-level') && (await readFile('feature.txt','utf8')) === 'ok'
    ? { verdict:'fail', findings:['Independent rejection'], evidence:[],lesson:'' }
    : { verdict:'pass', findings:[], lesson:'Check the incorrect feature value with a focused regression assertion.', evidence:JSON.parse(prompt.split('Exact criterion IDs and scopes: ')[1].split('\nGate results: ')[0]).map(c => ({id:c.id,scope:c.scope,status:'verified',details:'Read feature and tests',checkIds:c.scope === 'integration' ? ['qa-feature'] : c.scope === 'unit' ? [scenario === 'fake-evidence' ? 'invented' : prompt.match(/impact-node-[a-f0-9]{12}/)?.[0] || 'unit-feature'] : []})) };
}
if(props.advisories) result.advisories=['Optional cosmetic polish'];
if (scenario === 'text-contract' && props.tasks) result.tasks[0].goalCriteria = [1,2,3];
await writeFile(path, JSON.stringify(result));
if (scenario !== 'no-usage' && !(scenario==='parallel-unknown' && props.summary && prompt.includes('"title":"Second"'))) console.log(JSON.stringify({ type:'turn.completed', usage:{ input_tokens: 10, output_tokens: 5 } }));
