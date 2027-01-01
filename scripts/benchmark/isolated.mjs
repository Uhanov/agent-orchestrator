import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {execute,passed} from '../../src/process.mjs';

export const repo=fileURLToPath(new URL('../../',import.meta.url));
export function containerArgs(image,root,name,authEnv=[]) {
  // Explicit mounts only. Never expose the checkout, oracle, history or reports.
  const mounts=['src','package.json','scripts/benchmark/run.mjs','scripts/benchmark/report.mjs','scripts/benchmark/isolated.mjs'];
  return ['docker','run','--rm','--pull=never','--name',name,'-i','--user',process.getuid()+':'+process.getgid(),
    '--workdir',root,'--env','HOME=/tmp',...authEnv.flatMap(k=>['--env',k]),
    '--volume',root+':'+root+':rw',...mounts.flatMap(f=>['--volume',resolve(repo,f)+':/bench/'+f+':ro']),
    '--entrypoint','node',image,'/bench/scripts/benchmark/isolated.mjs'];
}
export async function isolated(root,mode,task,command,plan,timeoutMs) {
  const name='ao-'+randomUUID();
  const result=await execute(containerArgs(plan.image,root,name,plan.authEnv),{cwd:root,timeoutMs,
    input:JSON.stringify({mode,task,command,model:plan.model,minutes:plan.minutes})});
  if(!passed(result)) {
    await execute(['docker','rm','-f',name],{cwd:root,timeoutMs:10000});
    return {cwd:root,status:result.timedOut?'timeout':'provider or container failure',calls:null,total:null};
  }
  const receipt=JSON.parse(result.stdout.trim().split('\n').at(-1));
  if(receipt.cwd!==root&&!resolve(receipt.cwd).startsWith(root+'/')) throw Error('Invalid candidate path');
  return receipt;
}
async function worker() {
  const {baseline,managed}=await import('./run.mjs');
  let input='';
  for await(const part of process.stdin) input+=part;
  const {mode,task,command,...plan}=JSON.parse(input);
  const root=process.cwd();
  const result=mode==='Baseline'?await baseline(root,plan,command,task):await managed(root,mode,task);
  console.log(JSON.stringify(result));
}

if(process.argv[1]==='/bench/scripts/benchmark/isolated.mjs') void worker();
