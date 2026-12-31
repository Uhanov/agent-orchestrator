import { validArtifactPath } from './qa.mjs';

// Owner-configured additive gates; agent output never supplies executable commands.
export const DOMAINS = ['core','ui','security','data','integration','release','docs'];
export const SCOPES = ['inspection','command','unit','integration','browser','production-like','external'];
const VERIFICATION_PROFILES = ['targeted','standard','full'];
const profileIncludes = (gateProfile, selectedProfile) => VERIFICATION_PROFILES.indexOf(gateProfile || 'full') <= VERIFICATION_PROFILES.indexOf(selectedProfile);
const patterns = {
  ui: /(?:^|\/)(?:components?|pages?|views?|ui|styles?|i18n|locales?|assets?)(?:\/|\.)|\.(?:vue|tsx|jsx|svelte|css|scss)$/i,
  security: /(?:^|[/._-])(?:auth|authorization|permissions?|security|secrets?|sessions?|oauth|acl)(?:[/._-]|$)/i,
  data: /(?:^|[/._-])(?:migrations?|schema|database|db|storage|models?|repositories)(?:[/._-]|$)/i,
  integration: /(?:^|[/._-])(?:api|routes?|controllers?|endpoints?|webhooks?|payments?|billing|integrations?|clients?)(?:[/._-]|$)/i,
  release: /(?:^|[/._-])(?:docker(?:file)?|compose|deploy|ci|workflows|release|config|infra)(?:[/._-]|$)/i,
  docs: /(?:^|\/)docs\/|\.md$/i
};
export function classify(declared = [], paths = []) {
  return [...new Set(['core', ...declared, ...Object.entries(patterns).filter(([,re]) => paths.some(p => re.test(p))).map(([d]) => d)])].sort();
}
export function validateQuality(q, validArgv, validPaths) {
  if (q === undefined) return;
  if (!q || typeof q !== 'object' || Array.isArray(q) || Object.keys(q).some(k => !['gates','contextByDomain'].includes(k))) throw new Error('Invalid quality config');
  const ids = new Set();
  if (q.gates !== undefined && !Array.isArray(q.gates)) throw new Error('Invalid quality.gates');
  for (const g of q.gates || []) {
    if (!g || Object.keys(g).some(k => !['id','argv','stage','scope','paths','domains','cache','runtime','artifacts','profile','browserQa'].includes(k)) ||
        typeof g.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(g.id) || g.id.startsWith('legacy-') || ids.has(g.id) ||
        !validArgv(g.argv) || !['task','final','both'].includes(g.stage) || !SCOPES.slice(1).includes(g.scope) ||
        (g.paths !== undefined && (!validPaths(g.paths) || !g.paths.length)) ||
        (g.domains !== undefined && (!Array.isArray(g.domains) || !g.domains.length || g.domains.some(d => !DOMAINS.includes(d)))) ||
        (g.profile !== undefined && !VERIFICATION_PROFILES.includes(g.profile)) ||
        (g.cache !== undefined && typeof g.cache !== 'boolean') ||
        (g.cache && !['unit','command'].includes(g.scope)) ||
        (g.runtime !== undefined && typeof g.runtime !== 'boolean') ||
        (g.runtime && (g.cache || !['browser','integration','production-like','command'].includes(g.scope))) ||
        (g.artifacts !== undefined && (!g.runtime || !Array.isArray(g.artifacts) || g.artifacts.length>8 || new Set(g.artifacts).size!==g.artifacts.length || !g.artifacts.every(validArtifactPath))) ||
        (g.runtime && g.scope==='browser' && !g.artifacts?.length) ||
        (g.browserQa !== undefined && !validBrowserQa(g.browserQa, validPaths)) ||
        (g.browserQa && (!g.runtime || g.scope !== 'browser'))) throw new Error('Invalid/duplicate quality gate: ' + g?.id);
    ids.add(g.id);
  }
  if (q.contextByDomain !== undefined && (!q.contextByDomain || typeof q.contextByDomain !== 'object' || Array.isArray(q.contextByDomain) || Object.entries(q.contextByDomain).some(([d,p]) => !DOMAINS.includes(d) || !validPaths(p)))) throw new Error('Invalid quality.contextByDomain');
}

