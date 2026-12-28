import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { atomicJson, projectRoot, validateConfig } from './project.mjs';
import { detectProject } from './detect.mjs';

const configPathFor = root => join(root, '.autodev', 'config.json');

function sameGate(left, right) {
  return JSON.stringify([left.argv, left.scope, left.stage, left.paths, left.domains, left.cache, left.runtime, left.artifacts, left.profile, left.browserQa]) ===
    JSON.stringify([right.argv, right.scope, right.stage, right.paths, right.domains, right.cache, right.runtime, right.artifacts, right.profile, right.browserQa]);
}

function jsonDiff(before, after) {
  const left = JSON.stringify(before, null, 2).split('\n');
  const right = JSON.stringify(after, null, 2).split('\n');
  return ['--- .autodev/config.json (current)', '+++ .autodev/config.json (proposed)', ...left.map(line => '-'+line), ...right.map(line => '+'+line)].join('\n');
}

export async function planSetup(path) {
  const root = await projectRoot(path);
  const configPath = configPathFor(root);
  let raw, current;
  try { raw = await readFile(configPath, 'utf8'); current = JSON.parse(raw); }
  catch (error) {
    if (error?.code === 'ENOENT') return { root, status: 'missing-config', changed: false, reasons: ['No .autodev/config.json exists. Run autodev init, then review its proposed project commands.'] };
    return { root, status: 'invalid-config', changed: false, reasons: [error instanceof Error ? error.message : String(error)] };
  }
  try { validateConfig(current); }
  catch (error) { return { root, status: 'invalid-config', changed: false, reasons: ['Current config is not valid: '+(error instanceof Error ? error.message : String(error))] }; }

  const detected = await detectProject(root);
  const proposed = structuredClone(current);
  const reasons = [];
  const additions = [];
  const detectedServerMatches = !!detected.qa && (!proposed.qa ||
    (JSON.stringify(proposed.qa.start) === JSON.stringify(detected.qa.start) && proposed.qa.readyPath === detected.qa.readyPath));
  if (!proposed.qa && detected.qa) {
    proposed.qa = structuredClone(detected.qa);
    reasons.push('Added the confirmed loopback start and readiness settings from Playwright webServer.');
  } else if (detected.qa && proposed.qa && detectedServerMatches) reasons.push('Existing qa settings were preserved; their server command and readiness path match the detected Playwright webServer.');
  else if (detected.qa && proposed.qa) reasons.push('Existing qa settings were preserved, but they do not match the detected Playwright webServer. Browser gates were withheld to avoid testing the wrong application.');
  for (const candidate of detected.quality?.gates || []) {
    if (!candidate.browserQa) continue;
    if (!detectedServerMatches) continue;
    const gates = proposed.quality?.gates || [];
    const byId = gates.find(gate => gate.id === candidate.id);
    if (byId) {
      if (!sameGate(byId, candidate)) reasons.push(`Kept existing gate ${candidate.id}; an ID collision was not overwritten.`);
      continue;
    }
    if (gates.some(gate => sameGate(gate, candidate))) {
      reasons.push(`Reused an equivalent existing gate for ${candidate.browserQa?.testFile || candidate.id}.`);
      continue;
    }
    proposed.quality = { ...(proposed.quality || {}), gates: [...gates, structuredClone(candidate)] };
    additions.push(candidate.id);
  }
  for (const tool of detected.browser?.tools || []) {
    if (tool.status === 'detected' && !tool.setup.ready) reasons.push(`${tool.tool}: ${tool.setup.reasons.join(' ')}`);
  }
  if (additions.length) reasons.push(`Added browser gates: ${additions.join(', ')}. They remain protected owner configuration and run only after this explicit setup apply.`);
  if (!additions.length && proposed.qa && !current.qa) reasons.push('Only the missing runtime server settings can be added; no eligible browser scenario was confirmed.');
  let validation = null;
  try { validateConfig(proposed); }
  catch (error) { validation = error instanceof Error ? error.message : String(error); reasons.push('Proposed config is invalid and cannot be applied: '+validation); }
  const changed = !validation && JSON.stringify(current) !== JSON.stringify(proposed);
  return { root, status: validation ? 'invalid-proposal' : changed ? 'changes-proposed' : 'no-changes', changed, current, proposed, raw, additions, reasons,
    browser: detected.browser, ...(changed ? { diff: jsonDiff(current, proposed) } : {}) };
}

export async function applySetup(path) {
  const plan = await planSetup(path);
  if (!plan.changed) return { ...plan, applied: false };
  const configPath = configPathFor(plan.root);
  const currentRaw = await readFile(configPath, 'utf8');
  if (currentRaw !== plan.raw) throw new Error('Protected config changed after setup preview; preview again before applying.');
  await atomicJson(configPath, plan.proposed);
  return { ...plan, applied: true };
}

export function formatSetupReport(plan, applied = false) {
  const lines = ['Agent Orchestrator Smart Setup', `Project: ${plan.root}`];
  if (plan.status === 'missing-config') lines.push('Status: CONFIGURATION REQUIRED');
  else if (plan.status === 'invalid-config') lines.push('Status: CONFIGURATION INVALID');
  else if (plan.status === 'invalid-proposal') lines.push('Status: PROPOSAL REJECTED');
  else if (applied) lines.push(plan.applied ? 'Status: APPLIED' : 'Status: NO CHANGES');
  else lines.push(plan.changed ? 'Status: PREVIEW (no files changed)' : 'Status: NO CHANGES');
  for (const tool of plan.browser?.tools || []) {
    lines.push(`Browser tool ${tool.tool}: ${tool.installed ? 'installed' : tool.declared ? 'declared, not installed' : 'config/tests found; package declaration unknown'}`);
    lines.push(`  Tests: ${tool.tests.length}; config: ${tool.config || 'not found'}`);
    if (tool.scripts?.length) lines.push('  Detected scripts: '+tool.scripts.map(script=>script.name).join(', '));
    if (tool.projects?.length) lines.push('  Projects: '+tool.projects.map(project => `${project.name} (${project.type}${project.viewport ? ` ${project.viewport.width}x${project.viewport.height}` : project.device ? ` ${project.device}` : ''})`).join(', '));
    lines.push(`  Automatic setup proposal: ${tool.setup.ready ? 'available from confirmed project files' : 'not safe to infer'}`);
    lines.push('  Browser binary availability: not probed; setup never downloads or launches browsers.');
  }
  for (const reason of plan.reasons || []) lines.push(`- ${reason}`);
  if (plan.diff && !applied) lines.push('', plan.diff);
  if (plan.changed && !applied) lines.push('', 'Apply the reviewed proposal with: autodev setup --apply');
  if (plan.changed && applied) lines.push('The config is now protected owner configuration; agents cannot change these gates.');
  if (plan.status === 'missing-config') lines.push('No setup command, test, installer, browser, or model was executed.');
  return lines.join('\n');
}
