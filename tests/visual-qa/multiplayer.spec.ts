import { expect, test } from '@playwright/test';

const baseUrl = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:5173');
baseUrl.searchParams.set('debug', '1');

test('two browser contexts connect to a real WebRTC shard', async ({ browser }) => {
  test.setTimeout(120_000);
  const firstContext = await browser.newContext();
  const secondContext = await browser.newContext();
  const first = await firstContext.newPage();
  const second = await secondContext.newPage();
  const room = `QA${Date.now().toString().slice(-8)}`;
  try {
    for (const page of [first, second]) {
      await page.goto(baseUrl.href);
      await expect(page.locator('body')).toHaveClass(/\bready\b/);
      await page.locator('#room-code').fill(room);
    }
    await first.locator('#shard-button').click();
    await expect(first.locator('#shard-button')).toHaveText('LEAVE', { timeout: 60_000 });
    await second.locator('#shard-button').click();
    await expect(second.locator('#shard-button')).toHaveText('LEAVE', { timeout: 60_000 });
    await expect(first.locator('#peer-status')).toContainText('2/8', { timeout: 60_000 });
    await expect(second.locator('#peer-status')).toContainText('2/8', { timeout: 60_000 });

    const node = await first.evaluate(() => window.__hearthfallDebug?.nearestNode());
    if (!node) throw new Error('No resource node available for multiplayer gathering.');
    await first.evaluate((target) => window.__hearthfallDebug?.moveTo(target), node);
    await first.waitForTimeout(500);
    const before = await second.evaluate(() => window.__hearthfallDebug?.snapshot().inventory.wood);
    await first.locator('[data-action="gather"]').click();
    await expect.poll(() => second.evaluate(() => window.__hearthfallDebug?.snapshot().inventory.wood)).not.toBe(before);
    await expect.poll(() => first.evaluate(() => window.__hearthfallDebug?.remoteAvatarCount())).toBe(1);

    await second.locator('#shard-button').click();
    await expect(first.locator('#peer-status')).toContainText('1/8', { timeout: 60_000 });
    await expect.poll(() => first.evaluate(() => window.__hearthfallDebug?.remoteAvatarCount())).toBe(0);
  } finally {
    await firstContext.close();
    await secondContext.close();
  }
});
