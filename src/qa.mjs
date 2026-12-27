import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdir, writeFile, lstat, realpath, readFile } from 'node:fs/promises';
import { join, relative, isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { execute, stopGroup } from './process.mjs';

const reserved = new Set(['PORT','HOST','AUTODEV_BASE_URL','AUTODEV_QA_ARTIFACT_DIR','NODE_ENV']);
export function validArtifactPath(p) {
  return typeof p === 'string' && p.length <= 240 && p.split('/').every(part=>/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(part) && part!=='.' && part!=='..');
}
export function validateQA(q, validArgv) {
  if (q === undefined) return;
  if (!q || typeof q !== 'object' || Array.isArray(q) || Object.keys(q).some(k=>!['start','readyPath','readyTimeoutSeconds','env','baseline'].includes(k)) ||
      !validArgv(q.start) || typeof q.readyPath !== 'string' || !/^\/[a-zA-Z0-9_./-]*$/.test(q.readyPath) || q.readyPath.startsWith('//') ||
      !Number.isSafeInteger(q.readyTimeoutSeconds) || q.readyTimeoutSeconds<1 || q.readyTimeoutSeconds>120 ||
      (q.baseline!==undefined && typeof q.baseline!=='boolean') ||
      (q.env!==undefined && (!q.env || typeof q.env!=='object' || Array.isArray(q.env) || Object.entries(q.env).some(([k,v])=>!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) || reserved.has(k) || typeof v!=='string' || v.includes('\0'))))) throw new Error('Invalid qa configuration');
}
async function availablePort() {
  const socket=createServer();
  await new Promise((resolve,reject)=>{
    socket.once('error',reject); socket.listen(0,'127.0.0.1',resolve);
  });
  const port=socket.address().port;
  await new Promise((resolve,reject)=>socket.close(e=>e?reject(e):resolve()));
  return port;
}
function runtimeEnv(config, port, artifacts) {
  const env = {};
  // Do not automatically forward provider tokens, database URLs or deployment credentials.
  for (const k of ['PATH','HOME','USER','LOGNAME','LANG','LC_ALL','TMPDIR','TMP','TEMP','SystemRoot']) if (process.env[k]!==undefined) env[k]=process.env[k];
  return {...env,...config.env,NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(port),AUTODEV_BASE_URL:'http://127.0.0.1:'+port,AUTODEV_QA_ARTIFACT_DIR:artifacts};
}
async function collectArtifacts(root, names, expectedBase) {
  const result=[];
  const base=await realpath(root);
  if ((expectedBase && base!==expectedBase) || !(await lstat(root)).isDirectory()) throw new Error('Artifact root changed');
  for (const name of names || []) {
    const file=join(root,name);
    const resolved=await realpath(file);
    const rel=relative(base,resolved);
    if (!rel || rel.startsWith('..') || isAbsolute(rel) || resolved!==join(base,name)) throw new Error('Artifact escapes directory or uses symlink: '+name);
    const stat=await lstat(file);
    if (!stat.isFile() || stat.nlink!==1 || stat.size<1 || stat.size>20*1024*1024) throw new Error('Invalid artifact size/type: '+name);
    const data=await readFile(file);
    if (data.length!==stat.size) throw new Error('Artifact changed during collection: '+name);
    result.push({name,path:resolved,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});
  }
  return result;
}
const failed = message => ({stdout:'',stderr:message,code:1,timedOut:false,overflow:false,interrupted:false});

