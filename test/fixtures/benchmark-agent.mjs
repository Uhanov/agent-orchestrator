import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const args=process.argv.slice(2);
if(args.includes('--help')) {
  console.log('--ask-for-approval MODE\n--sandbox MODE\n--cd DIR\n--model ID\n--json');
  process.exit();
}
if(args.includes('--version')) {console.log('fixture');process.exit();}
const flag=name=>args[args.indexOf(name)+1];
assert.equal(flag('--model'),'fixture');
assert.equal(flag('--cd'),process.cwd());
assert.equal(flag('--ask-for-approval'),'never');
let prompt='';
for await(const chunk of process.stdin) prompt+=chunk;
const managed=args.includes('--output-schema');
const props=managed?JSON.parse(await readFile(flag('--output-schema'),'utf8')).properties:{};
let response;
if(props.verdict) {
  const criteria=JSON.parse(prompt.split('Exact criterion IDs and scopes: ')[1].split('\nGate results: ')[0]);
  response={verdict:'pass',findings:[],lesson:'',evidence:criteria.map(c=>({...c,status:'verified',details:'Fixture inspection',checkIds:[]}))};
} else if(props.tasks) {
  response={status:'ready',question:'',tasks:[{title:'Fix store price formatting',description:'Display dollars with cents',kind:'fix',domains:[],goalCriteria:[],acceptance:[{description:'Two decimal places',scope:'inspection'}]}]};
} else {
  assert.equal(flag('--sandbox'),'workspace-write');
  assert.match(prompt,/Fix store price/);
  await writeFile('price.mjs',"export const formatPrice=cents=>'$'+(cents/100).toFixed(2);");
  response={status:'implemented',summary:'Updated formatting',question:''};
}
if(managed) await writeFile(flag('--output-last-message'),JSON.stringify(response));
console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:100,cached_input_tokens:75,output_tokens:10}}));
