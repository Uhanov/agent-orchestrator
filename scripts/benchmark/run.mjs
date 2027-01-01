import {cpus,release,totalmem} from 'node:os';
import {isolated,repo} from './isolated.mjs';
import {readdir,mkdir,mkdtemp,readFile,realpath,rm,writeFile,lstat} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {MANAGED_DEFAULTS,openProject,validateConfig} from '../../src/project.mjs';
import {execute,git,passed} from '../../src/process.mjs';
import {adapterCapabilities,benchmarkProvider} from '../../src/providers.mjs';
import {callProvider} from '../../src/roles.mjs';
import {providerCommand} from '../../src/command.mjs';
import {runMetrics} from '../../src/analytics.mjs';
import {startRun} from '../../src/engine.mjs';
import {modes,publish} from './report.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const positive=x=>Number.isSafeInteger(x)&&x>0;
const builtin=fileURLToPath(new URL('suite.json',import.meta.url));
function assert(ok,message) {if(!ok) throw Error(message);}
export async function prepare(v={}) {
  const file=resolve(v.manifest||builtin),spec=JSON.parse(await readFile(file,'utf8'));
  const root=await realpath(resolve(dirname(file),spec.project));
  const suite=v.suite||'quick',size={quick:1,standard:file===builtin?7:2,full:Infinity}[suite];
  const rounds=Number(v.rounds??({quick:1,standard:3,full:6}[suite]));
  const tokens=Number(v.tokens??60000),minutes=Number(v.minutes??5),calls=Number(v.calls??6);
  assert(v.adapter===undefined||v.adapter.trim(),'Empty adapter path');
  const adapter=v.adapter?JSON.parse(await readFile(resolve(v.adapter),'utf8')):null;
  assert(!v.adapter||adapter?.kind==='json-cli','Expected trusted JSON CLI adapter');
  const model=v.model||'unspecified',effort=v.effort??adapter?.effort??(adapter?null:'low');
  const selected=benchmarkProvider(adapter,model,effort);
  const capabilities=adapterCapabilities(selected);
  const authEnv=v['auth-env']?.split(',')??[];
  assert(authEnv.every(k=>/^[A-Z][A-Z0-9_]*_(?:KEY|TOKEN|PASSWORD|CREDENTIALS)$/.test(k)),'Expected explicit credential variable names');
  assert(Object.hasOwn({quick:1,standard:1,full:1},suite)&&size&&[rounds,tokens,minutes,calls].every(positive)&&rounds<=100&&minutes<=300,'Invalid limits or suite');
  assert(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/.test(model)&&(effort==null||/^[a-z0-9_-]+$/i.test(effort)),'Invalid model or effort');
  assert(Array.isArray(spec.check)&&spec.check.length&&spec.check.every(x=>typeof x==='string'&&x),'Expected trusted check argv');
  assert(typeof spec.skill==='string'&&spec.skill.trim()&&Buffer.byteLength(spec.skill)<=12000,'Provide concise specialist guidance');
  const files=new Map();
  for(const name of spec.files) {
    assert(/^[\w./-]+$/.test(name)&&!name.split('/').some(s=>!s||s.startsWith('.'))&&!name.startsWith('tools/agent-skills/'),'Unsafe source path');
    const path=join(root,name);
    assert(await realpath(path)===path&&(await lstat(path)).isFile(),'Expected a regular project file');
    files.set(name,await readFile(path));
  }
  assert(!v.scenario||/^[a-zA-Z0-9_-]+$/.test(v.scenario),'Invalid scenario');
  assert(!spec.skillCommit||/^[a-f0-9]{7,64}$/.test(spec.skillCommit),'Invalid Skill revision');
  assert(!spec.skillVersion||/^[0-9.]+$/.test(spec.skillVersion),'Invalid Skill version');
  assert(!spec.version||/^[0-9.]+$/.test(spec.version),'Invalid scenario version');
  const cases=v.scenario?spec.cases.filter(c=>c.id===v.scenario):spec.cases.slice(0,size);
  const arms=(v.modes||'baseline,orchestrator,skills').split(',').map(k=>modes[['baseline','orchestrator','skills'].indexOf(k)]);
  assert(arms.every(Boolean)&&new Set(arms).size===arms.length,'Choose distinct baseline,orchestrator,skills');
  if(cases.some(c=>c.id==='parallel')&&!capabilities.parallel) throw Error('Parallel capability required');
  const extra=new Map();
  if(file===builtin&&cases.some(c=>c.id==='large')) {
    for(const n of (await readdir(join(repo,'src'))).sort()) if(n.endsWith('.mjs'))
      extra.set('lib/'+n,await readFile(join(repo,'src',n)));
  }
  assert(cases.length&&new Set(cases.map(c=>c.id)).size===cases.length,'Expected distinct cases');
  for(const c of cases) assert(/^[\w-]+$/.test(c.id)&&typeof c.task==='string'&&c.task.trim()&&c.edit.length&&c.edit.every(n=>files.has(n)||extra.has(n)),'Invalid case');
  const oracle=await readFile(resolve(dirname(file),spec.accept));
  const schedule=[];
  for(let i=0;i<rounds;i++) for(const [j,c] of cases.entries()) {
    const order=arms.map((_,k)=>arms[(i+j+k)%arms.length]);
    if(arms.length===3&&Math.floor(i/3)%2) order.reverse();
    for(const mode of order) schedule.push({id:c.id,round:i+1,mode});
  }
  const count=schedule.length,budget=Number(v.budget??tokens*count);
  assert(positive(budget)&&budget>=tokens,'Budget must cover at least one full arm');
  const rates=v.rates?.split(',').map(Number)??null;
  assert(!rates||rates.length===3&&rates.every(n=>Number.isFinite(n)&&n>=0)&&!v.rates.split(',').some(x=>!x.trim()),'Expected uncached,cached,output rates');
  const spend=v.spend==null?null:Number(v.spend);
  const reserve=rates?Math.max(...rates)*tokens/1e6:null;
  assert(spend==null||rates&&Number.isFinite(spend)&&spend>0&&spend>=reserve,'Spend limit requires rates and room for one arm');
  const estimate=Number(v.estimate??tokens);
  assert(positive(estimate)&&estimate<=tokens,'Invalid estimated tokens per attempt');
  const image=v.image??null;
  assert(!image||/^sha256:[a-f0-9]{64}$/.test(image),'Expected immutable local Docker image ID');
  const commit=await git(repo,'rev-parse','HEAD').catch(()=>null);
  const version=JSON.parse(await readFile(join(repo,'package.json'))).version;
  const plan={suite,scenarioVersion:spec.version??null,commit,version,image,arms,custom:file!==builtin,
    sourceCommit:await git(root,'rev-parse','HEAD').catch(()=>null),
    skill:{digest:hash(spec.skill),version:spec.skillVersion??null,commit:spec.skillCommit??null},
    model,effort,rounds,count,minutes,calls,tokens,budget,rates,spend,reserve,schedule,readme:!!v.readme,
    source:hash(JSON.stringify([...files,...extra].map(([n,b])=>[n,hash(b)]))),oracle:hash(oracle),scenario:hash(JSON.stringify(spec)),
    estimatedTokens:estimate*count,estimatedCostRange:rates?[Math.min(...rates),Math.max(...rates)].map(n=>n*estimate*count/1e6):null,
    maxMinutes:minutes*count,permissions:'workspace-write, approval never',provider:capabilities.name,capabilities,adapterHash:hash(JSON.stringify(selected)),authEnv};
  plan.id=hash(JSON.stringify(plan)).slice(0,20);
  return {plan,files,cases,oracle,spec,extra,adapter,selected};
}

