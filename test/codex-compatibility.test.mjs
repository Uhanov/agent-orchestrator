import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { inspectCodexCLI, codexArgumentPrefix } from '../src/providers.mjs';

const mock=[process.execPath,fileURLToPath(new URL('./fixtures/fake-codex.mjs',import.meta.url))];

test('Codex fixture help determines safe global approval and exec workspace arguments',async()=>{
  const command=[...mock,'--model','gpt-6-luna','--effort','low'];
  const capabilities=await inspectCodexCLI(command,process.cwd());
  assert.equal(capabilities.version,'fake-codex');
  assert.equal(capabilities.flags.model,'exec');
  assert.equal(capabilities.flags.approval,'global');
  assert.equal(capabilities.flags.sandbox,'exec');
  assert.equal(capabilities.flags.cwd,'exec');
  const prefix=codexArgumentPrefix(command,capabilities,{sandbox:'read-only',cwd:'/tmp/candidate',model:'gpt-6-luna'});
  assert.deepEqual(prefix,[...mock,'--model','gpt-6-luna','--effort','low','--ask-for-approval','never','exec']);
  assert.ok(prefix.indexOf('--ask-for-approval')<prefix.indexOf('exec'));
});

test('argument placement adapts when approval or sandbox flags are global',async()=>{
  const flags={approval:'global',sandbox:'global',cwd:'global',model:'global'};
  const capabilities=await inspectCodexCLI([...mock,'global-options'],process.cwd());
  assert.deepEqual(capabilities.flags,flags);
  assert.deepEqual(codexArgumentPrefix(['codex'],capabilities,{sandbox:'read-only',cwd:'/tmp/candidate',model:'gpt-6-luna'}),
    ['codex','--ask-for-approval','never','--sandbox','read-only','--cd','/tmp/candidate','--model','gpt-6-luna','exec']);
});

test('missing Codex executable fails preflight before dispatch',async()=>{
  const missing=fileURLToPath(new URL('./fixtures/missing-'+randomUUID(),import.meta.url));
  await assert.rejects(inspectCodexCLI([missing],process.cwd()),{code:'ENOENT',path:missing});
});
