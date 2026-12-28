import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir, readdir, chmod } from 'node:fs/promises';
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
test('browser runtime failure removes temporary Playwright config and stops its app process',{skip:process.platform==='win32'},async()=>{
  const project=join(root,'browser-fixture');
  await mkdir(project,{recursive:true});
  await writeFile(join(project,'playwright.config.mjs'),`export default { projects: [] };\n`);
  const browserGate={id:'browser-fixture',scope:'browser',stage:'both',runtime:true,argv:['node_modules/.bin/playwright','test','tests/missing.spec.ts'],
    artifacts:['desktop-1-1.png','mobile-2-1.png'],browserQa:{tool:'playwright',configPath:'playwright.config.mjs',testFile:'tests/missing.spec.ts',routes:['/'],projects:[
      {name:'desktop',type:'desktop',browserName:'chromium',viewport:{width:1440,height:900}},
      {name:'mobile',type:'mobile',browserName:'webkit',viewport:{width:390,height:844}}
    ]}};
  const server={...qa,start:[process.execPath,'-e',"console.log('QA_PORT='+process.env.PORT);require('http').createServer((req,res)=>res.end('healthy')).listen(Number(process.env.PORT),process.env.HOST)"]};
  const directory=join(root,'browser-runtime-cleanup');
  await assert.rejects(runRuntimeGate({gate:browserGate,config:server,cwd:project,directory,timeoutMs:5000}),{code:'ENOENT'});
  const names=await readdir(project);
  assert.equal(names.some(name=>/^\.autodev-[a-f0-9-]+\.config\.mjs$/.test(name)),false);
  const serverLog=JSON.parse(await readFile(join(directory,'server.json'),'utf8'));
  const port=/QA_PORT=(\d+)/.exec(serverLog.output)?.[1];
  assert.ok(port,'server log retains the dynamically allocated port for the cleanup assertion');
  await assert.rejects(fetch(`http://127.0.0.1:${port}`,{signal:AbortSignal.timeout(1000)}));
});
test('browser runtime runs desktop/mobile projects and records screenshot receipts with a mock Playwright installation',{skip:process.platform==='win32'},async()=>{
  const project=join(root,'browser-success');
  const binary=join(project,'node_modules','.bin','playwright');
  const moduleDirectory=join(project,'node_modules','playwright');
  await mkdir(join(project,'node_modules','.bin'),{recursive:true});
  await mkdir(moduleDirectory,{recursive:true});
  await writeFile(join(project,'package.json'),'{}');
  await writeFile(join(project,'playwright.config.mjs'),`export default { projects: [] };\n`);
  await writeFile(binary,`#!/usr/bin/env node\nconst fs=require('node:fs');const a=process.argv.slice(2);const i=a.indexOf('--config');if(!a.includes('test')||i<0||!fs.existsSync(a[i+1])||!a.includes('desktop')||!a.includes('mobile'))process.exit(4);console.log('mock targeted e2e passed');\n`);
  await chmod(binary,0o755);
  await writeFile(join(moduleDirectory,'package.json'),JSON.stringify({name:'playwright',main:'index.cjs'}));
  await writeFile(join(moduleDirectory,'index.cjs'),`const fs=require('node:fs/promises');const engine={launch:async()=>({newContext:async()=>({newPage:async()=>({on(){},goto:async()=>({status:()=>200}),evaluate:async()=>({viewport:1440,document:1440,body:1440,horizontal:false}),screenshot:async({path})=>fs.writeFile(path,Buffer.from('mock screenshot'))}),close:async()=>{}}),close:async()=>{}})};module.exports={chromium:engine,webkit:engine,devices:{}};\n`);
  const browserGate={id:'browser-success',scope:'browser',stage:'both',runtime:true,argv:['node_modules/.bin/playwright','test','tests/settings.spec.ts'],
    artifacts:['desktop-1-1.png','mobile-2-1.png'],browserQa:{tool:'playwright',configPath:'playwright.config.mjs',testFile:'tests/settings.spec.ts',routes:['/settings'],projects:[
      {name:'desktop',type:'desktop',browserName:'chromium',viewport:{width:1440,height:900}},
      {name:'mobile',type:'mobile',browserName:'webkit',viewport:{width:390,height:844}}
    ]}};
  const directory=join(root,'browser-runtime-success');
  const result=await runRuntimeGate({gate:browserGate,config:qa,cwd:project,directory,timeoutMs:5000});
  assert.equal(passed(result),true,result.stderr);
  assert.deepEqual(result.runtime.browser.projects,['desktop','mobile']);
  assert.deepEqual(result.runtime.browser.viewports.map(item=>[item.width,item.height]),[[1440,900],[390,844]]);
  assert.equal(result.runtime.browser.screenshots.length,2);
  assert.equal(result.runtime.browser.visualReview,'not-performed');
  assert.deepEqual(result.runtime.artifacts.map(item=>item.name),['desktop-1-1.png','mobile-2-1.png']);
  assert.equal((await readdir(project)).some(name=>name.startsWith('.autodev-')),false);
});

test('browser runtime fails closed when the declared Playwright browser binary is unavailable',{skip:process.platform==='win32'},async()=>{
  const project=join(root,'browser-no-binary');
  const binary=join(project,'node_modules','.bin','playwright');
  const moduleDirectory=join(project,'node_modules','playwright');
  await mkdir(join(project,'node_modules','.bin'),{recursive:true});
  await mkdir(moduleDirectory,{recursive:true});
  await writeFile(join(project,'package.json'),'{}');
  await writeFile(join(project,'playwright.config.mjs'),`export default { projects: [] };\n`);
  await writeFile(binary,`#!/usr/bin/env node\nconsole.log('mock targeted e2e passed');\n`);
  await chmod(binary,0o755);
  await writeFile(join(moduleDirectory,'package.json'),JSON.stringify({name:'playwright',main:'index.cjs'}));
  await writeFile(join(moduleDirectory,'index.cjs'),`module.exports={chromium:{launch:async()=>{throw new Error('browser executable missing')}}};\n`);
  const browserGate={id:'browser-no-binary',scope:'browser',stage:'both',runtime:true,argv:['node_modules/.bin/playwright','test','tests/settings.spec.ts'],
    artifacts:['desktop-1-1.png','mobile-2-1.png'],browserQa:{tool:'playwright',configPath:'playwright.config.mjs',testFile:'tests/settings.spec.ts',routes:['/settings'],projects:[
      {name:'desktop',type:'desktop',browserName:'chromium',viewport:{width:1440,height:900}},
      {name:'mobile',type:'mobile',browserName:'webkit',viewport:{width:390,height:844}}
    ]}};
  const result=await runRuntimeGate({gate:browserGate,config:qa,cwd:project,directory:join(root,'browser-no-binary-run'),timeoutMs:5000});
  assert.equal(passed(result),false);
  assert.match(result.runtime.browser.errors[0],/browser executable missing/);
  assert.deepEqual(result.runtime.browser.screenshots,[]);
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