async function put(root,name,body) {
  const path=join(root,name);
  await mkdir(dirname(path),{recursive:true});
  await writeFile(path,body,{flag:'wx'});
}
export async function workspace(root,data,command,c) {
  const {plan:p,spec,files}=data;
  for(const [name,body] of files) await put(root,name,body);
  const parallel=c.id==='parallel'&&!p.custom;
  const config=validateConfig({...MANAGED_DEFAULTS,adaptation:{enabled:false},skills:{enabled:true},
    ...benchmarkProvider(data.adapter,p.model,p.effort,command),
    limits:{...MANAGED_DEFAULTS.limits,maxAttemptsPerTask:1,maxAgentCalls:p.calls,maxMinutes:p.minutes,maxReportedTokens:p.tokens,commandTimeoutSeconds:p.minutes*60},
    ...(parallel?{parallel:{maxWorkers:2,tokenReservePerWorker:Math.max(1,Math.floor(p.tokens/2))}}:{}),
    quality:{gates:parallel?c.edit.map((path,i)=>({id:'public-'+i,scope:'unit',stage:'task',argv:[...spec.check,c.id+'-'+i],paths:[path]})):[{id:"public-unit" ,scope:"unit",stage:"task",argv:[...spec.check,c.id],paths:c.edit}]},
    checks:{task:[],final:[spec.check]}});
  await put(root,'.autodev/config.json',JSON.stringify(config));
  await put(root,'tools/agent-skills/registry/skills.json',JSON.stringify({version:1,skills:[{id:'domain',path:'skills/domain/SKILL.md',keywords:[c.task]}]}));
  await put(root,'tools/agent-skills/skills/domain/SKILL.md',spec.skill);
  await git(root,'init','-b','main');
  await git(root,'config','user.name','Benchmark');
  await git(root,'config','user.email','benchmark@example.invalid');
  await git(root,'add','-f','.');
  await git(root,'commit','-qm','Initial fixture');
  return git(root,'rev-parse','HEAD^{tree}');
}

