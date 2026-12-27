import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runRuntimeGate, assertRuntimeArtifacts } from '../src/qa.mjs';
import { validateConfig, DEFAULT_CONFIG } from '../src/project.mjs';
import { EventEmitter } from 'node:events';
import { passed, stopGroup } from '../src/process.mjs';

test('cleanup waits for fast leader exit before probing and still checks descendants', async t=>{
  const child=Object.assign(new EventEmitter(),{pid:12345,exitCode:null,signalCode:null});
  const signals=[];
  const denied=Object.assign(new Error('permission denied'),{code:'EPERM'});
  t.mock.method(process,'kill',(pid,signal)=>{
    assert.equal(pid,-child.pid);
    signals.push(signal);
    if(signal==='SIGTERM') {
      queueMicrotask(()=>{
        child.signalCode='SIGTERM';
        child.emit('exit',null,'SIGTERM');
      });
    } else if(signal===0) {
      assert.equal(child.signalCode,'SIGTERM','probed before reap');
      throw denied;
    }
    return true;
  });
  await assert.rejects(stopGroup(child.pid,child),error=>error===denied);
  assert.deepEqual(signals,['SIGTERM',0]);
});

test('cleanup escalates when a descendant survives the reaped leader', async t=>{
  const child={pid:12345,exitCode:0,signalCode:null};
  const signals=[];
  t.mock.method(process,'kill',(pid,signal)=>{
    assert.equal(pid,-child.pid);
    if(signal!==0) signals.push(signal);
    else if(signals.includes('SIGKILL')) throw Object.assign(new Error('gone'),{code:'ESRCH'});
    return true;
  });
  await stopGroup(child.pid,child);
  assert.deepEqual(signals,['SIGTERM','SIGKILL']);
});
const root=await mkdtemp(join(tmpdir(),'autodev-qa-'));
test.after(()=>rm(root,{recursive:true,force:true}));
const start=[process.execPath,'-e',"require('http').createServer((req,res)=>{res.end('healthy')}).listen(Number(process.env.PORT),process.env.HOST)"];
const qa={start,readyPath:'/health',readyTimeoutSeconds:3};
const gate={id:'runtime',scope:'integration',stage:'both',runtime:true,argv:[process.execPath,'-e',"(async()=>{if(process.env.QA_SECRET_TEST)process.exit(3);const r=await fetch(process.env.AUTODEV_BASE_URL);require('fs').writeFileSync(require('path').join(process.env.AUTODEV_QA_ARTIFACT_DIR,'result.json'),JSON.stringify({body:await r.text()}));})()"],artifacts:['result.json']};
let seq=0;
const run=(g=gate,c=qa,timeoutMs=5000)=>runRuntimeGate({gate:g,config:c,cwd:root,directory:join(root,String(++seq)),timeoutMs});
test('runtime starts local service, captures hashed evidence, filters inherited secret and shuts down', {skip:process.platform==='win32'},async()=>{
  process.env.QA_SECRET_TEST='never-forward';
  try {
    const r=await run();
    assert.equal(passed(r),true,r.stderr);
    assert.equal(r.runtime.ready,true);
    assert.match(r.runtime.artifacts[0].sha256,/^[a-f0-9]{64}$/);
    assert.equal(JSON.parse(await readFile(r.runtime.artifacts[0].path,'utf8')).body,'healthy');
    await assert.rejects(fetch(r.runtime.url,{signal:AbortSignal.timeout(1000)}));
  } finally {delete process.env.QA_SECRET_TEST;}
});
test('missing or symlinked artifacts reject otherwise successful scenario',{skip:process.platform==='win32'},async()=>{
  const missing=await run({...gate,argv:[process.execPath,'-e','']});
  assert.equal(passed(missing),false);assert.match(missing.stderr,/Required QA artifact/);
  const linked=await run({...gate,argv:[process.execPath,'-e',"require('fs').symlinkSync('/etc/passwd',require('path').join(process.env.AUTODEV_QA_ARTIFACT_DIR,'result.json'))"]});
  assert.equal(passed(linked),false);assert.match(linked.stderr,/escapes directory/);
});
test('readiness failure does not execute the scenario',{skip:process.platform==='win32'},async()=>{
  const r=await run({...gate,artifacts:[]},{...qa,start:[process.execPath,'-e','process.exit(4)']});
  assert.equal(passed(r),false);assert.equal(r.runtime.ready,false);
  assert.match(r.stderr,/readiness failed/);
});
test('scenario timeout is rejected and runtime is stopped',{skip:process.platform==='win32'},async()=>{
  const r=await run({...gate,argv:[process.execPath,'-e','setTimeout(()=>{},10000)'],artifacts:[]},qa,600);
  assert.equal(passed(r),false);
  await assert.rejects(fetch(r.runtime.url,{signal:AbortSignal.timeout(1000)}));
});
test('runtime configuration rejects cache, missing service, unsafe artifact and remote readiness',()=>{
  const c={...DEFAULT_CONFIG,checks:{task:[],final:[[process.execPath,'-e','0']]},qa,quality:{gates:[gate]}};
  assert.equal(validateConfig(c),c);
  for(const g of [{...gate,cache:true},{...gate,artifacts:['../escape']},{...gate,scope:'browser',artifacts:[]},{...gate,scope:'external'}]) assert.throws(()=>validateConfig({...c,quality:{gates:[g]}}));
  assert.throws(()=>validateConfig({...c,qa:undefined}),/require qa/);
  assert.throws(()=>validateConfig({...c,qa:{...qa,readyPath:'//remote'}}),/Invalid qa/);
  assert.throws(()=>validateConfig({...c,qa:{...qa,env:{PORT:'1234'}}}),/Invalid qa/);
});

test('artifact integrity cannot be substituted after successful runtime gate',{skip:process.platform==='win32'},async()=>{
  const r=await run();
  assert.equal(passed(r),true,r.stderr);
  const receipts=[{passed:true,runtime:r.runtime}];
  await assertRuntimeArtifacts(receipts);
  await writeFile(r.runtime.artifacts[0].path,'x'.repeat(r.runtime.artifacts[0].bytes));
  await assert.rejects(assertRuntimeArtifacts(receipts),/artifact changed/);
});
