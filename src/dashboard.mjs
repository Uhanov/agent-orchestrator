import {readFile} from 'node:fs/promises';

// Only the explicitly listed derived fields leave the analytics process.
const scalar=['project','session','task','start','status','reason','provider','model','mode','strategy','input','cached','output','total','durationMs','verificationMs','calls','retries','followups','blocks','passed','failed','reused','accepted','partial','attempts'];
const number=x=>typeof x==='number'&&Number.isFinite(x)?x:null;
const safe=x=>typeof x==='string'&&/^[\w. :/+\-]{1,160}$/.test(x)?x:null;
export function dashboardData(result,benchmark=null,rates=null) {
  const tasks=result.tasks.map(t=>({...Object.fromEntries(scalar.map(k=>[k,typeof t[k]==='string'?safe(t[k]):typeof t[k]==='boolean'?t[k]:number(t[k])])),
    roles:Array.isArray(t.roles)?t.roles.map(safe).filter(Boolean):null,used:Array.isArray(t.used)?t.used.map(safe).filter(Boolean):null,
    receipts:(t.receipts||[]).map(r=>({role:safe(r.role),total:number(r.total),durationMs:number(r.durationMs)}))}));
  for(const t of tasks) {
    const measured=result.savings?.tasks?.find(x=>x.session===t.session);
    if(measured) t.savings={source:safe(measured.source),confidence:safe(measured.confidence),sample:number(measured.sample),baselineTokens:number(measured.baselineTokens),tokensSaved:number(measured.tokensSaved),tokensSavedPercent:number(measured.tokensSavedPercent),baselineMs:number(measured.baselineMs),timeSavedMs:number(measured.timeSavedMs),actualCost:number(measured.actualCost),baselineCost:number(measured.baselineCost),costSaved:number(measured.costSaved),overhead:{cpuMs:number(measured.overhead?.cpuMs),promptBytes:number(measured.overhead?.promptBytes),stateWrites:number(measured.overhead?.stateWrites),stateBytesWritten:number(measured.overhead?.stateBytesWritten)}};
    const r=rates?.models?.[t.model];
    const validRates=r&&['input','cached','output'].every(k=>Number.isFinite(r[k])&&r[k]>=0);
    t.cost=validRates&&[t.input,t.cached,t.output].every(Number.isFinite)&&t.cached<=t.input
      ?((t.input-t.cached)*r.input+t.cached*r.cached+t.output*r.output)/1e6:null;
  }
  const rows=Array.isArray(benchmark?.rows)?benchmark.rows.slice(0,10000).map(r=>({mode:safe(r.mode),id:safe(r.id),success:typeof r.success==='boolean'?r.success:null,total:number(r.total),ms:number(r.ms),cost:number(r.cost)})):[];
  const savings=result.savings?{summary:result.savings.summary,benchmarkPairs:result.savings.benchmarkPairs.map(({id,mode,tokensSaved,tokensSavedPercent,confidence})=>({id:safe(id),mode:safe(mode),tokensSaved:number(tokensSaved),tokensSavedPercent:number(tokensSavedPercent),confidence:safe(confidence)}))}:null;
  return {version:1,period:result.period,tasks,savings,benchmark:rows,currency:rates?.currency==='USD'?'USD':null};
}
export async function renderDashboard(result,benchmark=null,{demo=false,rates=null}={}) {
  const template=await readFile(new URL('./dashboard/index.html',import.meta.url),'utf8');
  const data=dashboardData(result,benchmark,rates);
  return template.replace('__DATA__',()=>JSON.stringify({...data,demo}).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026'));
}
