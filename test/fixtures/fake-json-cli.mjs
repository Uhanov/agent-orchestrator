import { readFile, writeFile, realpath } from 'node:fs/promises';
const request=JSON.parse(await readFile(process.argv[process.argv.indexOf('--request')+1],'utf8'));
if (request.version!==1 || (await realpath(request.workspace))!==(await realpath(process.cwd())) || request.sandbox!==(request.role==='developer'?'workspace-write':'read-only')) process.exit(2);
let value;
if(request.role==='planner') value={status:'ready',question:'',tasks:[{title:'Fix',description:'Correct feature',kind:'fix',domains:[],goalCriteria:[],acceptance:[{description:'Feature correct',scope:'inspection'}]}]};
else if(request.role==='developer') {await writeFile('feature.txt','ok');value={status:'implemented',summary:'Fixed',question:''};}
else value={verdict:'pass',findings:[],lesson:'',evidence:JSON.parse(request.prompt.split('Exact criterion IDs and scopes: ')[1].split('\nGate results: ')[0]).map(c=>({id:c.id,scope:c.scope,status:'verified',details:'Inspected',checkIds:[]}))};
if(request.schema.properties.advisories) value.advisories=[];
const scenario=JSON.parse(await readFile('scenario.json','utf8')).scenario;
await writeFile(request.responsePath,JSON.stringify({version:1,value,...(scenario==='adapter-unknown'?{}:{usage:{inputTokens:10,outputTokens:5}})}));
