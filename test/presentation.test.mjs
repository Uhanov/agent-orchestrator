import test from 'node:test';
import assert from 'node:assert/strict';
import { event, presenter, formats } from '../src/presentation.mjs';

const project={root:'/private/project'};
const state={id:'run-1',goal:{title:'Fix feature token=secret-value'},status:'running',phase:'planning',
  createdAt:'2026-01-01T00:00:00Z',completed:[],tasks:[],config:{limits:{maxReportedTokens:100},secret:'private-config'},
  agentCalls:0,reportedTokens:0,unknownUsageCalls:0,branch:'candidate',base:'abc',expectedHead:'abc',
  question:'private-error',context:'private-context',feedback:'private-owner-answer'};
test('all modes preserve real metrics, omit private fields and avoid ANSI off TTY',()=>{
  const e=event(project,state,'run.started',{},'2026-01-01T00:00:01Z');
  assert.equal(e.state.elapsedMs,1000);
  assert.equal(e.state.progress.total,null);
  assert.equal(e.state.retries,null);
  assert.equal(e.state.profile,null);
  for(const format of formats) {
    const lines=[];
    const p=presenter(format,v=>lines.push(v));
    p.emit(e);
    p.emit(event(project,{...state,status:'blocked',blockedAt:'2026-01-01T00:00:02Z'},'run.blocked'));
    p.finish();
    const text=lines.join('\n');
    assert.doesNotMatch(text,/\x1b|secret-value|private-config|private-error|private-context|private-owner-answer/);
    if(format==='json') assert.equal(JSON.parse(text).length,2);
    else if(format==='jsonl') assert.equal(lines.map(JSON.parse).length,2);
    else assert.match(text,/Agent Orchestrator/);
  }
});

test('ANSI color is restricted to terminal activity on TTY',()=>{
  const e=event(project,state,'phase.started',{phase:'planning'});
  for(const format of formats) {
    const lines=[];
    const p=presenter(format,v=>lines.push(v),{tty:true});
    p.emit(e);
    p.finish();
    if(format==='terminal'&&!process.env.NO_COLOR) assert.match(lines.join(''),/\x1b\[/);
    else assert.doesNotMatch(lines.join(''),/\x1b/);
  }
});

test('chat distinguishes routing and supplied guidance from confirmed skill use',()=>{
  const lines=[];
  const chat=presenter('chat',line=>lines.push(line));
  const run={...state,execution:{mode:'Direct',selectedSkills:['layout']},
    agentUsage:[{n:1,role:'developer',skillsSupplied:[{id:'layout',sha256:'private-hash'}]}]};
  chat.emit(event(project,run,'execution.selected',{mode:'Direct',reason:'Local edit',roles:'developer',model:'provider default',skills:'layout',policy:'adaptive',profile:'targeted'}));
  chat.emit(event(project,run,'run.snapshot'));
  assert.match(lines[0],/Direct.*Local edit.*developer.*provider default.*layout.*adaptive/);
  assert.match(lines.at(-1),/Supplied: layout.*use: unconfirmed/);
  assert.doesNotMatch(lines.join(' '),/private-hash/);
});

test('provider totals and weighted budget are independent in recovery reports',()=>{
  const snapshot=event(project,{...state,status:'blocked',question:'Agent process failed',partialTree:'abc',
    budgetTokens:7,reportedTokens:13,agentCalls:1,
    agentUsage:[{n:1,role:'developer',known:true,inputTokens:10,cachedInputTokens:8,outputTokens:3,reportedTokens:13}]},'run.blocked').state;
  assert.deepEqual(snapshot.usage,{input:10,cached:8,output:3});
  assert.equal(snapshot.remainingBudget,93);
  assert.equal(snapshot.reportedTokens,13);
  assert.equal(snapshot.recovery.saved,'Partial edits');
  assert.equal(snapshot.recovery.category,'provider');
});
