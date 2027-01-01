import {mkdir,mkdtemp,readFile,realpath,rm,writeFile,lstat} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {DEFAULT_CONFIG,openProject,validateConfig} from '../../src/project.mjs';
import {execute,git,passed} from '../../src/process.mjs';
import {inspectCodexCLI,codexArgumentPrefix} from '../../src/providers.mjs';
import {codexUsage} from '../../src/tokenUsage.mjs';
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
  const suite=v.suite||'quick',size={quick:1,standard:2,full:Infinity}[suite];
  const rounds=Number(v.rounds??({quick:1,standard:3,full:6}[suite]));
  const tokens=Number(v.tokens??60000),minutes=Number(v.minutes??5),calls=Number(v.calls??6);
  const model=v.model||'unspecified',effort=v.effort||'low';
  assert(Object.hasOwn({quick:1,standard:1,full:1},suite)&&size&&[rounds,tokens,minutes,calls].every(positive)&&rounds<=100&&minutes<=300,'Invalid limits or suite');
  assert(/^[a-zA-Z0-9._-]+$/.test(model)&&/^[a-z]+$/.test(effort),'Invalid model or effort');
  assert(Array.isArray(spec.check)&&spec.check.length&&spec.check.every(x=>typeof x==='string'&&x),'Expected trusted check argv');
  assert(typeof spec.skill==='string'&&spec.skill.trim()&&Buffer.byteLength(spec.skill)<=12000,'Provide concise specialist guidance');
  const files=new Map();
  for(const name of spec.files) {
    assert(/^[\w./-]+$/.test(name)&&!name.split('/').some(s=>!s||s.startsWith('.'))&&!name.startsWith('tools/agent-skills/'),'Unsafe source path');
    const path=join(root,name);
    assert(await realpath(path)===path&&(await lstat(path)).isFile(),'Expected a regular project file');
    files.set(name,await readFile(path));
  }
  const cases=spec.cases.slice(0,size);
  assert(cases.length&&new Set(cases.map(c=>c.id)).size===cases.length,'Expected distinct cases');
  for(const c of cases) assert(/^[\w-]+$/.test(c.id)&&typeof c.task==='string'&&c.task.trim()&&c.edit.length&&c.edit.every(n=>files.has(n)),'Invalid case');
  const oracle=await readFile(resolve(dirname(file),spec.accept));
  const schedule=[];
  for(let i=0;i<rounds;i++) for(const [j,c] of cases.entries()) {
    const order=modes.map((_,k)=>modes[(i+j+k)%3]);
    if(Math.floor(i/3)%2) order.reverse();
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
  const plan={suite,model,effort,rounds,count,minutes,calls,tokens,budget,rates,spend,reserve,schedule,readme:!!v.readme,
    source:hash(JSON.stringify([...files].map(([n,b])=>[n,hash(b)]))),oracle:hash(oracle),scenario:hash(JSON.stringify(spec)),
    estimatedTokens:estimate*count,estimatedCostRange:rates?[Math.min(...rates),Math.max(...rates)].map(n=>n*estimate*count/1e6):null,
    maxMinutes:minutes*count,permissions:'workspace-write, approval never',provider:'codex'};
  plan.id=hash(JSON.stringify(plan)).slice(0,20);
  return {plan,files,cases,oracle,spec};
}

async function put(root,name,body) {
  const path=join(root,name);
  await mkdir(dirname(path),{recursive:true});
  await writeFile(path,body,{flag:'wx'});
}
export async function workspace(root,data,command,c) {
  const {plan:p,spec,files}=data;
  for(const [name,body] of files) await put(root,name,body);
  const config=validateConfig({...DEFAULT_CONFIG,adaptation:{enabled:false},skills:{enabled:true},
    codex:{command,models:{developer:p.model,planner:p.model,reviewer:p.model}},
    limits:{...DEFAULT_CONFIG.limits,maxAttemptsPerTask:1,maxAgentCalls:p.calls,maxMinutes:p.minutes,maxReportedTokens:p.tokens,commandTimeoutSeconds:p.minutes*60},
    quality:{gates:[{id:"public-unit",scope:"unit",stage:"task",argv:[...spec.check,c.id],paths:c.edit}]},
    checks:{task:[],final:[spec.check]}});
  await put(root,'.autodev/config.json',JSON.stringify(config));
  await put(root,'tools/agent-skills/registry/skills.json',JSON.stringify({version:1,skills:[{id:'domain',path:'skills/domain/SKILL.md',keywords:data.cases.map(c=>c.task)}]}));
  await put(root,'tools/agent-skills/skills/domain/SKILL.md',spec.skill);
  await git(root,'init','-b','main');
  await git(root,'config','user.name','Benchmark');
  await git(root,'config','user.email','benchmark@example.invalid');
  await git(root,'add','-f','.');
  await git(root,'commit','-qm','Initial fixture');
  return git(root,'rev-parse','HEAD^{tree}');
}

export async function baseline(root,p,command,task) {
  const caps=await inspectCodexCLI(command,root);
  const args=[...codexArgumentPrefix(command,caps,{cwd:root,model:p.model}),'--ephemeral','--json','--color','never','-c','approval_policy="never"'];
  if(caps.flags.cwd==='exec') args.push('--cd',root);
  if(caps.flags.model==='exec') args.push('--model',p.model);
  if(caps.flags.sandbox==='exec') args.push('--sandbox','workspace-write');
  const result=await execute([...args,'--','-'],{cwd:root,input:task,timeoutMs:p.minutes*60000,ensureGroupExit:true});
  const {usage,details,toolCalls,skillsUsed}=codexUsage(result.stdout);
  const input=details.inputTokens??null,cached=details.cachedInputTokens??null;
  return {cwd:root,status:passed(result)?'ready':result.timedOut?'timeout':'failed',calls:1,retries:0,toolCalls,
    used:skillsUsed??null,input,cached,uncached:cached==null?null:input-cached,output:details.outputTokens??null,total:usage.known?usage.tokens:null};
}

