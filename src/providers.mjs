import { roleContract } from './contracts.mjs';
import { join } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execute, passed } from './process.mjs';

export const REQUIRED_CAPABILITIES=['read-only','workspace-write','structured-output','usage-reporting'];
export function validateProvider(provider,validArgv) {
  if(provider===undefined) return;
  if(!provider || typeof provider!=='object' || Array.isArray(provider)) throw new Error('Invalid provider');
  if(provider.kind==='codex' && Object.keys(provider).every(k=>k==='kind')) return;
  if(provider.kind!=='json-cli' || Object.keys(provider).some(k=>!['kind','command','capabilities','trustedAdapter'].includes(k)) ||
     !validArgv(provider.command) || provider.trustedAdapter!==true || !Array.isArray(provider.capabilities) ||
     !REQUIRED_CAPABILITIES.every(c=>provider.capabilities.includes(c))) throw new Error('Invalid provider or missing trusted adapter capabilities');
}
export function modelFor(config,role) {
  return config.codex.models[role] || (['discovery','supervisor','parallelPlanner'].includes(role)?config.codex.models.planner:undefined);
}
// Owner-installed wrappers must implement sandbox modes themselves.
// Neither a capability declaration nor this adapter proves OS enforcement.
export async function callJsonCLI({role,config,cwd,directory,prompt,timeoutMs,schema,validate}) {
  await mkdir(directory,{recursive:true,mode:0o700});
  const requestPath=join(directory,'request.json'),responsePath=join(directory,'response.json');
  const request={version:1,role,model:modelFor(config,role)||null,sandbox:roleContract(role).sandbox,
    workspace:cwd,prompt,schema,responsePath,timeoutMs};
  await writeFile(requestPath,JSON.stringify(request),{mode:0o600,flag:'wx'});
  const result=await execute([...config.provider.command,'--request',requestPath],{cwd,timeoutMs,log:join(directory,'events.json'),ensureGroupExit:true});
  // Meter even unsuccessful calls if the wrapper provides a valid envelope.
  let response;
  try {response=JSON.parse(await readFile(responsePath,'utf8'));} catch {}
  const u=response?.usage;
  const known=Number.isSafeInteger(u?.inputTokens) && u.inputTokens>=0 && Number.isSafeInteger(u?.outputTokens) && u.outputTokens>=0 && Number.isSafeInteger(u.inputTokens+u.outputTokens) &&
    (u.cachedInputTokens===undefined || (Number.isSafeInteger(u.cachedInputTokens) && u.cachedInputTokens>=0 && u.cachedInputTokens<=u.inputTokens)) &&
    (u.reasoningOutputTokens===undefined || (Number.isSafeInteger(u.reasoningOutputTokens) && u.reasoningOutputTokens>=0 && u.reasoningOutputTokens<=u.outputTokens));
  const usage={known,tokens:known?u.inputTokens+u.outputTokens:0};
  const details=known ? {usageDetails:Object.fromEntries(['inputTokens','outputTokens','cachedInputTokens','reasoningOutputTokens'].filter(k=>Number.isSafeInteger(u[k])&&u[k]>=0).map(k=>[k,u[k]]))} : {};
  if(!passed(result) || !response || response.version!==1) return {...details,usage,error:'JSON CLI adapter failed or returned an invalid envelope; inspect local logs.'};
  if (Array.isArray(response.skillsUsed)) details.skillsUsed=response.skillsUsed.filter(id=>typeof id==='string');
  try {return {...details,usage,value:validate(role,response.value)};} catch(error) {return {...details,usage,error:error.message};}
}
