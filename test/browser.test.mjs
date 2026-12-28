import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browserTaskRequired, configuredBrowserCoverage, discoverBrowserQA } from '../src/browser.mjs';
import { planSetup, applySetup } from '../src/setup.mjs';
import { detectProject } from '../src/detect.mjs';
import { DEFAULT_CONFIG, openProject, validateConfig } from '../src/project.mjs';
import { classify, selectGates } from '../src/quality.mjs';
import { protectedChanges, startRun } from '../src/engine.mjs';
import { git } from '../src/process.mjs';
import { selectVerificationProfile } from '../src/verification.mjs';

const root = await mkdtemp(join(tmpdir(), 'autodev-browser-'));
test.after(() => rm(root, { recursive: true, force: true }));

async function playwrightProject() {
  const project = await mkdtemp(join(root, 'playwright-'));
  await writeFile(join(project, 'package.json'), JSON.stringify({
    packageManager: 'pnpm@10.0.0',
    devDependencies: { '@playwright/test': '^1.50.0' },
    scripts: { 'test:e2e': 'playwright test' }
  }));
  await writeFile(join(project, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n');
  await writeFile(join(project, 'playwright.config.ts'), `import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  use: { baseURL: 'http://127.0.0.1:4173' },
  projects: [
    { name: 'desktop chromium', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
    { name: 'mobile safari', use: { ...devices['iPhone 13'] } }
  ],
  webServer: { command: 'pnpm run dev -- --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173' }
});\n`);
  await mkdir(join(project, 'tests', 'e2e'), { recursive: true });
  await mkdir(join(project, 'src', 'pages'), { recursive: true });
  await writeFile(join(project, 'src', 'pages', 'SettingsPage.vue'), '<template><main>Settings</main></template>');
  await writeFile(join(project, 'tests', 'e2e', 'settings.spec.ts'), `import { test } from '@playwright/test';
test('settings screen loads', async ({ page }) => { await page.goto('/settings'); });\n`);
  return project;
}

test('Smart Setup discovers Playwright projects, existing spec route and isolated webServer command', async () => {
  const project = await playwrightProject();
  const discovery = await discoverBrowserQA(project);
  const playwright = discovery.tools.find(tool => tool.tool === 'playwright');
  assert.equal(playwright.declared, true);
  assert.equal(playwright.installed, false, 'dependency declaration is not confused with an installed CLI');
  assert.deepEqual(playwright.projects.map(item => [item.name, item.type]), [['desktop chromium', 'desktop'], ['mobile safari', 'mobile']]);
  assert.equal(playwright.setup.ready, true, playwright.setup.reasons.join('; '));
  assert.deepEqual(discovery.suggested.qa.start, ['pnpm', 'run', 'dev', '--', '--host', '{host}', '--port', '{port}', '--strictPort']);
  const gate = discovery.suggested.gates[0];
  assert.equal(gate.browserQa.testFile, 'tests/e2e/settings.spec.ts');
  assert.deepEqual(gate.browserQa.routes, ['/settings']);
  assert.deepEqual(gate.domains, ['ui']);
  assert.deepEqual(gate.artifacts, ['desktop-1-1.png', 'mobile-2-1.png']);
  assert.equal(validateConfig({ ...structuredClone(DEFAULT_CONFIG), checks: { task: [], final: [['node', '--version']] }, qa: discovery.suggested.qa, quality: { gates: discovery.suggested.gates } }).quality.gates.length, 1);
  const incomplete = structuredClone(discovery.suggested.gates[0]);
  delete incomplete.browserQa.projects[1].device;
  delete incomplete.browserQa.projects[1].viewport;
  assert.throws(() => validateConfig({ ...structuredClone(DEFAULT_CONFIG), checks: { task: [], final: [['node', '--version']] }, qa: discovery.suggested.qa, quality: { gates: [incomplete] } }), /Invalid\/duplicate quality gate/);
});

test('Cypress is detected without claiming runtime readiness or inventing a server command', async () => {
  const project = await mkdtemp(join(root, 'cypress-'));
  await writeFile(join(project, 'package.json'), JSON.stringify({ devDependencies: { cypress: '^14.0.0' }, scripts: { 'cy:run': 'cypress run' } }));
  await writeFile(join(project, 'cypress.config.ts'), `export default { e2e: { baseUrl: 'http://localhost:3000', viewportWidth: 1280, viewportHeight: 720 } };\n`);
  await mkdir(join(project, 'cypress', 'e2e'), { recursive: true });
  await writeFile(join(project, 'cypress', 'e2e', 'home.cy.ts'), "describe('home',()=>{it('loads',()=>cy.visit('/'))})");
  const discovery = await discoverBrowserQA(project);
  const cypress = discovery.tools.find(tool => tool.tool === 'cypress');
  assert.equal(cypress.declared, true);
  assert.equal(cypress.tests.length, 1);
  assert.equal(cypress.setup.ready, false);
  assert.equal(discovery.suggested, null);
  assert.match(cypress.setup.reasons.at(-1), /owner-approved qa.start/);
});

test('browser discovery remains available when package-manager setup is ambiguous', async () => {
  const project = await playwrightProject();
  await writeFile(join(project, 'package-lock.json'), '{}');
  const detected = await detectProject(project);
  assert.match(detected.note, /Ambiguous package-manager configuration/);
  assert.equal(detected.setup.length, 0, 'ambiguous install commands remain unset');
  assert.equal(detected.qa.readyPath, '/');
  assert.ok(detected.quality.gates.some(gate => gate.browserQa?.testFile === 'tests/e2e/settings.spec.ts'));
});

test('setup preview is read-only, apply only adds detected gates, and rerun is idempotent', async () => {
  const project = await playwrightProject();
  await git(project, 'init', '-b', 'main');
  await git(project, 'config', 'user.name', 'Test');
  await git(project, 'config', 'user.email', 'test@example.invalid');
  const config = structuredClone(DEFAULT_CONFIG);
  config.checks.final = [['node', '--version']];
  config.limits.maxMinutes = 13;
  config.codex.models.developer = 'owner-model-choice';
  config.quality = { gates: [{ id: 'owner-gate', argv: ['node', '--version'], scope: 'command', stage: 'both', domains: ['core'] }] };
  await mkdir(join(project, '.autodev'));
  const path = join(project, '.autodev', 'config.json');
  const before = JSON.stringify(config, null, 2) + '\n';
  await writeFile(path, before);

  const preview = await planSetup(project);
  assert.equal(preview.changed, true);
  assert.match(preview.diff, /browser-/);
  assert.equal(await readFile(path, 'utf8'), before);
  const applied = await applySetup(project);
  assert.equal(applied.applied, true);
  const after = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(after.limits.maxMinutes, 13);
  assert.equal(after.codex.models.developer, 'owner-model-choice');
  assert.equal(after.checks.final[0][1], '--version');
  assert.ok(after.quality.gates.some(gate => gate.id === 'owner-gate'));
  assert.ok(after.quality.gates.some(gate => gate.browserQa?.testFile === 'tests/e2e/settings.spec.ts'));
  assert.equal(configuredBrowserCoverage(after).configured, true);
  assert.equal((await planSetup(project)).changed, false);
});

test('setup preserves an existing runtime server and withholds a gate for another detected app', async () => {
  const project = await playwrightProject();
  await git(project, 'init', '-b', 'main');
  const config = structuredClone(DEFAULT_CONFIG);
  config.checks.final = [['node', '--version']];
  config.qa = { start: ['node', 'different-app.mjs'], readyPath: '/health', readyTimeoutSeconds: 10 };
  await mkdir(join(project, '.autodev'));
  const path = join(project, '.autodev', 'config.json');
  const before = JSON.stringify(config, null, 2) + '\n';
  await writeFile(path, before);

  const preview = await planSetup(project);
  assert.equal(preview.changed, false);
  assert.deepEqual(preview.additions, []);
  assert.match(preview.reasons.join(' '), /withheld to avoid testing the wrong application/);
  assert.equal(await readFile(path, 'utf8'), before);
});

test('small UI task selects only its relevant browser spec at Targeted without a Full run', async () => {
  const project = await playwrightProject();
  const discovery = await discoverBrowserQA(project);
  const second = { ...discovery.suggested.gates[0], id: 'browser-campaign', argv: [...discovery.suggested.gates[0].argv.slice(0, 2), 'tests/e2e/campaign.spec.ts'], browserQa: { ...discovery.suggested.gates[0].browserQa, testFile: 'tests/e2e/campaign.spec.ts', routes: ['/campaign'] } };
  const config = { ...structuredClone(DEFAULT_CONFIG), verification: { mode: 'adaptive' }, checks: { task: [], final: [['node', '--version']] }, qa: discovery.suggested.qa, quality: { gates: [...discovery.suggested.gates, second] } };
  const paths = ['src/pages/SettingsPage.vue'];
  const domains = classify([], paths);
  const task = { title: 'Adjust settings spacing', kind: 'ui', domains: ['ui'], paths, acceptance: [{ description: 'Desktop and mobile settings remain usable', scope: 'browser' }] };
  const profile = selectVerificationProfile(config, { goal: { title: 'Adjust settings spacing without running the full suite', acceptance: ['Desktop and mobile settings remain usable'] }, tasks: [task], paths, domains });
  assert.equal(profile.selectedProfile, 'targeted');
  const selection = selectGates(config, 'task', paths, domains, { profile: profile.selectedProfile, adaptive: true });
  assert.deepEqual(selection.gates.map(gate => gate.id), [discovery.suggested.gates[0].id]);
  assert.equal(selection.gates[0].profile, 'targeted');
  const unrelated = selectGates(config, 'task', ['src/game/core/physics.ts'], ['core'], { profile: 'targeted', adaptive: true });
  assert.equal(unrelated.gates.length, 0);
});

test('UI task preflight requires approved desktop and mobile gates before any agent call', async () => {
  const project = await mkdtemp(join(root, 'preflight-'));
  await git(project, 'init', '-b', 'main');
  await git(project, 'config', 'user.name', 'Test');
  await git(project, 'config', 'user.email', 'test@example.invalid');
  const config = structuredClone(DEFAULT_CONFIG);
  config.checks.final = [['node', '--version']];
  config.codex.command = ['node', '--version'];
  await mkdir(join(project, '.autodev'));
  await writeFile(join(project, '.autodev', 'config.json'), JSON.stringify(config));
  await writeFile(join(project, '.autodev', 'backlog.json'), JSON.stringify({ version: 1, goals: [] }));
  await writeFile(join(project, 'README.md'), 'project');
  await git(project, 'add', '-A');
  await git(project, 'commit', '-m', 'fixture');
  await assert.rejects(startRun(await openProject(project), 'Adjust the responsive UI on desktop and mobile'), /Browser preflight blocked before agent calls/);
  assert.equal(browserTaskRequired({ title: 'Adjust responsive UI' }), true);
  assert.deepEqual(protectedChanges(['.autodev/config.json'], config), ['.autodev/config.json']);
});
