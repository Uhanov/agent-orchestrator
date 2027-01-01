import {readFile} from 'node:fs/promises';
import {join,basename} from 'node:path';
import {collect,analyze,runMetrics} from './analytics.mjs';
import {savingsAnalytics} from './savings.mjs';

// A label file is the only supported source of owner acceptance for native history.
// Avoid scanning history when no acceptance evidence exists.
export async function completionSavings(project,state,{labelsPath,ratesPath,collectHistory=collect}={}) {
  const unavailable={source:'Not measured',confidence:'No comparable accepted baseline available',sample:0};
  if(state.status!=='ready') return unavailable;
  try {
    const labels=JSON.parse(await readFile(labelsPath||join(project.dir,'analytics-labels.json'),'utf8'));
    if(!labels||typeof labels!=='object'||Array.isArray(labels)) return unavailable;
    let rates=null;
    if(ratesPath) try {rates=JSON.parse(await readFile(ratesPath,'utf8'));} catch { /* Missing rates affect price only. */ }
    const {records}=await collectHistory(project.root);
    const current=runMetrics(state,records[0]?.project||basename(project.root));
    const combined=records.filter(r=>!(r.source==='orchestrator'&&r.session===current.session));
    combined.push(current);
    const tasks=analyze(combined,{labels}).tasks;
    return savingsAnalytics(tasks,{rates,provisional:true}).tasks.find(r=>r.session===state.id)||unavailable;
  } catch {return unavailable;}
}
