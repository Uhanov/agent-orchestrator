import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';

const required = process.env.AUTODEV_BROWSER_QA_SPEC;
if (!required) throw new Error('Missing internal browser QA descriptor.');
const spec = JSON.parse(required);
const requireFromProject = createRequire(resolve(process.cwd(), 'package.json'));
let playwright;
for (const name of ['playwright', '@playwright/test']) {
  try { playwright = requireFromProject(name); break; }
  catch { /* an existing project dependency may export through either package */ }
}
if (!playwright) throw new Error('Playwright API is not installed in the task environment; no browser was installed automatically.');

const summary = { tool: 'playwright', viewports: [], screenshots: [], errors: [], overflows: [], visualReview: 'not-performed' };
const artifactDirectory = process.env.AUTODEV_QA_ARTIFACT_DIR;
if (!artifactDirectory || !process.env.AUTODEV_BASE_URL) throw new Error('Runtime QA did not provide its loopback URL and artifact directory.');
await mkdir(artifactDirectory, { recursive: true, mode: 0o700 });

for (const [projectIndex, project] of spec.projects.entries()) {
  const browserType = playwright[project.browserName];
  if (!browserType) {
    summary.errors.push(`${project.name}: Playwright browser engine ${project.browserName} is unavailable.`);
    continue;
  }
  const device = project.device ? playwright.devices?.[project.device] : undefined;
  const viewport = project.viewport || device?.viewport;
  if (!viewport) {
    summary.errors.push(`${project.name}: configured viewport/device dimensions are unavailable.`);
    continue;
  }
  summary.viewports.push({ name: project.name, type: project.type, width: viewport.width, height: viewport.height });
  let browser;
  try {
    browser = await browserType.launch({ headless: true });
    for (const [routeIndex, route] of spec.routes.entries()) {
      const context = await browser.newContext({ ...(device || {}), viewport, isMobile: project.type === 'mobile' ? (device?.isMobile ?? true) : false });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => { if (errors.length < 20) errors.push(`page: ${error.message}`); });
      page.on('console', message => { if (message.type() === 'error' && errors.length < 20) errors.push(`console: ${message.text()}`); });
      const url = new URL(route, process.env.AUTODEV_BASE_URL).href;
      try {
        const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20_000 });
        if (!response || response.status() >= 400) errors.push(`navigation returned HTTP ${response?.status() ?? 'no response'}: ${route}`);
        await page.evaluate(() => Promise.race([document.fonts?.ready || Promise.resolve(), new Promise(resolve => setTimeout(resolve, 1500))]));
        const overflow = await page.evaluate(() => ({
          viewport: window.innerWidth,
          document: document.documentElement.scrollWidth,
          body: document.body?.scrollWidth || 0,
          horizontal: Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth || 0) > window.innerWidth + 1
        }));
        if (overflow.horizontal) summary.overflows.push({ project: project.name, route, ...overflow });
        const name = `${project.type}-${projectIndex + 1}-${routeIndex + 1}.png`;
        const path = join(artifactDirectory, name);
        await page.screenshot({ path, fullPage: true, animations: 'disabled' });
        summary.screenshots.push({ name, path, project: project.name, route });
        for (const error of errors) summary.errors.push(`${project.name} ${route}: ${error}`);
      } catch (error) {
        summary.errors.push(`${project.name} ${route}: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        await context.close();
      }
    }
  } catch (error) {
    summary.errors.push(`${project.name}: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await browser?.close().catch(() => {});
  }
}

process.stdout.write(JSON.stringify(summary) + '\n');
if (summary.errors.length || summary.overflows.length || !summary.screenshots.length) process.exitCode = 1;