// Commands and environment come only from the committed owner configuration.
// The worktree and process group isolate lifecycle, not network/OS privileges.
export async function runRuntimeGate({gate,config,cwd,directory,timeoutMs}) {
  if (process.platform==='win32') throw new Error('Local QA process-group cleanup requires a POSIX host');
  const deadline=Date.now()+timeoutMs;
  const artifacts=join(directory,'artifacts');
  await mkdir(artifacts,{recursive:true,mode:0o700});
  const artifactRoot=await realpath(artifacts);
  const port=await availablePort(), env=runtimeEnv(config,port,artifacts);
  const runtime={url:env.AUTODEV_BASE_URL,ready:false,readyMs:null,serverLog:join(directory,'server.json'),artifacts:[]};
  const started=Date.now();
  const substitutions={'{port}':String(port),'{host}':'127.0.0.1','{baseUrl}':runtime.url};
  const child=spawn(config.start[0],config.start.slice(1).map(a=>Object.hasOwn(substitutions,a)?substitutions[a]:a),{cwd,env,detached:true,shell:false,stdio:['ignore','pipe','pipe']});
  let closed=false, serverError='', overflow=false, interrupted=false, output='', bytes=0;
  let result=failed('QA server did not become ready');
  const terminate=signal=>{if(child.pid) {try {process.kill(-child.pid,signal);} catch(e){if(e.code!=='ESRCH') throw e;}}};
  const onSignal=()=>{interrupted=true;terminate('SIGTERM');};
  const done=new Promise(resolve=>{
    child.once('error',e=>{serverError=e.message;});
    child.once('close',code=>{closed=true;runtime.serverExitCode=code;resolve();});
  });
  for (const stream of [child.stdout,child.stderr]) stream.on('data',chunk=>{
    bytes+=chunk.length;
    if(bytes>256*1024){overflow=true;terminate('SIGTERM');return;}
    output+=chunk.toString('utf8');
  });
  process.on('SIGINT',onSignal);process.on('SIGTERM',onSignal);
  try {
    const readyBy=Math.min(deadline,started+config.readyTimeoutSeconds*1000);
    while (!closed && !overflow && !interrupted && !serverError && Date.now()<readyBy) {
      try {
        const response=await fetch(runtime.url+config.readyPath,{redirect:'manual',signal:AbortSignal.timeout(Math.max(1,Math.min(500,readyBy-Date.now())))});
        const ok=response.ok;
        await response.body?.cancel();
        if(ok && !closed && !serverError) {runtime.ready=true;runtime.readyMs=Date.now()-started;break;}
      } catch {}
      await sleep(50);
    }
    if (runtime.ready && !closed && !overflow && !interrupted && Date.now()<deadline) {
      result=await execute(gate.argv,{cwd,env,timeoutMs:Math.max(1,deadline-Date.now()),log:join(directory,'scenario.json'),ensureGroupExit:true});
      if (closed || overflow || interrupted) result={...result,code:1,stderr:result.stderr+'\nQA server exited, overflowed or was interrupted during scenario.'};
    } else result=failed('QA readiness failed: '+(serverError || (closed?'server exited':overflow?'server output limit':interrupted?'interrupted':'deadline exceeded')));
  } finally {
    try {
      await stopGroup(child.pid,child);
      await Promise.race([done,sleep(1000)]);
      if(!closed) throw new Error('QA runtime cleanup uncertain; inspect process group before resuming.');
    } finally {
      process.off('SIGINT',onSignal);process.off('SIGTERM',onSignal);
      await writeFile(runtime.serverLog,JSON.stringify({output,overflow,interrupted,serverError,ready:runtime.ready,exitCode:runtime.serverExitCode},null,2),{mode:0o600});
    }
  }
  if (interrupted) result={...result,interrupted:true};
  try {runtime.artifacts=await collectArtifacts(artifacts,gate.artifacts,artifactRoot);}
  catch(e) {result={...result,code:1,stderr:result.stderr+'\nRequired QA artifact unavailable: '+e.message};}
  if (!result.code && !runtime.ready) result.code=1;
  if (result.code!==0 && output) result.stderr+='\nQA server log tail: '+output.slice(-3000);
  runtime.durationMs=Date.now()-started;
  return {...result,runtime};
}

export async function assertRuntimeArtifacts(checks) {
  for (const c of checks.filter(r=>r.passed && r.runtime)) {
    for (const a of c.runtime.artifacts) {
      const resolved=await realpath(a.path);
      const stat=await lstat(a.path);
      if (resolved!==a.path || !stat.isFile() || stat.nlink!==1 || stat.size!==a.bytes || stat.size>20*1024*1024 ||
          createHash('sha256').update(await readFile(a.path)).digest('hex')!==a.sha256) throw new Error('QA artifact changed after gate: '+a.name);
    }
  }
}
