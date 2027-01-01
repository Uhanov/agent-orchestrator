// Comparisons consume sanitized analytics and benchmark receipts. They do not dispatch work.
const known=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
const median=values=>{const a=values.filter(known).sort((a,b)=>a-b);return a.length?(a[(a.length-1)>>1]+a[a.length>>1])/2:null;};
const difference=(baseline,actual)=>known(baseline)&&known(actual)?baseline-actual:null;
const percent=(baseline,actual)=>known(baseline)&&baseline>0&&known(actual)?100*(baseline-actual)/baseline:null;
const cost=(r,rates)=>{
  const p=rates?.currency==='USD'&&rates.models?.[r.model];
  if(!p||![p.input,p.cached,p.output,r.input,r.cached,r.output].every(known)||r.cached>r.input)return null;
  return ((r.input-r.cached)*p.input+r.cached*p.cached+r.output*p.output)/1e6;
};
const eligible=r=>r.task&&r.attribution==='linked'&&!r.partial&&r.accepted===true&&r.status==='ready'&&r.failed===0&&known(r.passed)&&r.passed>0&&known(r.total)&&r.project&&r.provider&&r.model&&r.model!=='mixed'&&r.effort&&r.effort!=='mixed'&&r.kind&&r.complexity&&Array.isArray(r.domains)&&r.domains.length;
const profile=r=>JSON.stringify([r.project,r.provider,r.model,r.effort,r.kind,r.complexity,[...r.domains].sort()]);
export function savingsAnalytics(tasks,{benchmark=null,rates=null,provisional=false}={}) {
  const groups=new Map();
  for(const t of tasks) if(t.strategy==='Native'&&eligible(t)&&t.start&&Number.isFinite(Date.parse(t.start))) {
    const key=profile(t),group=groups.get(key)||[];
    group.push({task:t,time:Date.parse(t.start)});groups.set(key,group);
  }
  const results=tasks.filter(t=>t.source==='orchestrator').map(t=>{
    const targetEligible=eligible(t)||(provisional&&t.accepted==null&&eligible({...t,accepted:true}));
    const at=Date.parse(t.start);
    const prior=targetEligible&&Number.isFinite(at)?(groups.get(profile(t))||[]).filter(b=>b.time<at&&b.task.task!==t.task).map(b=>b.task):[];
    const usable=prior.length>=5?prior:[];
    const base=usable.length?median(usable.map(b=>b.total)):null;
    const time=usable.length&&usable.every(b=>known(b.durationMs))?median(usable.map(b=>b.durationMs)):null;
    const money=usable.length&&usable.every(b=>cost(b,rates)!=null)?median(usable.map(b=>cost(b,rates))):null;
    const actualCost=cost(t,rates);
    return {session:t.session,task:t.task,actualTokens:t.total??null,baselineTokens:base,tokensSaved:difference(base,t.total),tokensSavedPercent:percent(base,t.total),
      actualMs:t.durationMs??null,baselineMs:time,timeSavedMs:difference(time,t.durationMs),actualCost,baselineCost:money,costSaved:difference(money,actualCost),
      currency:rates?.currency==='USD'?'USD':null,source:usable.length?'historical matched cohort':'Not measured',confidence:usable.length?(t.accepted==null?'provisional; acceptance unknown; descriptive, not causal':'estimated; descriptive, not causal'):'Not measured',sample:usable.length,
      overhead:{cpuMs:t.cpuMs??null,stateWrites:t.stateWrites??null,stateBytesWritten:t.stateBytesWritten??null,promptBytes:t.promptBytes??null},
      interventions:t.followups??null,quality:{status:t.status??null,accepted:t.accepted??null,passed:t.passed??null,failed:t.failed??null}};
  });
  const benchmarkPairs=[];
  const plan=benchmark?.plan,environment=benchmark?.environment;
  const validReport=Array.isArray(benchmark?.rows)&&!!plan?.image&&!!plan?.commit&&!!environment?.startedAt&&!!(environment?.agentVersion||environment?.codex)&&!benchmark?.stop&&Array.isArray(plan.schedule)&&plan.count===benchmark.rows.length&&plan.schedule.length===benchmark.rows.length&&benchmark.rows.every((r,i)=>['id','round','mode'].every(k=>r[k]===plan.schedule[i]?.[k])&&Number.isSafeInteger(r.calls)&&r.calls>0&&r.calls<=plan.calls&&known(r.ms)&&r.ms<=plan.minutes*60000&&known(r.total)&&r.total>0&&r.total<=plan.tokens);
  if(validReport) {
    const groups=Object.groupBy(benchmark.rows,r=>JSON.stringify([r.id,r.round,r.tree,r.taskHash]));
    for(const rows of Object.values(groups)) {
      const a=rows.filter(r=>r.mode==='Baseline'),bs=rows.filter(r=>['Orchestrator','Orchestrator + Skills'].includes(r.mode));
      if(a.length!==1||!a[0].tree||!a[0].taskHash) continue;
      for(const b of bs) {
        if(rows.filter(r=>r.mode===b.mode).length!==1||![a[0],b].every(r=>r.success===true&&r.check===true&&r.acceptance===true&&r.regression===true&&r.scope===true&&known(r.total))) continue;
        benchmarkPairs.push({id:b.id,round:b.round,mode:b.mode,source:'paired benchmark',confidence:'one measured pair; not a population estimate',baselineTokens:a[0].total,actualTokens:b.total,
          tokensSaved:difference(a[0].total,b.total),tokensSavedPercent:percent(a[0].total,b.total),baselineMs:a[0].ms??null,actualMs:b.ms??null,timeSavedMs:difference(a[0].ms,b.ms),
          baselineCost:a[0].cost??null,actualCost:b.cost??null,costSaved:difference(a[0].cost,b.cost)});
      }
    }
  }
  const measured=results.filter(r=>r.baselineTokens!=null);
  return {tasks:results,summary:{observations:results.length,measured:measured.length,baselineTokens:measured.length?measured.reduce((n,r)=>n+r.baselineTokens,0):null,
    actualTokens:measured.length?measured.reduce((n,r)=>n+r.actualTokens,0):null,tokensSaved:measured.length?measured.reduce((n,r)=>n+r.tokensSaved,0):null,
    tokensSavedPercent:measured.length?percent(measured.reduce((n,r)=>n+r.baselineTokens,0),measured.reduce((n,r)=>n+r.actualTokens,0)):null,
    baselineMs:measured.length&&measured.every(r=>known(r.baselineMs))?measured.reduce((n,r)=>n+r.baselineMs,0):null,actualMs:measured.length&&measured.every(r=>known(r.actualMs))?measured.reduce((n,r)=>n+r.actualMs,0):null,
    costSaved:measured.length&&measured.every(r=>r.costSaved!=null)?measured.reduce((n,r)=>n+r.costSaved,0):null,
    source:measured.length?'historical estimates for measured subset':'Not measured',confidence:measured.length?'estimated; descriptive, not causal':'Not measured'},benchmarkPairs};
}
