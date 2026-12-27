import { readFile, writeFile } from 'node:fs/promises';
const args = process.argv.slice(2);
const schema = JSON.parse(await readFile(args[args.indexOf('--output-schema') + 1], 'utf8'));
const path = args[args.indexOf('--output-last-message') + 1];
const prompt = args.at(-1);
const scenario = JSON.parse(await readFile('scenario.json','utf8')).scenario;
const props = schema.properties;
let result;
if (scenario === 'scoped-context') {
  const count = prompt.split('UI_CONTEXT_MARKER').length-1;
  if (count !== (props.tasks ? 0 : 1) || prompt.includes('SECURITY_CONTEXT_MARKER')) throw new Error('Wrong scoped context');
}
if (props.tasks) {
  result = scenario === 'decision' && !prompt.includes('approved detail') ? { status:'blocked', tasks:[], question:'Need detail?' } : { status:'ready', tasks:[{ title:'Fix feature', description:'Write the correct value', kind:'fix', domains:scenario === 'scoped-context' ? ['ui'] : [], goalCriteria:scenario === 'omit-goal' ? [] : JSON.parse(prompt.split('Goal: ')[1].split('\nProject context:')[0]).acceptance.map((_,i)=>i+1), acceptance:[{description:'feature equals ok',scope:scenario === 'typed' || scenario === 'fake-evidence' ? 'unit' : 'inspection'}] }], question:'' };
} else if (props.summary) {
  if (scenario === 'protected') await writeFile('.autodev/config.json', '{}');
  const existing = await readFile('feature.txt','utf8');
  const value = (scenario === 'repair' && existing === 'old') || scenario === 'always-fail' ? 'wrong' : 'ok';
  await writeFile('feature.txt', value);
  result = { status:'implemented', summary:'Updated feature', question:'' };
} else {
  result = scenario === 'review-reject' && !prompt.includes('FINAL goal-level') && (await readFile('feature.txt','utf8')) === 'ok'
    ? { verdict:'fail', findings:['Independent rejection'], evidence:[],lesson:'' }
    : { verdict:'pass', findings:[], lesson:'Check the incorrect feature value with a focused regression assertion.', evidence:JSON.parse(prompt.split('Exact criterion IDs and scopes: ')[1].split('\nGate results: ')[0]).map(c => ({id:c.id,scope:c.scope,status:'verified',details:'Read feature and tests',checkIds:c.scope === 'unit' ? [scenario === 'fake-evidence' ? 'invented' : 'unit-feature'] : []})) };
}
await writeFile(path, JSON.stringify(result));
if (scenario !== 'no-usage') console.log(JSON.stringify({ type:'turn.completed', usage:{ input_tokens: 10, output_tokens: 5 } }));