export async function managed(root,mode,task) {
  const state=await startRun(await openProject(root),task,{}, {disableSkills:mode==='Orchestrator',onEvent:()=>{}});
  const r=runMetrics(state,'benchmark');
  return {cwd:state.worktree,status:state.status,route:r.mode,calls:r.calls,retries:r.retries,toolCalls:r.toolCalls,
    used:r.used,supplied:r.supplied,selected:r.selected,verificationMs:r.verificationMs,reused:r.reused,blocks:r.blocks,
    cpuMs:r.cpuMs,promptBytes:r.promptBytes,input:r.input,cached:r.cached,uncached:r.uncached,output:r.output,total:r.total};
}

export function price(row,rates) {
  if(!rates||![row.uncached,row.cached,row.output].every(Number.isFinite)) return null;
  return (row.uncached*rates[0]+row.cached*rates[1]+row.output*rates[2])/1e6;
}
async function verify(cwd,argv,ms) {
  if(ms<=0) return null;
  const r=await execute(argv,{cwd,timeoutMs:ms,ensureGroupExit:true});
  return passed(r)?true:r.code===1&&!r.timedOut&&!r.overflow&&!r.interrupted?false:null;
}
export async function attempt(data,item,run,expectedTree,provider) {
  const {plan:p,spec,files,oracle,cases}=data,c=cases.find(x=>x.id===item.id);
  const parent=await realpath(await mkdtemp(join(tmpdir(),'ao-bench-')));
  const root=join(parent,'source'),judge=join(parent,'judge');
  const command=provider??['codex','-c','model_reasoning_effort="'+p.effort+'"'];
  const acceptance=[process.execPath,join(parent,'accept.mjs'),c.id];
  try {
    await mkdir(root);
    const tree=await workspace(root,data,command,c);
    assert(!expectedTree||tree===expectedTree,'Fixture tree changed');
    await put(parent,'accept.mjs',oracle);
    const task=c.task.trim()+' Only edit '+c.edit.join(', ')+'. Do not commit or push. Public check argv: '+JSON.stringify([...spec.check,c.id])+'.';
    if(!run) {
      assert(await verify(root,spec.check,10000)===true,'Initial smoke check failed');
      assert(await verify(root,[...spec.check,c.id],10000)===false,'Public test must reproduce the defect');
      assert(await verify(root,acceptance,10000)===false,'Initial acceptance must fail');
      return tree;
    }
    const start=performance.now(),limit=p.minutes*60000;
    const outcome=await run(root,item.mode,task,command);
    const {cwd,...metrics}=outcome;
    const row={...item,...metrics,tree,taskHash:hash(task),interventions:0,agentMs:Math.round(performance.now()-start),check:null,acceptance:null,success:false};
    row.cost=price(row,p.rates);
    try {
      assert(hash(await readFile(acceptance[1]))===p.oracle,'Acceptance changed');
      const changed=await git(cwd,'diff','--name-only',tree);
      const extra=await git(cwd,'ls-files','--others','--exclude-standard');
      row.scope=await git(cwd,'rev-parse','HEAD^{tree}')===tree&&!extra&&changed.split('\n').every(name=>c.edit.includes(name))&&!!changed;
      for(const [name,body] of files) {
        const path=join(cwd,name);
        assert(await realpath(path)===path&&(await lstat(path)).isFile(),'Invalid candidate');
        await put(judge,name,c.edit.includes(name)?await readFile(path):body);
      }
      const remaining=()=>Math.floor(limit-(performance.now()-start));
      row.check=await verify(judge,[...spec.check,c.id],remaining());
      for(const name of files.keys()) {
        const original=c.edit.includes(name)?await readFile(join(cwd,name)):files.get(name);
        assert(original.equals(await readFile(join(judge,name))),'Check modified the evaluated inputs');
      }
      row.acceptance=await verify(judge,acceptance,remaining());
      row.success=row.scope&&row.status==='ready'&&row.check===true&&row.acceptance===true&&row.total!=null&&row.total<=p.tokens&&remaining()>=0;
    } catch {row.verificationError=true;}
    row.ms=Math.round(performance.now()-start);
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
    ...Object.fromEntries(['suite','model','effort','rounds','budget','tokens','minutes','calls','rates','estimate','spend','manifest','confirm','out'].map(k=>[k,{type:'string'}])),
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
  const dir=resolve(v.out||'benchmark-'+Date.now());
  await mkdir(dir,{mode:0o700});
  const cli=await inspectCodexCLI(['codex','-c','model_reasoning_effort="'+plan.effort+'"'],process.cwd());
  assert(cli.json&&cli.version,'Codex must expose JSON and version');
  const report={plan,environment:{node:process.version,platform:process.platform,codex:cli.version,startedAt:new Date().toISOString()},rows:[],stop:'preflight'};
  const trees=new Map();
  for(const c of data.cases) trees.set(c.id,await attempt(data,{id:c.id}));
  const dispatch=(root,mode,task,command)=>mode===modes[0]?baseline(root,plan,command,task):managed(root,mode,task);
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
    if(last.total==null||last.total>plan.tokens||last.acceptance==null||last.check==null||plan.spend!=null&&last.cost==null||last.calls===0) {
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
