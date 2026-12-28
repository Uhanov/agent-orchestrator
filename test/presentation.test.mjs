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
