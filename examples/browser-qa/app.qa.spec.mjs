// Example only: replace selectors and assertions with approved user journeys.
import { test, expect } from '@playwright/test';
import { join } from 'node:path';

test('home page is usable', async ({page}) => {
  const pageErrors=[];
  page.on('pageerror',error=>pageErrors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('main')).toBeVisible();
  await page.screenshot({path:join(process.env.AUTODEV_QA_ARTIFACT_DIR,'home.png')});
  expect(pageErrors).toEqual([]);
});
