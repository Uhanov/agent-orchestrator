import {setModel,providerModels,adapterCapabilities} from './providers.mjs';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { atomicJson, readJson, validateConfig, selectGoal } from './project.mjs';

export const ROLE_NAMES = ['planner','developer','reviewer'];
const profiles = {
  economy: {maxTasks:3,maxAttemptsPerTask:2,maxAgentCalls:10,maxMinutes:25,maxReportedTokens:120000,commandTimeoutSeconds:180},
  balanced: {},
  thorough: {},
  'quality-first': {},
  custom: {}
};
export function applyPreferences(config, preferences = {}) {
  const c = structuredClone(config);
  const mode = preferences.mode || config.resources?.mode || 'balanced';
  if (!Object.hasOwn(profiles,mode)) throw new Error('Unknown run mode');
  if(c.resources) c.resources.mode=mode==='thorough'?'quality-first':mode;
  for (const [k,v] of Object.entries(profiles[mode])) c.limits[k] = Math.min(c.limits[k],v);
  for (const [role,model] of Object.entries(preferences.models || {})) {
    if (!ROLE_NAMES.includes(role) || typeof model !== 'string' || model.length > 160 || /[\r\n\0]/.test(model)) throw new Error('Invalid model override');
    setModel(c,role,model.trim());
  }
  if (preferences.tokenCap != null) {
    if (!Number.isSafeInteger(preferences.tokenCap) || preferences.tokenCap<1) throw new Error('Invalid token cap');
    c.limits.maxReportedTokens = Math.min(c.limits.maxReportedTokens,preferences.tokenCap);
  }
  return validateConfig(c);
}

export async function interactiveRequest(project, config, ask, print = console.log, {supervise = false} = {}) {
  const path = join(project.dir,'preferences.json');
  const saved = existsSync(path) ? await readJson(path) : {};
  const title = (await ask('What outcome should be achieved? (blank = next approved backlog goal) ')).trim();
  const goal = title ? {id:null, title, acceptance:(await ask('Acceptance criteria, separated with semicolons (optional): ')).split(';').map(x=>x.trim()).filter(Boolean)} : await selectGoal(project);
  const preferences = { models:{}, mode:'balanced' };
  if(config.resources) {
    print('Adaptive routing uses committed owner-approved model tiers: '+JSON.stringify(config.resources.models));
  } else {
    const keep = Object.keys(saved.models || {}).length && /^y(es)?$/i.test((await ask('Reuse previously selected models? [y/N] ')).trim());
    for (const role of ROLE_NAMES) {
      const prior = saved.models?.[role] ?? providerModels(config)[role] ?? '';
      preferences.models[role] = keep ? prior : ((await ask(`${role} model ID [${prior || 'Provider default'}] (enter: keep, "-": CLI default): `)).trim() || prior);
      if (preferences.models[role] === '-') preferences.models[role] = '';
    }
  }
  const m = (await ask(`Run mode economy/balanced/quality-first/custom (thorough alias) [${saved.mode || config.resources?.mode || 'balanced'}]: `)).trim() || saved.mode || config.resources?.mode || 'balanced';
  if (!Object.hasOwn(profiles,m)) throw new Error('Unknown mode');
  preferences.mode = m;
  const capRaw = (await ask(`Maximum reported tokens, 1-${config.limits.maxReportedTokens} (enter: mode default): `)).trim();
  if (capRaw) preferences.tokenCap = Number(capRaw);
  const effective = applyPreferences(config,preferences);
  print(JSON.stringify({goal,models:providerModels(effective),mode:m,resources:effective.resources,limits:effective.limits,provider:adapterCapabilities(effective).name,parallel:effective.parallel,autonomy:(supervise ? 'supervised discovery and bounded replanning; ' : '')+'local candidate branch; never push/merge/deploy'},null,2));
  if (!/^y(es)?$/i.test((await ask('Start autonomous run? This may consume provider usage. [y/N] ')).trim())) return null;
  await atomicJson(path,preferences);
  return {goal,preferences};
}
