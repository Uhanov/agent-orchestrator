import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectCodexCLI, codexArgumentPrefix } from '../src/providers.mjs';

test('installed Codex help determines safe global approval and exec workspace arguments',async()=>{
  const command=['codex','--model','gpt-6-luna','--effort','low'];
  const capabilities=await inspectCodexCLI(['codex'],process.cwd());
  assert.match(capabilities.version,/codex-cli/);
  assert.equal(capabilities.flags.approval,'global');
  assert.equal(capabilities.flags.sandbox,'exec');
  assert.equal(capabilities.flags.cwd,'exec');
  const prefix=codexArgumentPrefix(command,capabilities,{sandbox:'read-only',cwd:'/tmp/candidate',model:'gpt-6-luna'});
  assert.deepEqual(prefix,['codex','--model','gpt-6-luna','--effort','low','--ask-for-approval','never','exec']);
  assert.ok(prefix.indexOf('--ask-for-approval')<prefix.indexOf('exec'));
});

test('argument placement adapts when approval or sandbox flags are global',()=>{
  const flags={approval:'global',sandbox:'global',cwd:'global',model:'global'};
  assert.deepEqual(codexArgumentPrefix(['codex'],{flags},{sandbox:'read-only',cwd:'/tmp/candidate',model:'gpt-6-luna'}),
    ['codex','--ask-for-approval','never','--sandbox','read-only','--cd','/tmp/candidate','--model','gpt-6-luna','exec']);
});