export async function baseline(root,p,command,task) {
  const config=validateConfig(JSON.parse(await readFile(join(root,'.autodev/config.json'),'utf8')));
  const result=await callProvider({direct:true,role:'developer',config,cwd:root,directory:join(root,'.git','benchmark-direct'),
    prompt:task,timeoutMs:p.minutes*60000,ensureGroupExit:true});
  const {usage,usageDetails:details={},toolCalls=null,skillsUsed}=result;
  const input=details.inputTokens??null,cached=details.cachedInputTokens??null;
  return {cwd:root,status:!result.error&&usage.known?'ready':result.timedOut?'timeout':'failed',calls:1,retries:0,toolCalls,
    used:skillsUsed??null,input,cached,uncached:cached==null?null:input-cached,output:details.outputTokens??null,total:usage.known?usage.tokens:null};
}

export async function managed(root,mode,task) {
  const state=await startRun(await openProject(root),task,{}, {disableSkills:mode==='Orchestrator',onEvent:()=>{}});
  const r=runMetrics(state,'benchmark');
  return {parallelism:r.parallelism,knownTokens:r.knownTokens,receipts:r.receipts,stateWrites:r.stateWrites,stateBytesWritten:r.stateBytesWritten,cwd:state.worktree,status:state.status,route:r.mode,calls:r.calls,retries:r.retries,toolCalls:r.toolCalls,
    used:r.used,supplied:r.supplied,selected:r.selected,verificationMs:r.verificationMs,reused:r.reused,blocks:r.blocks,
    cpuMs:r.cpuMs,promptBytes:r.promptBytes,input:r.input,cached:r.cached,uncached:r.uncached,output:r.output,total:r.total};
}

