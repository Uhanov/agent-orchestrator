import { roleContract } from './contracts.mjs';
import { join, resolve } from 'node:path';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { execute, passed } from './process.mjs';

import {codexUsage} from './tokenUsage.mjs';
import {providerCommand,resolveProviderCommand} from './command.mjs';
import {homedir} from 'node:os';

const codexCapabilities=new Map();
export async function inspectCodexCLI(command,cwd) {
  const path=await resolveProviderCommand(command,cwd);
  const stamps=await Promise.all([path,join(process.env.CODEX_HOME||join(homedir(),'.codex'),'config.toml'),
    join(cwd,'.autodev','config.json'),...command.slice(1).filter(x=>/\.(?:m?js|cjs)$/.test(x))].filter(Boolean).map(async x=>{
    const f=await stat(resolve(cwd,x)).catch(()=>null);
    return f && [f.ino,f.size,f.ctimeMs];
  }));
  const key=JSON.stringify([command,cwd,path,stamps,process.env.PATH,process.env.CODEX_HOME]);
  if(codexCapabilities.has(key)) return codexCapabilities.get(key);
  const top=await execute([...command,'--help'],{cwd,timeoutMs:10000,maxBytes:128*1024});
  const exec=await execute([...command,'exec','--help'],{cwd,timeoutMs:10000,maxBytes:128*1024});
  if(!passed(top)||!passed(exec)) throw new Error('Codex CLI compatibility preflight could not read help output.');
  const globalText=top.stdout+top.stderr,execText=exec.stdout+exec.stderr;
  const has=(text,name)=>new RegExp('(?:^|\\n)\\s*(?:-[^\\n,]+,\\s*)?--'+name+'(?:[ <=>]|$)','m').test(text);
  const flags={approval:has(globalText,'ask-for-approval')?'global':has(execText,'ask-for-approval')?'exec':null,
    sandbox:has(execText,'sandbox')?'exec':has(globalText,'sandbox')?'global':null,
    cwd:has(execText,'cd')?'exec':has(globalText,'cd')?'global':null,
    model:has(execText,'model')?'exec':has(globalText,'model')?'global':null};
  if (!flags.approval || !flags.sandbox || !flags.cwd || !flags.model)
    throw new Error('Codex CLI lacks required approval, sandbox, workspace or model arguments.');
  const result={version:(await execute([...command,'--version'],{cwd,timeoutMs:10000,maxBytes:8192})).stdout.trim(),flags,
    commands:['resume','review','mcp','fork'].filter(name=>new RegExp('^\\s+'+name+'\\s','m').test(globalText)),
    json:has(execText,'json')};
  codexCapabilities.set(key,result);
  return result;
}
export function codexArgumentPrefix(command,capabilities,{sandbox='workspace-write',cwd='',model}={}) {
  const prefix=[...command];
  for (const [name,value,location] of [
    ['ask-for-approval','never',capabilities.flags.approval],
    ['sandbox',sandbox,capabilities.flags.sandbox],
    ['cd',cwd,capabilities.flags.cwd],
    ['model',model,capabilities.flags.model]
  ]) {
    if (location==='global' && value) prefix.push('--'+name,value);
  }
  return [...prefix,'exec'];
}
export const REQUIRED_CAPABILITIES=['read-only','workspace-write','structured-output','usage-reporting'];
export function validateProvider(provider,validArgv) {
  if(provider===undefined) return;
  if(!provider || typeof provider!=='object' || Array.isArray(provider)) throw new Error('Invalid provider');
  if(provider.models!==undefined&&(!provider.models||typeof provider.models!=='object'||Array.isArray(provider.models))) throw Error('Invalid provider models');
  if(provider.kind==='codex' && Object.keys(provider).every(k=>k==='kind')) return;
  if(provider.kind!=='json-cli' || Object.keys(provider).some(k=>!['kind','command','capabilities','trustedAdapter','models','effort','name'].includes(k)) ||
     (provider.name!==undefined&&typeof provider.name!=='string') || (provider.name!==undefined&&!/^[a-zA-Z0-9._-]{1,60}$/.test(provider.name)) ||
     (provider.effort!==undefined&&(!Array.isArray(provider.capabilities)||!provider.capabilities.includes('reasoning-effort')||typeof provider.effort!=='string'||!provider.effort.trim())) ||
     !validArgv(provider.command) || provider.trustedAdapter!==true || !Array.isArray(provider.capabilities) ||
     !REQUIRED_CAPABILITIES.every(c=>provider.capabilities.includes(c))) throw new Error('Invalid provider or missing trusted adapter capabilities');
}
export function providerIdentity(config) {
  return [config.provider??null,config.codex??null];
}
export function providerModels(config) {
  return config?.provider?.models??config?.codex?.models??{};
}
export function setModel(config,role,value) {
  const target=config.provider?.kind==='json-cli'?config.provider:config.codex;
  target.models??={...providerModels(config)};
  if(value) target.models[role]=value;
  else delete target.models[role];
}
export function effortFor(config) {
  if(config?.provider?.kind==='json-cli') return config.provider.effort??null;
  const args=config?.codex?.command||[],i=args.indexOf('--effort');
  if(i>=0) return args[i+1]??null;
  return args.find(s=>s.startsWith('model_reasoning_effort='))?.match(/^model_reasoning_effort="([\w-]+)"$/)?.[1]??null;
}
export function adapterCapabilities(config) {
  const custom=config?.provider?.kind==='json-cli';
  const supports=k=>Array.isArray(config?.provider?.capabilities)&&config.provider.capabilities.includes(k);
  return {kind:custom?'json-cli':'codex',name:custom?config.provider.name||'JSON CLI':'Codex CLI',
    evidence:custom?'owner declaration':'adapter contract',models:null,modelSelection:custom?supports('model-selection')||null:true,
    effort:custom?supports('reasoning-effort')||null:true,parallel:custom?supports('parallel')||null:true,
    direct:custom?supports('direct'):true,sandbox:['read-only','workspace-write'].filter(k=>!custom||supports(k)),
    usage:custom?supports('usage-reporting'):true,cachedInput:custom?supports('cached-input')||null:true,
    toolCalls:custom?supports('tool-calls')||null:true,authentication:null};
}
export function modelFor(config,role) {
  const models=providerModels(config);
  return models[role] || (['discovery','supervisor','parallelPlanner'].includes(role)?models.planner:undefined);
}
// Owner-installed wrappers must implement sandbox modes themselves.
// Neither a capability declaration nor this adapter proves OS enforcement.
export async function callJsonCLI({role,config,cwd,directory,prompt,timeoutMs,schema,validate,direct=false}) {
  await mkdir(directory,{recursive:true,mode:0o700});
  const requestPath=join(directory,'request.json'),responsePath=join(directory,'response.json');
  const request={version:1,role,...(direct?{operation:"direct"}:{}),...(config.provider.effort?{effort:config.provider.effort}:{}),model:modelFor(config,role)||null,sandbox:roleContract(role).sandbox,
    workspace:cwd,prompt,schema,responsePath,timeoutMs};
  await writeFile(requestPath,JSON.stringify(request),{mode:0o600,flag:'wx'});
  const result=await execute([...config.provider.command,'--request',requestPath],{cwd,timeoutMs,log:join(directory,'events.json'),ensureGroupExit:true});
  // Meter even unsuccessful calls if the wrapper provides a valid envelope.
  let response;
  try {response=JSON.parse(await readFile(responsePath,'utf8'));} catch {}
  const u=response?.usage;
  const known=response?.version===1 && Number.isSafeInteger(u?.inputTokens) && u.inputTokens>=0 && Number.isSafeInteger(u?.outputTokens) && u.outputTokens>=0 && Number.isSafeInteger(u.inputTokens+u.outputTokens) &&
    (u.cachedInputTokens===undefined || (Number.isSafeInteger(u.cachedInputTokens) && u.cachedInputTokens>=0 && u.cachedInputTokens<=u.inputTokens)) &&
    (u.reasoningOutputTokens===undefined || (Number.isSafeInteger(u.reasoningOutputTokens) && u.reasoningOutputTokens>=0 && u.reasoningOutputTokens<=u.outputTokens));
  const usage={known,tokens:known?u.inputTokens+u.outputTokens:0};
  const details=known ? {usageDetails:Object.fromEntries(['inputTokens','outputTokens','cachedInputTokens','reasoningOutputTokens'].filter(k=>Number.isSafeInteger(u[k])&&u[k]>=0).map(k=>[k,u[k]]))} : {};
  details.timedOut=result.timedOut;
  if(!passed(result) || !response || response.version!==1) return {...details,usage,error:'JSON CLI adapter failed or returned an invalid envelope; inspect local logs.'};
  if(Number.isSafeInteger(response.toolCalls)&&response.toolCalls>=0) details.toolCalls=response.toolCalls;
  if (Array.isArray(response.skillsUsed)) details.skillsUsed=response.skillsUsed.filter(id=>typeof id==='string'&&/^[a-z0-9_-]{1,64}$/i.test(id));
  try {return {...details,usage,value:validate(role,response.value)};} catch(error) {return {...details,usage,error:error.message};}
}
async function callCodex({ role, schema,validate,direct=false,commands, config, cwd, directory, prompt, timeoutMs, ensureGroupExit = false, resourceReview = false }) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const responsePath = join(directory, 'response.json'), schemaPath = join(directory, 'schema.json');
  if(!direct) await writeFile(schemaPath, JSON.stringify(schema), { mode: 0o600 });
  const workspace = resolve(cwd);
  const {sandbox} = roleContract(role);
  const compatible=await inspectCodexCLI(config.codex.command,workspace);
  const model = modelFor(config,role);
  const args = [...codexArgumentPrefix(config.codex.command,compatible,{sandbox,cwd:workspace,model}), '--ephemeral', '--json', '--color', 'never', '-c', 'approval_policy="never"'];
  if (compatible.flags.sandbox==='exec') args.push('--sandbox',sandbox);
  if (compatible.flags.cwd==='exec') args.push('--cd',workspace);
  if(!direct) args.push('--output-schema',schemaPath,'--output-last-message',responsePath);
  if (model && compatible.flags.model==='exec') args.push('--model', model);
  args.push('--', '-');
  const input=direct?prompt:`Workspace: ${workspace}\nRole: ${role}. Sandbox: ${sandbox}.\n\n${prompt}`;
  await writeFile(join(directory, 'invocation.json'), JSON.stringify({ role, cwd: workspace, sandbox, promptSource:'stdin', command: config.codex.command[0] }, null, 2), { mode: 0o600 });
  const result = await execute(args, { cwd: workspace, input, timeoutMs, log: join(directory, 'events.json'), ensureGroupExit });

  const measured = codexUsage(result.stdout,commands?.consume);
  const usage = measured.usage;
  const details = {commandStats:commands?.summary(),timedOut:result.timedOut,skillsUsed:measured.skillsUsed,usageDetails:measured.details,toolCalls:measured.toolCalls};
  if (!passed(result)) return { ...details, usage, error: result.timedOut ? 'Agent process timed out before completion. Inspect the candidate and private receipt.' : 'Agent process failed or exceeded output limit; inspect local event log.' };
  if(direct) return {...details,usage};
  try { return { value: validate(role, JSON.parse(await readFile(responsePath, 'utf8'))), usage, ...details }; }
  catch (error) { return { ...details, usage, error: error.message }; }
}


