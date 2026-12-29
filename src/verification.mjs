import { taskLevel } from './resources.mjs';

export const VERIFICATION_PROFILES = ['targeted', 'standard', 'full'];
const rank = profile => VERIFICATION_PROFILES.indexOf(profile);
const atLeast = (a, b) => rank(a) >= rank(b);

export function verificationConfig(value) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => key !== 'mode') || !['adaptive', 'targeted-only', 'targeted', 'full'].includes(value.mode)) {
    throw new Error('Invalid verification config');
  }
  return value;
}

function normalizedGoalText(goal) {
  const acceptance = Array.isArray(goal?.acceptance) ? goal.acceptance.map(item => typeof item === 'string' ? item : item?.description || '').join('\n') : '';
  return [goal?.title, acceptance].filter(Boolean).join('\n');
}

export function parseVerificationConstraints(text = '') {
  const source = String(text);
  const requestedPattern = /(?:запусти|запустить|выполни|выполнить)\s+полную\s+регрессию|\b(?:run|execute|perform)\s+(?:the\s+)?full\s+regression\b(?!\s+(?:suite|tests?))|\b(?:run|execute|perform)\s+(?:the\s+)?(?:full|complete|entire)\s+(?:regression\s+)?(?:test\s+)?(?:suite|set|run|checks?)\b|(?:запусти|запустить|выполни|выполнить)\s+полный\s+(?:набор\s+)?(?:регрессионных\s+)?(?:тестов|прогон|регрессию)/gi;
  const prohibitedPattern = /\b(?:no|do not|don't|dont|never|avoid|skip|without)\s+(?:(?:run|execute|perform)\s+)?(?:the\s+)?(?:full|complete|entire)?\s*(?:regression\s+)?(?:test\s+)?(?:suite|set|run|checks?|tests?|playwright|vitest|build)\b|\bfull\s+(?:regression\s+)?(?:test\s+)?suite\s+(?:only\s+(?:on|upon|after)\s+(?:my\s+)?direct\s+request|unless\s+(?:i|the owner)\s+(?:explicitly\s+)?(?:ask|request))\b|(?:не запускай|не запускайте|не запускать|не выполнять|не запускается|без)\s+(?:полный|полную|полного|полной|полное)?\s*(?:(?:набор|прогон|прогона|регрессию|регрессионный|регрессионного)\s+)?(?:регрессионных\s+)?(?:тестов|тесты|прогон|прогона|регрессию|регрессионный\s+прогон|regression\s+suite|test\s+suite|сборку|сборки|build)|полный\s+(?:регрессионный\s+)?прогон\s+только\s+(?:по|при)\s+(?:моему\s+)?прямому\s+запросу/gi;
  const prohibitions = [...source.matchAll(prohibitedPattern)];
  const fullProhibited = prohibitions.length > 0 || /\b(?:no|never|avoid|do not run|without) (?:the )?full regression\b|не запускай полную регрессию/i.test(source);
  // An affirmative match inside a negated instruction is not an independent request.
  const fullRequested = [...source.matchAll(requestedPattern)].some(request =>
    /(?:^|[\n.;:!?]\s*|\band\s+)(?:please\s+|пожалуйста,?\s+)?$/i.test(source.slice(0,request.index)) &&
    !/^\s+(?:only|if|unless|when|только|если)/i.test(source.slice(request.index+request[0].length)) &&
    !prohibitions.some(denial => request.index < denial.index + denial[0].length &&
      denial.index < request.index + request[0].length));
  const targetedOnly = /\btargeted-only\b|\b(?:only|just)\s+(?:run\s+)?(?:the\s+)?targeted\s+(?:checks|tests)\b|только\s+целевые\s+(?:проверки|тесты)|только\s+затронутые\s+тесты/i.test(source);
  const constraints = [];
  if (fullProhibited) constraints.push({ kind: 'maximum-profile', profile: 'standard', source: 'user-goal' });
  if (targetedOnly) constraints.push({ kind: 'maximum-profile', profile: 'targeted', source: 'user-goal' });
  if (fullRequested) constraints.push({ kind: 'minimum-profile', profile: 'full', source: 'user-goal' });
  return { constraints, fullProhibited, fullRequested, targetedOnly };
}

function profileForRisk(level) {
  if (level === 'low') return 'targeted';
  if (level === 'medium') return 'standard';
  return 'full';
}

export function selectVerificationProfile(config, { goal, tasks = [], paths = [], domains = [], rules = '' } = {}) {
  const mode = config?.verification?.mode === 'targeted-only' ? 'targeted' : config?.verification?.mode;
  const adaptive = mode !== undefined;
  const parsed = parseVerificationConstraints(normalizedGoalText(goal));
  const project = parseVerificationConstraints(rules);
  const authorized = mode === 'full' || parsed.fullRequested;
  const targeted = mode === 'targeted' || parsed.targetedOnly || project.targetedOnly;
  const reasons = [];
  if (project.targetedOnly || project.fullProhibited) reasons.push('Project instructions limit verification.');
  if (adaptive && !authorized) reasons.push('Full regression requires explicit owner authorization.');
  const goalCandidate = {
    title: goal?.title || '',
    description: normalizedGoalText(goal),
    acceptance: (goal?.acceptance || []).map(item => typeof item === 'string' ? { description: item, scope: 'inspection' } : item),
    domains
  };
  const candidates = [goalCandidate,...tasks];
  let risk = 'low';
  const levels = ['low', 'medium', 'high', 'critical'];
  for (const task of candidates) {
    const level = taskLevel(task, domains, paths);
    if (levels.indexOf(level) > levels.indexOf(risk)) risk = level;
  }
  let requiredProfile = profileForRisk(risk);
  reasons.push(`Risk-aware task assessment: ${risk} maps to ${requiredProfile}.`);

  if (tasks.length >= 7 || paths.length > 12) {
    requiredProfile = 'full';
    reasons.push(`Broad scope (${tasks.length} planned tasks, ${paths.length} changed paths) requires full verification.`);
  } else if (tasks.length >= 4 || paths.length > 3) {
    if (!atLeast(requiredProfile, 'standard')) requiredProfile = 'standard';
    reasons.push(`Expanded scope (${tasks.length} planned tasks, ${paths.length} changed paths) requires at least standard verification.`);
  }
  const stylesOnly = paths.length > 0 && paths.every(path=>/\.(?:css|scss|less|sass)$/i.test(path));
  if ((targeted || (adaptive && stylesOnly)) && risk === 'medium' && paths.length <= 3 && tasks.length < 4) {
    requiredProfile = 'targeted';
    reasons.push('Bounded change eligible for targeted checks. Mandatory evidence still applies.');
  }
  if (!adaptive && !targeted) {
    requiredProfile = 'full';
    reasons.push('This project has no adaptive verification config; existing mandatory checks retain the full profile.');
  }
  if (mode === 'full' || parsed.fullRequested) {
    requiredProfile = 'full';
    reasons.push(mode === 'full' ? 'Owner configuration requires full verification.' : 'The user explicitly requested the full test suite.');
  }

  const capFull = parsed.fullProhibited || project.fullProhibited || (adaptive && !authorized);
  const maxProfile = targeted ? 'targeted' : capFull ? 'standard' : 'full';
  if (parsed.targetedOnly) reasons.push('The user limited this run to targeted checks.');
  else if (parsed.fullProhibited) reasons.push('The user prohibited the full regression/test suite.');

  if (mode === 'targeted') reasons.push('Owner configuration allows only targeted gates.');
  const constraints = [...parsed.constraints];
  constraints.push(...project.constraints.filter(c=>c.kind==='maximum-profile').map(c=>({...c,source:'AGENTS.md'})));
  if (mode === 'targeted') constraints.push({kind:'maximum-profile',profile:'targeted',source:'owner-config'});
  if (mode === 'full') constraints.push({kind:'minimum-profile',profile:'full',source:'owner-config'});
  const conflict = (mode === 'full' || parsed.fullRequested) && maxProfile !== 'full';
  const selectedProfile = rank(requiredProfile) > rank(maxProfile) ? maxProfile : requiredProfile;
  const blocked = rank(requiredProfile) > rank(maxProfile);
  const blockReason = blocked
    ? `Required ${requiredProfile} verification exceeds the user-authorized ${maxProfile} limit. Higher-profile checks were not run; the run cannot be accepted safely.`
    : null;
  if (blocked) reasons.push(blockReason);
  return {
    policy: mode || 'legacy-mandatory',
    conflict,
    fullAuthorized: authorized && maxProfile === 'full',
    requiredProfile,
    selectedProfile,
    maxProfile,
    risk,
    constraints,
    reasons,
    blocked,
    ...(blockReason ? { blockReason } : {})
  };
}

export function profileIncludes(gateProfile, selectedProfile) {
  const effective = gateProfile || 'full';
  return VERIFICATION_PROFILES.includes(effective) && atLeast(selectedProfile, effective);
}
