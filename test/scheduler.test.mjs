import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, basename, dirname } from 'node:path';
import { git } from '../src/process.mjs';
import { chooseWave, validateGraph, assertPathScope, makePatch, applyPatch } from '../src/scheduler.mjs';

test('wave admission respects prior dependencies, ancestor scopes, calls and token reservations',()=>{
  const t=(paths,dependsOn=[])=>({title:'task',paths,dependsOn});
  const state={taskIndex:0,attempt:0,feedback:'',agentCalls:1,reportedTokens:0,config:{parallel:{maxWorkers:3,tokenReservePerWorker:100},limits:{maxAgentCalls:10,maxReportedTokens:1000}},tasks:[t(['src/a']),t(['src/b']),t(['SRC/a/child'])]};
  assert.deepEqual(chooseWave(state),[0,1]);
  assert.deepEqual(chooseWave({...state,agentCalls:8}),[]);
  assert.deepEqual(chooseWave({...state,reportedTokens:900}),[]);
  assert.deepEqual(chooseWave({...state,tasks:[t(['src']),t(['src/b'])]}),[]);
  assert.deepEqual(chooseWave({...state,tasks:[t(['a']),t(['b'],[1])]}),[]);
  assert.throws(()=>validateGraph([t(['a'],[1])]),/Invalid task dependency/);
  assert.throws(()=>validateGraph([t(['../escape'])]),/Invalid task dependency/);
  assert.throws(()=>assertPathScope(t(['src/a']),['src/ab']),/outside/);
});
test('worker patch digest refuses modification and preserves exact binary paths',async()=>{
  const root=await mkdtemp(join(tmpdir(),'scheduler-test-'));
  try {
    await git(root,'init','-b','main');
    await git(root,'config','user.email','test@example.invalid');await git(root,'config','user.name','Test');
    await writeFile(join(root,'file.bin'),Buffer.from([0,255,1]));await git(root,'add','-A');await git(root,'commit','-m','base');
    const base=await git(root,'rev-parse','HEAD');
    const worker=join(dirname(root),basename(root)+'-worker');
    try {
      await git(root,'worktree','add','-b','worker',worker,base);
      await writeFile(join(worker,'file.bin'),Buffer.from([0,129,255,2]));await git(worker,'add','-A');
      const tree=await git(worker,'write-tree'), patchPath=join(dirname(root),basename(root)+'.patch');
      try {
        const patch={...await makePatch(worker,patchPath),tree,paths:['file.bin']};
        await applyPatch(root,patch);
        assert.equal(await git(root,'write-tree'),tree);
        // Reapplying against an already changed index must fail preflight and
        // leave the integration tree unchanged.
        await assert.rejects(applyPatch(root,patch),/git apply failed/);
        assert.equal(await git(root,'write-tree'),tree);
        await writeFile(patchPath,'tampered');
        await assert.rejects(applyPatch(root,patch),/integrity changed/);
      } finally {await rm(patchPath,{force:true});}
    } finally {await rm(worker,{recursive:true,force:true});}
  } finally {await rm(root,{recursive:true,force:true});}
});
