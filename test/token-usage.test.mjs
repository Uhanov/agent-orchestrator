import test from 'node:test';
import assert from 'node:assert/strict';
import { codexUsage, budgetTokens, tokenBudgetConfig } from '../src/tokenUsage.mjs';
import { mkdtemp, writeFile, mkdir, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getContext } from '../src/project.mjs';

const jsonl = (...events) => events.map(event => JSON.stringify(event)).join('\n');
const terminal = {type:'turn.completed',turn_id:'t1',usage:{input_tokens:828601,cached_input_tokens:735873,output_tokens:4845,reasoning_output_tokens:1095}};

test('terminal Codex usage ignores cumulative intermediate snapshots and nested subsets', () => {
  const result = codexUsage(jsonl({type:'token_count',usage:{input_tokens:1000}}, {type:'item.started',item:{type:'tool_call',id:'a'}}, {type:'item.completed',item:{type:'tool_call',id:'a'}}, terminal, terminal));
  assert.deepEqual(result.usage,{known:true,tokens:833446});
  assert.deepEqual(result.details,{inputTokens:828601,cachedInputTokens:735873,outputTokens:4845,reasoningOutputTokens:1095});
  assert.equal(result.toolCalls,1);
  assert.equal(budgetTokens(result.usage,result.details),833446);
  assert.equal(budgetTokens(result.usage,result.details,{cachedInputWeight:0.25}),281542);
});

test('ambiguous terminal usage and invalid subsets fail closed', () => {
  assert.equal(codexUsage(jsonl(terminal,{...terminal,turn_id:'t2'})).usage.known,false);
  assert.equal(codexUsage(jsonl({...terminal,usage:{input_tokens:4,output_tokens:2,cached_input_tokens:5}})).usage.known,false);
  assert.equal(codexUsage(jsonl({...terminal,usage:{input_tokens:4,output_tokens:2,reasoning_output_tokens:3}})).usage.known,false);
  assert.equal(budgetTokens({known:true,tokens:15},{inputTokens:10},{cachedInputWeight:0.25}),15);
  assert.throws(()=>tokenBudgetConfig({cachedInputWeight:0}));
  assert.throws(()=>tokenBudgetConfig({cachedInputWeight:1.1}));
});

test('compact context preserves rules and regression constraints while omitting historical memory', async () => {
  const root=await realpath(await mkdtemp(join(tmpdir(),'autodev-compact-')));
  try {
    await mkdir(join(root,'.autodev'));
    await writeFile(join(root,'AGENTS.md'),'required rules');
    await writeFile(join(root,'.autodev/regressions.md'),'required regression');
    await writeFile(join(root,'.autodev/lessons.md'),'historical lesson');
    await writeFile(join(root,'.autodev/roadmap.md'),'historical roadmap');
    const context=await getContext(root,[],{compact:true});
    assert.match(context,/required rules/);
    assert.match(context,/required regression/);
    assert.doesNotMatch(context,/historical/);
    assert.match(await getContext(root,[]),/historical lesson/);
  } finally { await rm(root,{recursive:true,force:true}); }
});

test('duplicate anonymous terminal events charge once and conflicting totals remain unknown',()=>{
  const a={type:'turn.completed',usage:{input_tokens:10,cached_input_tokens:8,output_tokens:3}};
  const result=codexUsage(jsonl(a,a));
  assert.equal(result.usage.tokens,13);
  assert.equal(budgetTokens(result.usage,result.details,{cachedInputWeight:0.25}),7);
  assert.equal(codexUsage(jsonl(a,{...a,usage:{...a.usage,output_tokens:4}})).usage.known,false);
});