export async function dispatchProvider(options) {
  const profile=adapterCapabilities(options.config);
  if(options.direct&&!profile.direct) throw Error('Adapter does not declare direct execution');
  if(options.config.provider?.kind==='json-cli') return callJsonCLI(options);
  if(!options.config.provider||options.config.provider.kind==='codex') return callCodex(options);
  throw Error('Unsupported coding provider');
}
export async function inspectProvider(config,cwd) {
  if(adapterCapabilities(config).kind==='codex') await inspectCodexCLI(providerCommand(config).command,cwd);
}
export function benchmarkProvider(adapter,model,effort,command) {
  const models=model?{developer:model,reviewer:model,planner:model}:{};
  if(adapter==null) return {codex:{models,command:command||['codex',...(effort?['-c','model_reasoning_effort='+JSON.stringify(effort)]:[])]}};
  validateProvider(adapter,v=>Array.isArray(v)&&v.length&&v.every(s=>typeof s==='string'&&s&&!s.includes('\0')));
  const caps=adapterCapabilities({provider:adapter});
  if(adapter.kind!=='json-cli'||!caps.direct||!caps.modelSelection) throw Error('Benchmark adapter requires direct and model-selection');
  if(effort&&!caps.effort) throw Error('Adapter does not declare reasoning-effort');
  return {provider:{...adapter,models,...(effort?{effort}:{})}};
}
