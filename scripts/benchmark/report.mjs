import {writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {atomicJson} from '../../src/project.mjs';

export const modes=['Baseline','Orchestrator','Orchestrator + Skills'];
export function distribution(values) {
  const x=values.filter(Number.isFinite).sort((a,b)=>a-b),n=x.length;
  return {n,min:x[0]??null,max:x.at(-1)??null,median:n?(x[(n-1)>>1]+x[n>>1])/2:null};
}
export function summarize(rows) {
  return modes.map(mode=>{
    const arm=rows.filter(r=>r.mode===mode),success=arm.filter(r=>r.success).length;
    const per=key=>success&&arm.every(r=>Number.isFinite(r[key]))?arm.reduce((n,r)=>n+r[key],0)/success:null;
    return {mode,n:arm.length,success,tokensPerSuccess:per('total'),costPerSuccess:per('cost'),
      ...Object.fromEntries(['total','ms','cost','calls','retries','interventions'].map(k=>[k,distribution(arm.map(r=>r[k]))]))};
  });
}
const fmt=x=>x==null?'unknown':Number(x.toFixed(7));
export function markdown(report) {
  const {plan,rows,stop}=report;
  const lines=['## Orchestrator Benchmark Suite','',
    [plan.suite,plan.id,plan.model,plan.effort,rows.length+'/'+plan.count+' attempts',stop||'complete'].join(' · '),'',
    'Median [min–max], known sample size in parentheses. Cost uses supplied rates per million tokens. Failures count toward cost per success.','',
    '| Mode | Passed | Tokens | Wall ms | Tokens/success | Estimated cost/success |',
    '|---|---:|---:|---:|---:|---:|'];
  const spread=d=>d.n?fmt(d.median)+' ['+d.min+'–'+d.max+'] ('+d.n+')':'unknown';
  for(const a of summarize(rows)) lines.push('| '+[a.mode,a.success+'/'+a.n,spread(a.total),spread(a.ms),fmt(a.tokensPerSuccess),fmt(a.costPerSuccess)].join(' | ')+' |');
  lines.push('','Observed sample only. See JSON for each attempt, missing data, matched groups and verification.','');
  return lines.join('\n');
}
export async function publish(dir,report,update=false) {
  const groups=Object.groupBy(report.rows,r=>r.id);
  const paired=Object.values(Object.groupBy(report.rows,r=>JSON.stringify([r.id,r.round,r.tree,r.taskHash]))).filter(rows=>rows.length===3);
  const matched=paired.map(rows=>{
    const base=rows.find(r=>r.mode==='Baseline');
    const comparable=rows.every(r=>r.success);
    return {id:base.id,round:base.round,allPassed:comparable,deltas:rows.filter(r=>r!==base).map(r=>({
      mode:r.mode,tokens:comparable?r.total-base.total:null,ms:comparable?r.ms-base.ms:null,
      cost:comparable&&r.cost!=null&&base.cost!=null?r.cost-base.cost:null}))};
  });
  const md=markdown(report);
  await atomicJson(join(dir,'report.json'),{...report,matched,summary:summarize(report.rows),
    byScenario:Object.fromEntries(Object.entries(groups).map(([id,rows])=>[id,summarize(rows)]))});
  const detail=md+'\n| Case | Round | Mode | Result | Public | Acceptance | Tokens | ms |\n|---|---|---|---|---|---|---|---|\n'+
    report.rows.map(r=>'| '+[r.id,r.round,r.mode,r.status,r.check??'unknown',r.acceptance??'unknown',fmt(r.total),r.ms].join(' | ')+' |').join('\n')+'\n';
  await writeFile(join(dir,'report.md'),detail);
  const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  await writeFile(join(dir,'report.html'),'<!doctype html><meta charset="utf-8"><title>Benchmark</title><style>body{margin:3em;font:16px system-ui}td{padding:.5em;border-bottom:1px solid #ccc}</style>'+
    escape(detail).split('\n\n').map(s=>s.startsWith('|')?'<table>'+s.trim().split('\n').filter(l=>!l.startsWith('|---')).map(l=>'<tr><td>'+l.slice(1,-1).split('|').join('</td><td>')+'</td></tr>').join('')+'</table>':'<p>'+s+'</p>').join(''));
  if(update && !report.stop && report.rows.length===report.plan.count && report.rows.every(r=>r.calls>0&&Number.isFinite(r.total)&&r.acceptance!=null)) {
    const file=new URL('../../README.md',import.meta.url),source=await readFile(file,'utf8');
    const region=/<!-- benchmark:start -->[\s\S]*?<!-- benchmark:end -->/;
    if(!region.test(source)) throw Error('Missing benchmark markers');
    await writeFile(file,source.replace(region,()=>'<!-- benchmark:start -->\n'+md+'<!-- benchmark:end -->'));
  }
}
