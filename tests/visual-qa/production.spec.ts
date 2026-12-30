import { expect, test } from '@playwright/test';

const baseUrl = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:4173');
baseUrl.searchParams.set('debug', '1');

test('production service worker reloads the game offline', async ({ page, context }) => {
  await page.goto(baseUrl.href);
  await expect(page.locator('body')).toHaveClass(/\bready\b/);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/\bready\b/);
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/\bready\b/);
  await expect(page.locator('#game-canvas')).toHaveAttribute('data-first-frame-rendered', 'true');
  expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
});
