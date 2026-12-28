import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

const ignored = new Set(['.git', '.autodev', 'node_modules', 'dist', 'build', 'coverage', 'target', '.next', '.nuxt', 'vendor']);
const testFilePattern = /(?:\.spec|\.test|\.cy)\.(?:[cm]?[jt]sx?)$/i;

async function walk(root, directory = root, files = [], depth = 0, budget = { entries: 0, truncated: false }) {
  if (depth > 12) { budget.truncated = true; return files; }
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); }
  catch { return files; }
  for (const entry of entries) {
    if (budget.truncated) break;
    if (++budget.entries > 20_000 || files.length > 1000) { budget.truncated = true; break; }
    if (entry.isDirectory() && !ignored.has(entry.name)) await walk(root, join(directory, entry.name), files, depth + 1, budget);
    else if (entry.isFile() && testFilePattern.test(entry.name)) files.push(relative(root, join(directory, entry.name)).split(sep).join('/'));
  }
  return files;
}

function balanced(source, start, open, close) {
  if (source[start] !== open) return null;
  let depth = 0, quote = '', escaped = false, lineComment = false, blockComment = false;
  for (let i = start; i < source.length; i++) {
    const char = source[i], next = source[i + 1];
    if (lineComment) { if (char === '\n') lineComment = false; continue; }
    if (blockComment) { if (char === '*' && next === '/') { blockComment = false; i++; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; i++; continue; }
    if (char === '/' && next === '*') { blockComment = true; i++; continue; }
    if (char === '"' || char === "'" || char === '`') { quote = char; continue; }
    if (char === open) depth++;
    else if (char === close && --depth === 0) return source.slice(start + 1, i);
  }
  return null;
}

function propertyValue(source, name, open, close) {
  const expression = new RegExp(`(?:^|[,\\s{])${name}\\s*:\\s*`, 'm');
  const match = expression.exec(source);
  if (!match) return null;
  const start = match.index + match[0].length;
  const index = source.indexOf(open, start);
  if (index < 0 || source.slice(start, index).trim()) return null;
  return balanced(source, index, open, close);
}

function objectItems(source) {
  const items = [];
  let quote = '', escaped = false, lineComment = false, blockComment = false, depth = 0, start = -1;
  for (let i = 0; i < source.length; i++) {
    const char = source[i], next = source[i + 1];
    if (lineComment) { if (char === '\n') lineComment = false; continue; }
    if (blockComment) { if (char === '*' && next === '/') { blockComment = false; i++; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; i++; continue; }
    if (char === '/' && next === '*') { blockComment = true; i++; continue; }
    if (char === '"' || char === "'" || char === '`') { quote = char; continue; }
    if (char === '{') { if (depth++ === 0) start = i; }
    else if (char === '}' && depth > 0 && --depth === 0) items.push(source.slice(start, i + 1));
  }
  return items;
}

function literal(source, name) {
  const match = new RegExp(`(?:^|[,\\s{])${name}\\s*:\\s*(['"])(.*?)\\1`, 'm').exec(source);
  return match?.[2] ?? null;
}

function numberValue(source, name) {
  const match = new RegExp(`(?:^|[,\\s{])${name}\\s*:\\s*(\\d+)`, 'm').exec(source);
  return match ? Number(match[1]) : NaN;
}

function dimensions(source) {
  const block = propertyValue(source, 'viewport', '{', '}');
  const width = numberValue(block || '', 'width');
  const height = numberValue(block || '', 'height');
  return Number.isSafeInteger(width) && width > 0 && Number.isSafeInteger(height) && height > 0 ? { width, height } : null;
}

function projectDescriptors(source) {
  const projects = propertyValue(source, 'projects', '[', ']');
  if (!projects) return [];
  const globalUse = propertyValue(source, 'use', '{', '}') || '';
  const globalDevice = /devices\s*\[\s*(['"])(.*?)\1\s*\]/.exec(globalUse)?.[2] || null;
  return objectItems(projects).flatMap(item => {
    const name = literal(item, 'name');
    if (!name) return [];
    const use = propertyValue(item, 'use', '{', '}') || '';
    const device = /devices\s*\[\s*(['"])(.*?)\1\s*\]/.exec(use)?.[2] || globalDevice;
    const viewport = dimensions(use) || dimensions(globalUse);
    const browserName = literal(use, 'browserName') || literal(globalUse, 'browserName') || (/^(?:iphone|ipad)/i.test(device || '') ? 'webkit' : 'chromium');
    const mobile = /mobile|phone|iphone|ipad|android/i.test(`${name} ${device || ''}`) || (viewport && viewport.width <= 600);
    const desktop = /desktop|chromium|firefox|webkit|large/i.test(name) || (viewport && viewport.width >= 900);
    return [{ name, type: mobile ? 'mobile' : desktop ? 'desktop' : 'unknown', browserName,
      ...(viewport ? { viewport } : {}), ...(device ? { device } : {}) }];
  });
}

function safeArgv(command, url) {
  if (typeof command !== 'string' || /[;&|<>`$]/.test(command)) return { error: 'webServer.command uses shell syntax and cannot be converted to argv safely.' };
  const parts = command.match(/(?:[^\s"']+|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')+/g) || [];
  const argv = parts.map(part => part.length >= 2 && ((part[0] === '"' && part.at(-1) === '"') || (part[0] === "'" && part.at(-1) === "'")) ? part.slice(1, -1) : part);
  if (!argv.length || !url) return { error: 'A literal webServer.command and url are required.' };
  let parsed;
  try { parsed = new URL(url); } catch { return { error: 'webServer.url is not a literal HTTP URL.' }; }
  if (parsed.protocol !== 'http:') return { error: 'Only plain loopback HTTP readiness can be converted safely.' };
  if (!['localhost', '127.0.0.1', '::1'].includes(parsed.hostname)) return { error: 'webServer.url must bind to loopback.' };
  const port = parsed.port || '80';
  let portFound = false;
  const rewritten = argv.map((part, index) => {
    if (part === port && (argv[index - 1] === '--port' || argv[index - 1] === '-p')) { portFound = true; return '{port}'; }
    const pattern = new RegExp(`(^|[^0-9])${port}(?=$|[^0-9])`);
    if (pattern.test(part)) {
      portFound = true;
      return part.replace(pattern, '$1{port}');
    }
    return part;
  });
  if (!portFound) return { error: 'The server command does not expose the port from webServer.url; dynamic-port startup is unconfirmed.' };
  const hostFlag = rewritten.findIndex(part => part === '--host' || part === '-H' || part.startsWith('--host='));
  if (hostFlag < 0) return { error: 'The server command does not explicitly bind to loopback.' };
  if (hostFlag >= 0) {
    if (rewritten[hostFlag].includes('=')) {
      const currentHost = rewritten[hostFlag].slice(rewritten[hostFlag].indexOf('=') + 1);
      if (!['localhost', '127.0.0.1', '0.0.0.0', '::1', '::'].includes(currentHost)) return { error: 'The configured host binding cannot be safely converted to loopback.' };
      rewritten[hostFlag] = '--host={host}';
    }
    else if (rewritten[hostFlag + 1] && ['localhost', '127.0.0.1', '0.0.0.0', '::'].includes(rewritten[hostFlag + 1])) rewritten[hostFlag + 1] = '{host}';
    else return { error: 'The configured host binding cannot be safely converted to loopback.' };
  }
  return { argv: rewritten, readyPath: parsed.pathname || '/' };
}

function routesIn(source) {
  const routes = [];
  const pattern = /(?:page\.goto|cy\.visit|\bvisit)\s*\(\s*(['"])(\/[^'"?#\s]*)\1/g;
  for (const match of source.matchAll(pattern)) if (!routes.includes(match[2])) routes.push(match[2]);
  return routes.slice(0, 4);
}

async function importedSourcePaths(root, testFile) {
  const paths = new Set();
  const queue = [{ file: testFile, depth: 0 }];
  const visited = new Set();
  while (queue.length && paths.size < 32) {
    const current = queue.shift();
    if (visited.has(current.file)) continue;
    visited.add(current.file);
    let source;
    try { source = await readFile(join(root, current.file), 'utf8'); } catch { continue; }
    const pattern = /(?:from\s*|import\s*\(|require\s*\()\s*['"](\.[^'"]+)['"]/g;
    for (const match of source.matchAll(pattern)) {
      const base = resolve(root, dirname(current.file), match[1]);
      const candidates = [base, ...['.ts', '.tsx', '.js', '.jsx', '.vue', '.svelte', '.mjs'].map(ext => base + ext), ...['index.ts', 'index.tsx', 'index.js', 'index.vue'].map(file => join(base, file))];
      for (const candidate of candidates) {
        if (existsSync(candidate)) {
          const path = relative(root, candidate).split(sep).join('/');
          if (!testFilePattern.test(path) && !path.includes('/node_modules/')) {
            paths.add(path);
            if (current.depth < 2 && /\.(?:[cm]?[jt]sx?|vue|svelte)$/i.test(path)) queue.push({ file: path, depth: current.depth + 1 });
          }
          break;
        }
      }
    }
  }
  return [...paths].slice(0, 32);
}

async function configSource(root, files) {
  for (const file of files) {
    try { return { path: file, source: await readFile(join(root, file), 'utf8') }; }
    catch { /* continue with the next conventional config */ }
  }
  return null;
}

export async function discoverBrowserQA(root) {
  const packagePath = join(root, 'package.json');
  let manifest = {};
  try { manifest = JSON.parse(await readFile(packagePath, 'utf8')); } catch { /* non-Node project */ }
  const deps = { ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies };
  const scripts = Object.entries(manifest.scripts || {}).filter(([name, command]) => /(?:e2e|browser|playwright|cypress)/i.test(name+' '+command)).map(([name, command]) => ({ name, command }));
  const scanBudget = { entries: 0, truncated: false };
  const allTests = (await walk(root, root, [], 0, scanBudget)).sort();
  const playwrightConfig = await configSource(root, ['playwright.config.ts', 'playwright.config.mts', 'playwright.config.js', 'playwright.config.mjs', 'playwright.config.cjs']);
  const cypressConfig = await configSource(root, ['cypress.config.ts', 'cypress.config.mts', 'cypress.config.js', 'cypress.config.mjs', 'cypress.config.cjs']);
  const playwrightTests = allTests.filter(file => /(?:^|\/)(?:e2e|browser|playwright)(?:\/|$)/i.test(file) || /\.spec\.[cm]?[jt]sx?$/i.test(file));
  const cypressTests = allTests.filter(file => /\.cy\.[cm]?[jt]sx?$/i.test(file) || /(?:^|\/)cypress\/(?:e2e|integration)\//i.test(file));
  const playwrightDeclared = ['playwright', '@playwright/test', 'playwright-core'].some(name => deps[name]);
  const cypressDeclared = Boolean(deps.cypress);
  const playwrightInstalled = existsSync(join(root, 'node_modules', '.bin', 'playwright'));
  const cypressInstalled = existsSync(join(root, 'node_modules', '.bin', 'cypress'));
  let playwright = { tool: 'playwright', status: playwrightDeclared || playwrightConfig || scripts.some(item => /playwright/i.test(item.command)) ? 'detected' : 'not-detected', declared: playwrightDeclared, installed: playwrightInstalled,
    config: playwrightConfig?.path || null, scripts: scripts.filter(item => /playwright/i.test(item.name+' '+item.command)), tests: playwrightTests, projects: [], setup: { ready: false, reasons: [] }, gates: [], qa: null };
  if (playwrightConfig) {
    playwright.projects = projectDescriptors(playwrightConfig.source);
    const desktop = playwright.projects.filter(project => project.type === 'desktop');
    const mobile = playwright.projects.filter(project => project.type === 'mobile');
    const webServer = propertyValue(playwrightConfig.source, 'webServer', '{', '}');
    const start = safeArgv(literal(webServer || '', 'command'), literal(webServer || '', 'url'));
    const reasons = [];
    if (scanBudget.truncated) reasons.push('Project test scan reached its safety limit; automatic setup is incomplete.');
    if (!playwrightDeclared) reasons.push('Playwright config exists, but no Playwright package is declared.');
    if (!playwrightTests.length) reasons.push('No Playwright spec files were found.');
    if (!desktop.length) reasons.push('No desktop Playwright project with a confirmed viewport was found.');
    if (!mobile.length) reasons.push('No mobile Playwright project with a confirmed viewport or device was found.');
    if ([...desktop, ...mobile].some(project => !project.viewport && !project.device)) reasons.push('At least one desktop/mobile Playwright project has no literal viewport or device descriptor.');
    if (!start.argv) reasons.push(start.error);
    const candidates = [];
    if (!reasons.length) {
      for (const spec of playwrightTests) {
        const source = await readFile(join(root, spec), 'utf8');
        // A filename and a route are not enough: only run a spec that imports
        // Playwright's own test API, so Cypress/Vitest files are never guessed.
        if (!/(?:from\s*|require\s*\()\s*['"](?:@playwright\/test|playwright\/test)['"]/.test(source)) continue;
        const routes = routesIn(source);
        if (!routes.length || routes.length * (desktop.length + mobile.length) > 8) continue;
        const projects = [...desktop, ...mobile].map(({ name, type, browserName, viewport, device }) => ({ name, type, browserName,
          ...(viewport ? { viewport } : {}), ...(device ? { device } : {}) }));
        const artifactNames = projects.flatMap((project, projectIndex) => routes.map((_, routeIndex) => `${project.type}-${projectIndex + 1}-${routeIndex + 1}.png`));
        const sourcePaths = await importedSourcePaths(root, spec);
        candidates.push({ id: `browser-${spec.replace(/[^a-zA-Z0-9_-]/g, '-')}`.slice(0, 90), argv: ['node_modules/.bin/playwright', 'test', spec],
          scope: 'browser', stage: 'both', runtime: true, profile: 'targeted', domains: ['ui'],
          ...(sourcePaths.length ? { paths: sourcePaths } : {}), artifacts: artifactNames,
          browserQa: { tool: 'playwright', configPath: playwrightConfig.path, testFile: spec, projects, routes } });
      }
      if (!candidates.length) reasons.push('Specs were found, but none contained a literal route that can be smoke-checked and screenshotted safely.');
    }
    playwright.setup = { ready: !reasons.length, reasons };
    if (playwright.setup.ready) {
      playwright.qa = { start: start.argv, readyPath: start.readyPath, readyTimeoutSeconds: 30 };
      playwright.gates = candidates;
    }
  } else if (playwrightDeclared || playwrightTests.length || playwright.scripts.length) {
    playwright.setup.reasons.push('Playwright dependency/specs exist, but no conventional Playwright config was found.');
  }
  const cypress = { tool: 'cypress', status: cypressDeclared || cypressConfig || scripts.some(item => /cypress/i.test(item.command)) ? 'detected' : 'not-detected', declared: cypressDeclared, installed: cypressInstalled,
    config: cypressConfig?.path || null, scripts: scripts.filter(item => /cypress/i.test(item.name+' '+item.command)), tests: cypressTests, projects: [], setup: { ready: false, reasons: [] }, gates: [] };
  if (cypressConfig) {
    const use = propertyValue(cypressConfig.source, 'e2e', '{', '}') || cypressConfig.source;
    const width = numberValue(use, 'viewportWidth');
    const height = numberValue(use, 'viewportHeight');
    const baseUrl = literal(use, 'baseUrl');
    if (Number.isSafeInteger(width) && Number.isSafeInteger(height)) cypress.projects.push({ name: 'configured', type: width <= 600 ? 'mobile' : width >= 900 ? 'desktop' : 'unknown', viewport: { width, height } });
    if (!cypressDeclared) cypress.setup.reasons.push('Cypress config exists, but no Cypress package is declared.');
    if (!cypressTests.length) cypress.setup.reasons.push('No Cypress spec files were found.');
    if (!baseUrl) cypress.setup.reasons.push('Cypress baseUrl is not a literal value.');
    if (!cypress.projects.some(project => project.type === 'desktop') || !cypress.projects.some(project => project.type === 'mobile')) cypress.setup.reasons.push('No independent Cypress desktop and mobile viewport configurations were confirmed.');
    if (scanBudget.truncated) cypress.setup.reasons.push('Project test scan reached its safety limit; test inventory is incomplete.');
    cypress.setup.reasons.push('Cypress has no standard project-level webServer contract; an owner-approved qa.start command is required before automatic runtime setup.');
    cypress.baseUrl = baseUrl;
  } else if (cypressDeclared || cypressTests.length || cypress.scripts.length) cypress.setup.reasons.push('Cypress dependency/specs exist, but no conventional Cypress config was found.');
  return { tools: [playwright, cypress].filter(item => item.status !== 'not-detected'), suggested: playwright.setup.ready ? { qa: playwright.qa, gates: playwright.gates } : null };
}

export function browserTaskRequired(goal) {
  const text = [goal?.title, ...(goal?.acceptance || []).map(item => typeof item === 'string' ? item : item?.description || '')].join('\n');
  if ((goal?.acceptance || []).some(item => item && typeof item === 'object' && item.scope === 'browser')) return true;
  return /\b(?:ui|ux|browser|viewport|responsive|layout|screen|page|web|desktop|mobile|visual|css|component|modal|button)\b|(?:интерфейс|браузер|экран|страниц|мобильн|десктоп|верстк|визуал|кнопк|компонент|адаптив|oberfläch|bildschirm|ansicht|webseite)/i.test(text);
}

export function configuredBrowserCoverage(config) {
  const gates = (config?.quality?.gates || []).filter(gate => gate.scope === 'browser' && gate.runtime);
  const taskGates = gates.filter(gate => gate.stage === 'task' || gate.stage === 'both');
  const finalGates = gates.filter(gate => gate.stage === 'final' || gate.stage === 'both');
  const desktop = gates.some(gate => gate.browserQa?.projects?.some(project => project.type === 'desktop'));
  const mobile = gates.some(gate => gate.browserQa?.projects?.some(project => project.type === 'mobile'));
  return { configured: taskGates.length > 0 && finalGates.length > 0 && desktop && mobile, gateCount: gates.length, desktop, mobile,
    task: taskGates.length > 0, final: finalGates.length > 0 };
}
