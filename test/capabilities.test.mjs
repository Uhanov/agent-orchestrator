import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {registry,resolveCapability,codexRegistry,discoverCapabilities} from '../src/capabilities.mjs';
import {formatCapabilities} from '../src/presentation.mjs';

test('operation, authorization and session evidence remain independent',()=>{
  const report=codexRegistry('/project',{session:'one',scope:'directory',signals:['subagents'],sessionUsage:{total:42}},
    {status:'supported',commands:['resume'],model:true},true);
  assert.equal(report.cli.capabilities.resume.client,'supported');
  assert.equal(report.capabilities.resume.client,'unknown');
  assert.equal(report.capabilities.subagents.control,'unsupported');
  const resolve=(operation,required=true)=>resolveCapability(report,'roles',{required,operation,allowManaged:true});
  assert.equal(resolve('initiate',false),'Not Required');
  assert.equal(resolve('initiate'),'Managed');
  assert.equal(resolveCapability(report,'roles',{required:true}),'Unavailable');
  assert.equal(resolveCapability(report,'subagents',{required:true,operation:'observe'}),'Native');
  assert.equal(resolveCapability(report,'subagents',{required:true,operation:'control'}),'Unavailable');
  assert.equal(resolveCapability(registry({client:'unknown'}),'tests',{required:true}),'Unavailable');
  assert.equal(resolveCapability(registry({}, {tests:{initiate:'supported',managed:'supported'}}),'tests',
    {required:true,allowManaged:true}),'Native');
  assert.match(formatCapabilities(report).join(' '),/subagents.*chat control: none confirmed/);
});

test('missing CLI, changed binary and changed configuration invalidate discovery',async t=>{
  const dir=await realpath(await mkdtemp(join(tmpdir(),'discovery-')));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const root=join(dir,'root');
  await mkdir(root);
  const diagnosis={root,workspace:{status:'accessible'},validation:{passed:true},provider:{name:'Codex CLI',status:'available',path:join(dir,'codex')}};
  const discover=()=>discoverCapabilities(diagnosis,{PATH:dir,CODEX_HOME:dir});
  const absent=await discover();
  assert.equal(absent.cli.status,'unavailable');
  assert.equal(absent.capabilities.sessions.observe,'unavailable');
  const install=v=>writeFile(join(dir,'codex'),`#!${process.execPath}
const flag=process.argv.at(-1);
if(flag==='--help') console.log('  resume  session\\n--model ID\\n--sandbox MODE\\n--cd DIR\\n--ask-for-approval POLICY');
else if(flag==='--version') console.log('codex-cli ${v}');
else process.exit(1);`,{mode:0o700});
  await install('1');
  const found=await discover();
  assert.equal(found.cli.version,'codex-cli 1');
  assert.equal(found.capabilities.roles.managed,'supported');
  await install('2.1');
  assert.equal((await discover()).cli.version,'codex-cli 2.1');
  diagnosis.validation.passed=false;
  assert.equal((await discover()).capabilities.roles.managed,'unavailable');
});
