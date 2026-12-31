import {createHash} from 'node:crypto';
import { normalizeRequirements } from './contracts.mjs';
import { classify } from './quality.mjs';

export const TIERS = ['economy','standard','advanced','premium'];
export const MODES = ['economy','balanced','quality-first','custom'];
const LEVELS = ['low','medium','high','critical'];
const defaults = {low:12000,medium:30000,high:60000,critical:100000};
export const ADAPTATION_MIN_SAMPLE=5;
const object = x => x && typeof x==='object' && !Array.isArray(x);
const valid = x => Number.isSafeInteger(x)&&x>=0;
const critical = /\b(auth(?:entication|orization)?|oauth|payments?|billing|security|secrets?|permissions?|migrations?|credentials?|encryption|production|release|deploy|data loss|access control)\b/i;
export const verificationDigest=(config={},rulesKey=null)=>createHash('sha256').update(JSON.stringify([
  config.verification??null,config.quality??null,config.checks??null,config.setup??null,config.limits??null,
  config.protectedPaths??null,config.codex??null,config.resources??null,config.parallel??null,
  config.supervision??null,config.skills??null,rulesKey??null
])).digest('hex');

export function resourceConfig(r) {
  if (r===undefined) return undefined;
  if (!object(r) || Object.keys(r).some(k=>!['mode','models','taskTokens','warningRatio','stopRatio','maxTokensPerSecond','visualTarget','outputChars'].includes(k))) throw new Error('Invalid resources config');
  const c={mode:'balanced',taskTokens:defaults,warningRatio:0.8,stopRatio:1.5,maxTokensPerSecond:2000,visualTarget:90,outputChars:1500,...r};
  if (!MODES.includes(c.mode) || !object(c.models) || Object.keys(c.models).some(k=>!TIERS.includes(k)) || !TIERS.every(t=>typeof c.models[t]==='string' && c.models[t].trim()===c.models[t] && c.models[t].length>0 && c.models[t].length<=160 && !/[\r\n\0]/.test(c.models[t]))) throw new Error('Resources require four explicit owner-approved model IDs and a valid mode');
  if (!object(c.taskTokens) || Object.keys(c.taskTokens).some(k=>!LEVELS.includes(k))) throw new Error('Invalid resources.taskTokens');
  c.taskTokens={...defaults,...c.taskTokens};
  if (!LEVELS.every((l,i)=>Number.isSafeInteger(c.taskTokens[l]) && c.taskTokens[l]>0 && (!i || c.taskTokens[l]>=c.taskTokens[LEVELS[i-1]]))) throw new Error('Task token estimates must be positive and nondecreasing');
  if (!(Number.isFinite(c.warningRatio) && c.warningRatio>0 && c.warningRatio<=1 && Number.isFinite(c.stopRatio) && c.stopRatio>=1 && c.stopRatio<=5 && c.stopRatio>c.warningRatio && Number.isFinite(c.maxTokensPerSecond) && c.maxTokensPerSecond>0 && Number.isInteger(c.visualTarget) && c.visualTarget>=90 && c.visualTarget<=100 && Number.isInteger(c.outputChars) && c.outputChars>=256 && c.outputChars<=6000)) throw new Error('Invalid resource thresholds');
  return c;
}

export function taskLevel(task, domains=[], paths=[]) {
  const d=classify([...domains,...(task?.domains||[])],[...(task?.paths||[]),...paths]);
  const scope=JSON.stringify([normalizeRequirements(task).riskText,normalizeRequirements({title:task?.description}).riskText,task?.paths,paths]);
  if (d.some(x=>['security','data','release'].includes(x)) || critical.test(scope)) return 'critical';
  if (d.includes('integration') || (task?.acceptance||[]).some(c=>['integration','production-like','external'].includes(c.scope))) return 'high';
  if (!task || !Array.isArray(task.acceptance) || !task.acceptance.length || task.acceptance.length>2 || (task.paths||[]).length>3 || paths.length>3) return 'medium';
  if (task.kind==='docs' && d.every(x=>['core','docs'].includes(x)) && task.acceptance.every(c=>c.scope==='inspection')) return 'low';
  // A vague or undeclared coding change is never presumed trivial.
  if (d.includes('ui') && ((task.paths?.length || 0) + paths.length > 0 || /\b(css|spacing|typography|color|colour|layout|alignment|padding|margin)\b/i.test(scope)) && task.acceptance.every(c=>['inspection','browser'].includes(c.scope))) return 'low';
  return 'medium';
}