function validBrowserQa(browser, validPaths) {
  if (!browser || typeof browser !== 'object' || Array.isArray(browser) ||
      Object.keys(browser).some(key => !['tool','configPath','testFile','projects','routes'].includes(key)) ||
      browser.tool !== 'playwright' || !validPaths([browser.configPath, browser.testFile]) ||
      !Array.isArray(browser.projects) || browser.projects.length < 2 || browser.projects.length > 8 ||
      !Array.isArray(browser.routes) || browser.routes.length < 1 || browser.routes.length > 4 ||
      !browser.routes.every(route => typeof route === 'string' && /^\/(?!\/)[a-zA-Z0-9_./-]*$/.test(route) && !route.split('/').includes('..'))) return false;
  const projectNames = new Set();
  const viewTypes = new Set();
  for (const project of browser.projects) {
    if (!project || typeof project !== 'object' || Array.isArray(project) ||
        Object.keys(project).some(key => !['name','type','browserName','viewport','device'].includes(key)) ||
        typeof project.name !== 'string' || !project.name.trim() || projectNames.has(project.name) ||
        !['desktop','mobile'].includes(project.type) || !['chromium','firefox','webkit'].includes(project.browserName) ||
        (project.device !== undefined && (typeof project.device !== 'string' || !project.device.trim())) ||
        (!project.device && !project.viewport) ||
        (project.viewport !== undefined && (!project.viewport || !Number.isSafeInteger(project.viewport.width) || project.viewport.width < 1 || project.viewport.width > 10000 || !Number.isSafeInteger(project.viewport.height) || project.viewport.height < 1 || project.viewport.height > 10000))) return false;
    projectNames.add(project.name);
    viewTypes.add(project.type);
  }
  return viewTypes.has('desktop') && viewTypes.has('mobile');
}
export function selectGates(config, stage, paths, domains, { profile = 'full', adaptive = false } = {}) {
  const legacyProfile = stage === 'task' ? 'standard' : 'full';
  const mandatory = (config.checks[stage] || []).map((argv,i) => ({ id: 'legacy-'+stage+'-'+(i+1), argv, scope:'command', profile:legacyProfile }));
  const candidates = (config.quality?.gates || []).filter(g => g.stage === stage || g.stage === 'both');
  const legacySelected = !adaptive || profileIncludes(legacyProfile,profile);
  const selected = candidates.filter(g => (!adaptive || profileIncludes(g.profile,profile)) && gateMatchesPaths(g,paths) && (!g.domains || g.domains.some(d => domains.includes(d))));
  const skipped = [...(!legacySelected ? mandatory.map(g => g.id) : []),...candidates.filter(g => !selected.includes(g)).map(g => g.id)];
  const skippedReasons = Object.fromEntries(skipped.map(id => {
    const gate = [...mandatory,...candidates].find(g => g.id === id);
    return [id,adaptive && gate && !profileIncludes(gate.profile,profile)
      ? `Requires ${gate.profile || 'full'} verification; selected profile is ${profile}.`
      : 'Stage, changed-path, or risk-domain scope did not match.'];
  }));
  return { gates:[...(legacySelected ? mandatory : []),...selected], skipped, skippedReasons };
}

function gateMatchesPaths(gate, paths) {
  if (!gate.paths) {
    if (!gate.browserQa || !paths.length) return true;
    if (gate.browserQa.routes.includes('/')) return true;
    const sharedUi = paths.some(path => /(?:^|\/)(?:components?|styles?|tokens?|assets?)(?:\/|\.)/i.test(path));
    if (sharedUi) return true;
    const identity = `${gate.browserQa.testFile.split('/').at(-1)} ${gate.browserQa.routes.join(' ')}`.toLowerCase();
    const tokens = [...identity.matchAll(/[a-z][a-z0-9-]{2,}/g)].map(match => match[0]).filter(token => !['test','spec','page','pages','screen'].includes(token));
    const relevant = paths.some(path => {
      const lower = path.toLowerCase();
      return tokens.some(token => lower.includes(token));
    });
    // Broad UI edits have no route-specific mapping; keep browser coverage for them.
    const hasUiPath = paths.some(path => /(?:^|\/)(?:pages?|views?|ui)(?:\/|\.)|\.(?:vue|tsx|jsx|svelte|css|scss)$/i.test(path));
    return relevant || !hasUiPath;
  }
  return gate.paths.some(path => paths.some(file => file === path || file.startsWith(path + '/')));
}
export function criteriaFor(task, index) {
  return task.acceptance.map((c,i) => ({...c,id:'task-'+(index+1)+'-'+(i+1)}));
}
export function finalCriteria(state) {
  return [...state.goal.acceptance.map((description,i) => ({id:'goal-'+(i+1),description,scope:'inspection'})), ...state.tasks.flatMap(criteriaFor)];
}
export function evidenceError(criteria, review, checks) {
  if (review.verdict !== 'pass') return review.findings.join('\n');
  const seen = new Set();
  for (const e of review.evidence) {
    const criterion = criteria.find(c => c.id === e.id);
    if (!criterion || seen.has(e.id)) return 'Unknown or duplicate criterion: '+e.id;
    seen.add(e.id);
    if (e.scope !== criterion.scope || e.status !== 'verified') return 'Criterion not verified at required scope: '+e.id;
    if (e.scope !== 'inspection' && !e.checkIds.length) return 'Missing gate receipt for '+e.id;
    if (e.checkIds.some(id => !checks.some(c => c.id === id && c.passed && (e.scope === 'inspection' || c.scope === e.scope)))) return 'Invalid or mismatched gate receipt for '+e.id;
  }
  return criteria.some(c => !seen.has(c.id)) ? 'Missing criterion evidence: '+criteria.filter(c => !seen.has(c.id)).map(c => c.id).join(', ') : null;
}
export function contextFiles(config, domains) {
  return [...new Set(domains.flatMap(d => config.quality?.contextByDomain?.[d] || []))];
}

// A passing unrelated command is never sufficient for a one-agent run.
export function directEvidence(proof,criterion,before,after,checks) {
  let details, checkIds=[];
  if (proof.gate || proof.focused) {
    checkIds=checks.filter(c=>c.passed && ['unit','command'].includes(c.scope) &&
      (!proof.gate || c.id===proof.gate)).map(c=>c.id);
    if (!checkIds.length) return null;
    details='Only declared target files changed and a focused check passed.';
  } else {
    if (!before || !after || before===after) return null;
    let expected;
    if (proof.replace) {
      const [old,value]=proof.replace;
      if (before.split(old).length!==2) return null;
      expected=before.replace(old,()=>value);
    } else {
      const [key,value]=proof.property;
      const pattern=new RegExp('([;{]\\s*'+key+'\\s*:\\s*)[^;{}]+(?=;|})','gi');
      if ([...before.matchAll(pattern)].length!==1) return null;
      expected=before.replace(pattern,(_,prefix)=>prefix+value);
    }
    if (expected!==after) return null;
    details='The staged file matches the exact requested substitution.';
  }
  return {id:criterion.id,scope:criterion.scope,status:'verified',details,checkIds};
}
