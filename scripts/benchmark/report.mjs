import {writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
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
    const total=k=>arm.length&&arm.every(r=>Number.isFinite(r[k]))?arm.reduce((n,r)=>n+r[k],0):null;
    return {mode,n:arm.length,success,totalCost:total('cost'),human:total('interventions'),regressions:total('regressions'),tokensPerSuccess:per('total'),costPerSuccess:per('cost'),
      ...Object.fromEntries(['total','ms','cost','calls','retries','interventions'].map(k=>[k,distribution(arm.map(r=>r[k]))]))};
  });
}
const fmt=x=>x==null?'unknown':Number(x.toFixed(7));
export function comparisons(rows) {
  const groups=Object.groupBy(rows,r=>JSON.stringify([r.id,r.round,r.tree,r.taskHash]));
  const pairs=[];
  for(const list of Object.values(groups)) for(let i=0;i<modes.length;i++) for(let j=i+1;j<modes.length;j++) {
    const a=list.find(r=>r.mode===modes[i]),b=list.find(r=>r.mode===modes[j]);
    if(!a||!b) continue;
    const comparable=a.success&&b.success;
    const delta=k=>Number.isFinite(a[k])&&Number.isFinite(b[k])?b[k]-a[k]:null;
    pairs.push({id:a.id,round:a.round,from:a.mode,to:b.mode,success:[a.success,b.success],
      tokens:delta('total'),ms:delta('ms'),cost:delta('cost'),
      savingsPercent:comparable&&a.total>0&&Number.isFinite(b.total)?100*(1-b.total/a.total):null});
  }
  return pairs;
}
export function eligible({plan:p,rows,stop,environment:e}) {
  if(stop||!(e?.agentVersion||e?.codex)||!e.startedAt||!p.image||!p.commit||p.custom||p.arms.length<2||rows.length!==p.count||!rows.length) return false;
  return rows.every((r,i)=>{
    const step=p.schedule[i];
    return step&&['mode','id','round'].every(k=>step[k]===r[k])&&r.tree&&r.taskHash&&
      rows.filter(x=>x.id===r.id).every(x=>x.tree===r.tree&&x.taskHash===r.taskHash)&&
      r.calls>0&&r.calls<=p.calls&&Number.isFinite(r.ms)&&r.ms>=0&&r.total>0&&r.total<=p.tokens&&
      Number.isSafeInteger(r.input)&&Number.isSafeInteger(r.output)&&r.input+r.output===r.total&&
      [r.check,r.acceptance,r.regression,r.scope,r.success].every(v=>typeof v==='boolean')&&
      r.success===(r.status==='ready'&&r.check&&r.acceptance&&r.regression&&r.scope&&r.ms<=p.minutes*60000);
  });
}
export function markdown(report) {
  const {plan:p,rows,stop,environment:e}=report;
  const lines=['## Orchestrator Benchmark Suite','',
    [e?.startedAt?.slice(0,10),p.suite,p.provider,p.model,p.effort,rows.length+'/'+p.count+' attempts',stop||'complete'].filter(Boolean).join(' · '),'',
    '| Mode | Success | Median tokens | Median ms | API estimate | Cost/success | Interventions |',
    '|---|---:|---:|---:|---:|---:|---:|'];
  const arms=summarize(rows).filter(x=>x.n);
  for(const a of arms) lines.push('| '+[a.mode,a.success+'/'+a.n,fmt(a.total.median),fmt(a.ms.median),fmt(a.totalCost),fmt(a.costPerSuccess),fmt(a.human)].join(' | ')+' |');
  const pairs=comparisons(rows);
  lines.push('','**Token savings** · median across successful pairs. Negative values mean higher use.','');
  for(const list of Object.values(Object.groupBy(pairs,r=>r.from+' / '+r.to))) {
    const d=distribution(list.map(r=>r.savingsPercent));
    lines.push('- '+list[0].from+' → '+list[0].to+' · '+(d.n?fmt(d.median)+'%':'unknown')+' · '+d.n+'/'+list.length+' pairs');
  }
  lines.push('','**Success by scenario** · each bar spans 10 units','');
  for(const [id,list] of Object.entries(Object.groupBy(rows,r=>r.id))) {
    lines.push('- '+id+' · '+summarize(list).filter(a=>a.n).map(a=>{
      const n=Math.round(10*a.success/a.n);
      return a.mode+' '+ '█'.repeat(n)+'░'.repeat(10-n)+' '+a.success+'/'+a.n;
    }).join(' · '));
  }
  lines.push('','Descriptive sample. Small or incomplete pairs limit conclusions. Lower usage with worse quality does not demonstrate a benefit. API estimates exclude subscription charges.','');
  return lines.join('\n');
}
export async function publish(dir,report,update=false) {
  const groups=Object.groupBy(report.rows,r=>r.id);
  const matched=comparisons(report.rows);
  const md=markdown(report);
  const metadata=JSON.stringify({environment:report.environment,plan:{...report.plan,schedule:undefined}},null,2);
  const evidence={...report,matched,summary:summarize(report.rows),
    byScenario:Object.fromEntries(Object.entries(groups).map(([id,rows])=>[id,summarize(rows)]))};
  await atomicJson(join(dir,'report.json'),evidence);
  const detail=md+'\n<details><summary>Reproduction</summary>\n\n```json\n'+metadata+'\n```\n</details>\n'+'\n| Case | Round | Mode | Result | Public | Acceptance | Tokens | ms |\n|---|---|---|---|---|---|---|---|\n'+
    report.rows.map(r=>'| '+[r.id,r.round,r.mode,r.status,r.check??'unknown',r.acceptance??'unknown',fmt(r.total),r.ms].join(' | ')+' |').join('\n')+'\n';
  await writeFile(join(dir,'report.md'),detail);
  const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  await writeFile(join(dir,'report.html'),'<!doctype html><meta charset="utf-8"><title>Benchmark</title><style>body{margin:3em;font:16px system-ui}td{padding:.5em;border-bottom:1px solid #ccc}</style>'+
    escape(detail).split('\n\n').map(s=>s.startsWith('|')?'<table>'+s.trim().split('\n').filter(l=>!l.startsWith('|---')).map(l=>'<tr><td>'+l.slice(1,-1).split('|').join('</td><td>')+'</td></tr>').join('')+'</table>':'<p>'+s+'</p>').join(''));
  if(update && eligible(report)) {
    const file=new URL('../../README.md',import.meta.url),source=await readFile(file,'utf8');
    const region=/<!-- benchmark:start -->[\s\S]*?<!-- benchmark:end -->/;
    if(!region.test(source)) throw Error('Missing benchmark markers');
    const raw='docs/benchmark-results.json';
    await atomicJson(fileURLToPath(new URL('../../'+raw,import.meta.url)),evidence);
    const links='[Methodology](docs/benchmark.md) · [Raw receipts]('+raw+')';
    await writeFile(file,source.replace(region,()=>'<!-- benchmark:start -->\n'+md+links+'\n\n```sh\n'+report.environment.reproduce+'\n```\n<!-- benchmark:end -->'));
  }
}