export function route(c,{role,task,domains=[],paths=[],attempt=1,goal,minimumLevel,effort,verification}={}){
  const inferred=taskLevel(task,domains,paths);
  let level=minimumLevel && LEVELS.indexOf(minimumLevel)>LEVELS.indexOf(inferred)?minimumLevel:inferred;
  if (critical.test(JSON.stringify(goal||{}))) level='critical';
  let i=LEVELS.indexOf(level);
  if (!task || role==='reviewer') i=Math.max(i,1);
  if (role==='supervisor' || role==='discovery' || (!task && role==='reviewer')) i=Math.max(i,2);
  if (c.mode==='economy' && role==='developer' && level==='medium' && task?.kind==='test' && task.paths?.length && task.paths.length<=2 && task.acceptance.every(a=>a.scope==='unit')) i=0;
  if (c.mode==='quality-first') i=Math.min(3,i+1);
  if (attempt>1) i=Math.min(3,Math.max(i+1,2));
  if (level==='critical') i=3;
  let tier=TIERS[i],model=c.models[tier];
  const adaptation={applied:false,reason:'insufficient comparable technical outcomes',minimumSample:ADAPTATION_MIN_SAMPLE};
  const profile=JSON.stringify([role,task?.kind||'fix',level,[...new Set([...(domains||[]),...(task?.domains||[])])].sort(),effort||null,verification||null]);
  if(c.adaptationEnabled!==false&&role==='developer' && validModel(effort) && validModel(verification) && ['low','medium'].includes(level) && c.mode!=='quality-first' && attempt===1 && Array.isArray(c.modelEvidence)) {
    const base=c.modelEvidence.find(x=>x.profile===profile&&x.model===model);
    const eligible=c.modelEvidence.filter(x=>x.profile===profile&&x.n>=ADAPTATION_MIN_SAMPLE&&x.successes===x.n&&
      validModel(x.model)&&x.model!==model&&Object.entries(c.models).some(([candidateTier,candidate])=>candidate===x.model&&TIERS.indexOf(candidateTier)<i));
    if(base?.n>=ADAPTATION_MIN_SAMPLE&&base.successes===base.n&&eligible.length) {
      const baseMedian=base.medianTokens;
      eligible.sort((a,b)=>a.medianTokens-b.medianTokens);
      const candidate=eligible[0],candidateMedian=candidate.medianTokens;
      if(valid(baseMedian)&&valid(candidateMedian)&&candidateMedian<=baseMedian*0.9) {
        const selected=Object.entries(c.models).find(([candidateTier,value])=>value===candidate.model&&TIERS.indexOf(candidateTier)<i);
        if(selected) {
          tier=selected[0];model=candidate.model;
          adaptation.applied=true;adaptation.reason='same project and task profile, '+candidate.n+' of '+candidate.n+' technically successful runs; median reported tokens lower by at least 10%';
          adaptation.sample={candidate:candidate.n,baseline:base.n};adaptation.medianTokens={candidate:candidateMedian,baseline:baseMedian};
        }
      }
    }
  }
  return {level,tier,model,estimate:c.taskTokens[level],adaptation};
}
function validModel(value) {return typeof value==='string'&&value.length>0;}

export function executionHistory(runs=[]) {
  const grouped=new Map();
  for(const run of runs.slice(0,100)) {
    if(!['ready','failed','blocked'].includes(run.status)||run.unknownUsageCalls>0||!valid(run.reportedTokens)||!run.agentUsage?.length||
       run.agentUsage.some(c=>!c.known)||run.tasks?.length!==1||!['Direct','Standard','Full'].includes(run.execution?.mode)) continue;
    const task=run.tasks[0],developer=run.agentUsage.filter(c=>c.role==='developer');
    const models=[...new Set(developer.map(c=>c.model).filter(validModel))];
    const command=run.config?.codex?.command||[],at=command.indexOf('--effort');
    const effort=at>=0?command[at+1]:null;
    if(!developer.length||models.length!==1||!validModel(effort)) continue;
    const profile=JSON.stringify([task.kind||'fix',taskLevel(task),[...new Set(task.domains||[])].sort(),verificationDigest(run.config,run.rulesKey)]);
    const key=JSON.stringify([profile,models[0],effort,run.execution.mode]);
    const row=grouped.get(key)||{profile,model:models[0],effort,mode:run.execution.mode,n:0,successes:0,totalTokens:0,tokenSamples:[]};
    const complete=run.status==='ready'&&!!run.finalEvidence?.length&&run.gateHistory?.at(-1)?.stage==='final'&&run.gateHistory.at(-1).checks?.every(c=>c.passed)&&!run.incidents?.some(i=>!i.resolvedBy);
    row.n++;if(complete) row.successes++;row.totalTokens+=run.reportedTokens;row.tokenSamples.push(run.reportedTokens);
    grouped.set(key,row);
  }
  return [...grouped.values()];
}