export function price(row,rates) {
  if(!rates||![row.uncached,row.cached,row.output].every(Number.isFinite)) return null;
  return (row.uncached*rates[0]+row.cached*rates[1]+row.output*rates[2])/1e6;
}
async function verify(cwd,argv,ms,metrics) {
  if(ms<=0) return null;
  const env=Object.fromEntries(['PATH','HOME','TMPDIR','TEMP','SystemRoot','BENCH_CHROME','LANG','USER','LOGNAME','SHELL','__CF_USER_TEXT_ENCODING','XPC_FLAGS','XPC_SERVICE_NAME','DISPLAY','XDG_RUNTIME_DIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
  const r=await execute(argv,{cwd,timeoutMs:ms,ensureGroupExit:true,env});
  if(metrics&&/^\{"productIdReads":\d+\}$/.test(r.stdout.trim())) metrics.productIdReads=JSON.parse(r.stdout).productIdReads;
  return passed(r)?true:r.code===1&&!r.timedOut&&!r.overflow&&!r.interrupted?false:null;
}
export async function attempt(data,item,run,expectedTree,provider) {
  const start=performance.now();
  const {plan:p,spec,oracle,cases}=data,c=cases.find(x=>x.id===item.id);
  const files=c.id==='large'?new Map([...data.files,...data.extra]):data.files;
  const parent=await realpath(await mkdtemp(join(tmpdir(),'ao-bench-')));
  const root=join(parent,'source'),judge=join(parent,'judge');
  const command=provider??providerCommand(data.selected).command;
  const acceptance=[process.execPath,join(parent,'accept.mjs'),c.id];
  try {
    await mkdir(root);
    const tree=await workspace(root,{...data,files},command,c);
    assert(!expectedTree||tree===expectedTree,'Fixture tree changed');

    const parallel=c.id==='parallel'&&!p.custom;
    const task=c.task.trim()+' Only edit '+c.edit.join(', ')+'. '+(parallel?'Local commits allowed. Do not push. ':'Do not commit or push. ')+'Public check argv: '+JSON.stringify([...spec.check,c.id])+'.';
    if(!run) {
      await put(parent,'accept.mjs',oracle);
      assert(await verify(root,spec.check,10000)===true,'Initial smoke check failed');
      assert(await verify(root,[...spec.check,c.id],10000)===false,'Public test must reproduce the defect');
      assert(await verify(root,acceptance,30000)===false,'Initial acceptance must fail');
      return tree;
    }
    const agentStart=performance.now(),limit=p.minutes*60000;
    assert(agentStart-start<limit,"Setup timeout");
    const outcome=await run(root,item.mode,task,command,p,Math.max(1,Math.floor(limit-(agentStart-start))));
    const {cwd,...metrics}=outcome;
    const row={...item,...metrics,tree,taskHash:hash(task),interventions:0,humanMs:null,subscriptionCost:null,setupMs:Math.round(agentStart-start),agentMs:Math.round(performance.now()-agentStart),check:null,acceptance:null,success:false};
    row.cost=price(row,p.rates);
    try {
      await put(parent,'accept.mjs',oracle);
      const changed=await git(cwd,'diff','--name-only',tree);
      const extra=await git(cwd,'ls-files','--others','--exclude-standard');
      row.scope=(parallel||await git(cwd,'rev-parse','HEAD^{tree}')===tree)&&!extra&&changed.split('\n').every(name=>c.edit.includes(name))&&!!changed;
      for(const [name,body] of files) {
        const path=join(cwd,name);
        assert(await realpath(path)===path&&(await lstat(path)).isFile(),'Invalid candidate');
        await put(judge,name,c.edit.includes(name)?await readFile(path):body);
      }
      const remaining=()=>Math.floor(limit-(performance.now()-start));
      row.regression=await verify(judge,spec.check,remaining());
      row.regressions=row.regression==null?null:Number(!row.regression);
      row.check=await verify(judge,[...spec.check,c.id],remaining());
      for(const name of files.keys()) {
        const original=c.edit.includes(name)?await readFile(join(cwd,name)):files.get(name);
        assert(original.equals(await readFile(join(judge,name))),'Check modified the evaluated inputs');
      }
      row.acceptance=await verify(judge,acceptance,remaining(),row);
      row.success=row.regression===true&&row.scope&&row.status==='ready'&&row.check===true&&row.acceptance===true&&row.total!=null&&row.total<=p.tokens&&remaining()>=0;
    } catch {row.verificationError=true;}
    row.ms=Math.round(performance.now()-start);
    row.evaluationMs=Math.max(0,row.ms-row.setupMs-row.agentMs);
    return row;
  } finally {await rm(parent,{recursive:true,force:true});}
}

export function admission(plan,rows) {
  if(plan.spend!=null) {
    if(rows.some(r=>r.cost==null)) return 'unknown cost';
    if(rows.reduce((n,r)=>n+r.cost,0)+plan.reserve>plan.spend) return 'insufficient remaining spend';
  }
  if(rows.some(r=>r.total==null)) return 'unknown usage';
  if(rows.some(r=>r.total>plan.tokens)) return 'arm budget exceeded';
  if(rows.reduce((n,r)=>n+r.total,0)+plan.tokens>plan.budget) return 'insufficient remaining tokens';
  return null;
}
async function main() {
  const {values:v}=parseArgs({options:{
    ...Object.fromEntries(['adapter','auth-env','suite','scenario','modes','image','model','effort','rounds','budget','tokens','minutes','calls','rates','estimate','spend','manifest','confirm','out'].map(k=>[k,{type:'string'}])),
    'dry-run':{type:'boolean'},readme:{type:'boolean'}
  }});
  const data=await prepare(v),{plan}=data;
  if(v.confirm===undefined||v['dry-run']) {
    console.log(JSON.stringify({dryRun:true,plan,confirmation:'Review the plan and repeat the same options with --confirm '+plan.id+' instead of --dry-run'},null,2));
    return;
  }
  assert(v.confirm===plan.id&&plan.model!=='unspecified'&&v.budget,'Require explicit model, budget and matching dry-run ID');
  assert(!process.env.AUTODEV_WORKTREE_ROOT,'Benchmark requires isolated default worktree placement');
  for(const key of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY']) assert(!process.env[key],'Unset '+key);
  process.env.GIT_CONFIG_GLOBAL=process.platform==='win32'?'NUL':'/dev/null';
  process.env.GIT_CONFIG_NOSYSTEM='1';
  assert(plan.image&&plan.authEnv.every(k=>process.env[k]),'Missing image or requested credential variable');
  const dir=resolve(v.out||'benchmark-'+Date.now());
  await mkdir(dir,{mode:0o700});
  const [binary,...prefix]=providerCommand(data.selected).command;
  const cli=await execute(['docker','run','--rm','--pull=never','--network=none','--entrypoint',binary,plan.image,...prefix,'--version'],{cwd:dir,timeoutMs:20000});
  assert(passed(cli)&&/^[a-zA-Z0-9 ._+-]{1,100}$/.test(cli.stdout.trim()),'Cannot verify isolated provider version');
  const reproduce=['npm run benchmark -- --dry-run',plan.custom?'--manifest MANIFEST_PATH':'',
    '--suite',plan.suite,'--model',plan.model,...(plan.effort?['--effort',plan.effort]:[]),
    ...(v.adapter?['--adapter','ADAPTER_PATH']:[]),...(plan.authEnv.length?['--auth-env',plan.authEnv.join(',')]:[]),'--image',plan.image,
    '--rounds',plan.rounds,'--budget',plan.budget,'--tokens',plan.tokens,'--minutes',plan.minutes,'--calls',plan.calls,
    '--estimate',plan.estimatedTokens/plan.count,'--modes',plan.arms.map(a=>['baseline','orchestrator','skills'][modes.indexOf(a)]).join(','),
    ...(v.scenario?['--scenario',v.scenario]:[]),...(plan.rates?['--rates',plan.rates.join(',')]:[]),
    ...(plan.spend?['--spend',plan.spend]:[]),...(plan.readme?['--readme']:[])].filter(Boolean).join(' ');
  const report={plan,environment:{reproduce,node:process.version,platform:process.platform,os:release(),arch:process.arch,processors:cpus().length,
    memory:totalmem(),agentVersion:cli.stdout.trim(),startedAt:new Date().toISOString()},rows:[],stop:'preflight'};
  const trees=new Map();
  for(const c of data.cases) trees.set(c.id,await attempt(data,{id:c.id}));
  const dispatch=isolated;
  for(const item of plan.schedule) {
    report.stop=admission(plan,report.rows);
    if(report.stop) break;
    const start=performance.now();
    try {
      report.rows.push(await attempt(data,item,dispatch,trees.get(item.id)));
    } catch {
      report.rows.push({...item,status:'infrastructure error',total:null,cost:null,calls:null,success:false,ms:Math.round(performance.now()-start)});
    }
    report.stop='in progress';
    await publish(dir,report);
    const last=report.rows.at(-1);
    if(last.total==null||last.total>plan.tokens||last.regression==null||last.acceptance==null||last.check==null||plan.spend!=null&&last.cost==null||last.calls===0) {
      report.stop=last.calls===0?'dispatch blocked':admission(plan,report.rows)||'incomplete verification';
      break;
    }
    report.stop=null;
  }
  await publish(dir,report,v.readme);
  console.log(dir);
  if(report.stop||report.rows.some(r=>!r.success)) process.exitCode=1;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) main().catch(e=>{console.error(e.message);process.exitCode=1;});
