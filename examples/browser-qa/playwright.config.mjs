// Copy into your target project and adapt its existing Playwright setup.
// Requires that project to already own @playwright/test and installed browsers.
import { defineConfig } from '@playwright/test';

const baseURL = process.env.AUTODEV_BASE_URL;
const artifacts = process.env.AUTODEV_QA_ARTIFACT_DIR;
if (!baseURL || !artifacts) throw new Error('Run using an orchestrator runtime gate');
export default defineConfig({
  testDir: '.',
  testMatch: '**/*.qa.spec.mjs',
  outputDir: artifacts,
  workers: 1,
  retries: 0,
  use: { baseURL, trace: 'retain-on-failure', video: 'retain-on-failure' }
});