function adaptExecution(route,state,history) {
  if(state.config.adaptation?.enabled===false||route.mode!=='Direct'||!history?.length) return route;
  const task=route.task,level=taskLevel(task),domains=[...new Set(task.domains||[])].sort();
  const profile=JSON.stringify([task.kind||'fix',level,domains,verificationDigest(state.config,state.rulesKey)]);
  let developerModel;
  if(state.config.resources) developerModel=routeForModel(state.config.resources,task,state.goal);
  else developerModel=state.config.codex?.models?.developer;
  const command=state.config.codex?.command||[],at=command.indexOf('--effort'),effort=at>=0?command[at+1]:null;
  if(!validModel(developerModel)||!validModel(effort)) return route;
  const rows=history.filter(x=>x.profile===profile&&x.model===developerModel&&x.effort===effort);
  const direct=rows.find(x=>x.mode==='Direct'),standard=rows.find(x=>x.mode==='Standard');
  if(!direct||!standard||direct.n<ADAPTATION_MIN_SAMPLE||standard.n<ADAPTATION_MIN_SAMPLE||
      direct.successes/direct.n>0.6||standard.successes!==standard.n) return route;
  const directCost=direct.successes?direct.totalTokens/direct.successes:Infinity;
  const standardCost=standard.totalTokens/standard.successes;
  const median=values=>{const sorted=[...values].sort((a,b)=>a-b);return (sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2;};
  const stable=sample=>{const mid=median(sample);return Number.isFinite(mid)&&sample.every(n=>mid===0?n===0:n<=mid*2&&n>=mid/2);};
  if(!stable(direct.tokenSamples)||!stable(standard.tokenSamples)||!(standardCost<=directCost*0.9)) return route;
  const adjusted={...route,mode:'Standard',roles:['developer','reviewer'],reason:'Evidence-based adjustment: the same project task profile had repeated Direct failures; Standard had '+standard.successes+'/'+standard.n+' technical passes and lower total tokens per successful run.',
    adaptation:{applied:true,from:'Direct',to:'Standard',minimumSample:ADAPTATION_MIN_SAMPLE,sample:{direct:direct.n,standard:standard.n},successRate:{direct:direct.successes/direct.n,standard:1},tokensPerSuccess:{direct:Number.isFinite(directCost)?directCost:null,standard:standardCost}}};
  delete adjusted.proof;
  return adjusted;
}
function routeForModel(resources,task,goal) {
  const tier=route(resources,{role:'developer',task,goal}).tier;
  return resources.models[tier];
}

export function createResourceState(runs=[], config) {
  const samples={},modelSamples=new Map();
  if(config) for (const run of runs.filter(r=>r.status==='ready').slice(0,20)) {
    if (!Array.isArray(run.resources?.calls)) continue;
    for (const index of run.tasks.keys()) {
      const calls=run.resources.calls.filter(c=>c.taskIndex===index);
      if (!calls.length || calls.some(c=>!c.known) || !run.completed[index]) continue;
      const level=calls.reduce((l,c)=>LEVELS.indexOf(c.level)>LEVELS.indexOf(l)?c.level:l,'low');
      if(!calls.every(c=>config.models[c.tier]===c.model)) continue;
      (samples[level]??=[]).push(calls.reduce((n,c)=>n+c.tokens,0));
    }
  }
  const history=Object.fromEntries(Object.entries(samples).map(([level,values])=>{
    values.sort((a,b)=>a-b);
    return [level,{count:values.length,median:values[Math.floor(values.length/2)]}];
  }));
  for(const run of runs.slice(0,100)) {
    if(!['ready','failed','blocked'].includes(run.status)||run.unknownUsageCalls>0||!Array.isArray(run.tasks)||!Array.isArray(run.resources?.calls)) continue;
    const final=run.gateHistory?.at(-1);
    const technicalSuccess=run.status==='ready'&&!!run.finalEvidence?.length&&final?.stage==='final'&&final.checks?.every(c=>c.passed)&&
      !run.incidents?.some(i=>!i.resolvedBy);
    const byTask=new Map();
    for(const call of run.resources.calls.filter(c=>c.role==='developer'&&Number.isInteger(c.taskIndex)&&c.known&&validModel(c.model)&&valid(c.tokens))) {
      const task=run.tasks[call.taskIndex];
      if(!task) continue;
      const command=run.config?.codex?.command||[],effortIndex=command.indexOf('--effort'),effort=effortIndex>=0?command[effortIndex+1]:null;
      if(!validModel(effort)) continue;
      const level=call.level||taskLevel(task);
      const profile=JSON.stringify(['developer',task.kind||'fix',level,[...new Set(task.domains||[])].sort(),effort,verificationDigest(run.config,run.rulesKey)]);
      const key=JSON.stringify([profile,call.model]);
      const entry=byTask.get(key)||{profile,model:call.model,tokens:0};
      entry.tokens+=call.tokens;byTask.set(key,entry);
    }
    for(const row of byTask.values()) {
      const key=JSON.stringify([row.profile,row.model]);
      const entry=modelSamples.get(key)||{profile:row.profile,model:row.model,n:0,successes:0,tokens:[]};
      entry.n++;if(technicalSuccess) entry.successes++;
      entry.tokens.push(row.tokens);modelSamples.set(key,entry);
    }
  }
  const modelEvidence=[...modelSamples.values()].map(({profile,model,n,successes,tokens})=>{
    tokens.sort((a,b)=>a-b);
    return {profile,model,n,successes,medianTokens:(tokens[(tokens.length-1)>>1]+tokens[tokens.length>>1])/2};
  });
  return {calls:[],alerts:[],progress:[],advisories:[],history,modelEvidence,stop:null};
}
export function recordCall(s,c,call,{warn=true}={}) {
  s.calls.push(call);
  const related=s.calls.filter(x=>x.taskIndex===call.taskIndex && (call.taskIndex!==null || x.role===call.role));
  const level=related.reduce((l,x)=>LEVELS.indexOf(x.level)>LEVELS.indexOf(l)?x.level:l,call.level);
  const configured=c.taskTokens[level];
  const history=s.history[level];
  const estimate=history?.count>=3?Math.max(configured*0.5,Math.min(configured,history.median)):configured;
  const total=related.reduce((n,x)=>n+x.tokens,0);
  const alert=(kind,message)=>{
    if(s.alerts.some(a=>a.kind===kind && a.taskIndex===call.taskIndex && (call.taskIndex!==null || a.role===call.role))) return;
    s.alerts.push({kind,message,taskIndex:call.taskIndex,role:call.role,call:call.n});
    if(warn) console.warn('Resource monitor: '+message);
  };
  if(total>=estimate*c.warningRatio) alert('budget-warning',`${level} work consumed ${total} tokens (expected ${Math.round(estimate)}; task ${call.taskIndex===null?call.role:call.taskIndex+1}).`);
  if(call.elapsedMs>=1000 && call.tokens/(call.elapsedMs/1000)>c.maxTokensPerSecond) alert('rate-warning',`Token rate exceeded ${c.maxTokensPerSecond}/s on ${call.role} (${call.model}).`);
  if(total>=configured*c.stopRatio) {
    alert('budget-stop',`Resource stop: ${level} work consumed ${total} tokens; configured stop ${Math.ceil(configured*c.stopRatio)}. Owner must inspect and start a narrower metered run.`);
    s.stop??=`Resource stop: ${level} work consumed ${total} tokens; configured stop ${Math.ceil(configured*c.stopRatio)}. Owner must inspect and start a narrower metered run.`;
  }
}
export function rejectCandidate(s,taskIndex,tree) {
  s.progress.push({taskIndex,tree,status:'rejected'});
}
export function repeatedCandidate(s,taskIndex,tree) {
  return s.progress.some(p=>p.taskIndex===taskIndex && p.tree===tree && p.status==='rejected');
}
export function recordAdvisories(s,taskIndex,tree,review) {
  for(const text of review.advisories||[]) {
    if(!s.advisories.some(a=>a.text===text && a.taskIndex===taskIndex)) s.advisories.push({taskIndex,tree,text:text.slice(0,2000)});
  }
}
export function compactReceipts(receipts,c) {
  return receipts?.map(({inputKey,...r})=>({...r,output:r.passed?'':String(r.output||'').slice(-c.outputChars)}));
}
export function resourcePrompt(c) {
  return '\nResource policy: use the smallest sufficient solution; stop once all mandatory acceptance, engineering, regression and safety requirements are verified. No speculative refactoring or repeated cosmetic polishing. For UI, use '+c.visualTarget+'% approximate visual similarity as the default non-pixel-perfect target ONLY when the owner has not required stricter fidelity. Never claim a numeric score without an actual configured measurement; use qualitative evidence otherwise. Accessibility, behavior, security and mandatory gates remain non-negotiable. Optional improvements are advisory backlog candidates, not grounds for repair or new tasks. Mechanical checks should use deterministic tools, not extra model calls.';
}

// Route only from owner input and committed project metadata. Unknown scope
// retains planning. A Direct candidate still needs proof on the staged tree.
export function executionRoute(state, catalog) {
  const {goal,config} = state;
  const text = normalizeRequirements(goal).riskText;
  const rules = catalog.rules;
  const full = (reason,parallelPlan=false)=>({mode:'Full',strategy:'Managed',reason,
    roles:[...(state.supervision?['discovery']:[]),parallelPlan?'parallelPlanner':'planner','developer','reviewer',
      ...(state.supervision?['supervisor']:[])],parallelPlan});
  if(state.supervision) return full('Owner requested supervised discovery');
  const explicitParallel=/\b(?:parallel|independent workstreams|delegate to agents|multiple agents|split into independent|run in parallel)\b|параллел|независим(?:ые|ых) задач|распределить между агентами/i.test(text);
  const explicitPlan=/\b(?:planner|plan first|full orchestration|architect|architecture|architectural review|required planning)\b|планировщик|сначала составь план|архитектор/i.test(text) ||
    /(?:require[ds]?|mandatory|always use|обязател).{0,32}(?:planner|планировщик)/i.test(rules);
  const explicitRisk=/\b(?:security|authentication|authorization|payments?|billing|data migration|production deploy|cryptography|access control|architecture|database|schema|dependencies?|infrastructure)\b|безопасност|авторизаци|миграци.*данн/i.test(text);
  const independentCriteria=goal.acceptance.length>1 && /\b(?:independent|separate|unrelated|parallel)\b|независим|отдельн/i.test(text);
  const parallelPlan=!!state.parallel && (explicitParallel || independentCriteria || /\bboth\b|\b(two|several|multiple) (?:features|tasks|components|modules)\b|\bfeatures\b/i.test(text));
  if(explicitPlan || explicitRisk || parallelPlan) return full(explicitPlan?'Owner requested planning or architecture':
    explicitRisk?'High-risk domain requires additional evidence':'Independent workstreams have safe parallel capacity',parallelPlan);
  const files = catalog.files.filter(f=>!f.startsWith('.') && !f.startsWith('tools/') && !catalog.tests.includes(f));
  const names = new Set(text.match(/[\w-]+(?:\/[\w.-]+)*\.(?:css|scss|less|tsx?|jsx?|mjs|vue|svelte|html|py|go|rs|md|txt)(?![\w-])/gi) || []);
  const paths = files.filter(f=>names.has(f)||names.has(f.split('/').at(-1)));
  const symbols=[...text.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)].map(m=>m[1]);
  for(const symbol of symbols) {
    const candidates=files.filter(f=>f.split('/').at(-1).replace(/\.[^.]+$/,'')===symbol);
    if(candidates.length===1 && !paths.includes(candidates[0])) paths.push(candidates[0]);
  }

  const css = /\b(?:css|scss|padding|margin|stylesheet)\b|отступ|стил[ья]/i.test(text);
  const ui = css || paths.some(p=>/\.(?:jsx|tsx|vue|svelte|html)$/.test(p)) || /\b(?:ui|button|component|label|modal|tooltip|jsx|tsx|vue|svelte)\b|компонент|кнопк|надпис/i.test(text);
  if (!paths.length && ui && !names.size) {
    const candidates = files.filter(f=>css ? /\.(?:css|scss|less)$/.test(f) :
      /\.(?:[cm]?[jt]sx?|vue|svelte|html)$/.test(f) &&
      text.toLowerCase().split(/[^\p{L}\p{N}]+/u).includes(f.split('/').at(-1).split('.')[0].toLowerCase()));
    if (candidates.length===1) paths.push(candidates[0]);
  }
  const domains = classify(ui?['ui']:[],paths);
  const document = /\.(?:md|txt)$/i.test(paths[0]);
  const task = {title:goal.title,description:'Implement the owner goal within its stated scope.',kind:document?'docs':'fix',domains,goalCriteria:[],
    acceptance:[{description:goal.title,scope:'inspection'}]};
  if (['critical'].includes(taskLevel(task,domains,paths)) || /\b(?:storage migration|schema migration|infrastructure rollout)\b/i.test(text))
    return full('Critical changes require explicit coordination');
  const review = /\b(?:reviewer|independent review|code review|peer review|review required|mandatory review|require(?:d|s)? (?:a )?review|review all changes)\b|ревью|независимая проверка/i.test(text+'\n'+rules);
  const path = paths[0];
  const literal = text.match(/(?:replace|change|замени(?:ть)?)\s+["“]([^"”\n]+)["”]\s+(?:with|to|на)\s+["“]([^"”\n]+)["”]/i);
  const property = css && text.match(/\b(padding|margin|width|height|gap|font-size|color|border-radius)\s*(?:to|на|до|:|=)?\s*(\d+(?:\.\d+)?(?:px|rem|em|%)|#[a-f0-9]{3,8})\b/i);
  const localGate = config.quality?.gates?.find(g=>g.stage!=='final' && g.paths?.includes(path) && !g.runtime &&
    g.scope===(css?'command':'unit'));
  const compound = /\b(?:and|also|then)\b| и |[;\n]/i.test(text);
  let proof;
  if (!compound && literal && (ui || document)) proof={replace:literal.slice(1)};
  else if (!compound && property && /\.(?:css|less|scss)$/.test(path)) proof={property:property.slice(1)};
  else if (localGate) proof={gate:localGate.id};
  else if (!css && catalog.tests.length && catalog.approved.size) proof={focused:true};
  if (paths.length>0 && path && (ui || !document || proof?.replace) && proof && !review && !/browser|responsive|viewport|адаптив|браузер/i.test(text)) {
    task.paths=paths;
    if (proof.focused) task.acceptance[0].scope='unit';
    if (proof.gate) task.acceptance[0].scope=localGate.scope;
    return adaptExecution({mode:'Direct',reason:'Single target with machine-checkable evidence',roles:['developer'],task,proof},state,state.executionHistory);
  }
  if (!ui && !path && !review && !/\b(?:logic|calculation|subtotal|formatting|rounding|validation|function|algorithm|fix|implement|change|update|add|remove|correct|repair)\b|логик|вычислен|округлен|функци|исправ|добав|измени|обнов/i.test(text))
    return full('No bounded change or evidence path identified');
  if (!css && !document && !literal && (paths.length>0 || proof?.focused) && !(review && !ui && !path)) task.acceptance[0].scope='unit';
  const structured=goal.acceptance.length>1 || paths.length>1 || goal.id;
  const roles=review || structured || !paths.length || ['high','critical'].includes(taskLevel(task,domains,paths))
    ?['developer','reviewer']:['developer'];
  task.paths=paths;
  return {mode:roles.length>1?'Standard':'Direct',strategy:'Managed',
    reason:review?'Owner requires independent review':structured?'Bounded task supplied with structured criteria':
      roles.length>1?'Risk requires independent evidence':'One bounded task assigned to one executor',
    roles,task,parallelPlan:false};
}

// Advisory only. Never promote a default estimate to a hard ceiling.
export function softEstimate(level,config) {
  return config?.taskTokens?.[level]??defaults[level];
}
