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
    const before = await second.evaluate((nodeId) => {
      const snapshot = window.__hearthfallDebug?.snapshot();
      return { wood: snapshot?.inventory.wood, gathered: snapshot?.gathered[nodeId] ?? 0 };
    }, node.id);
    if (before.wood === undefined) throw new Error('Missing initial wood inventory.');
    const expected = { wood: before.wood + 1, gathered: before.gathered + 1 };
    await first.locator('[data-action="gather"]').click();
    const readGather = (page: typeof first) => page.evaluate((nodeId) => {
      const snapshot = window.__hearthfallDebug?.snapshot();
      return { wood: snapshot?.inventory.wood, gathered: snapshot?.gathered[nodeId] };
    }, node.id);
    await expect.poll(() => readGather(first)).toEqual(expected);
    await expect.poll(() => readGather(second)).toEqual(expected);
    await expect.poll(() => first.evaluate(() => window.__hearthfallDebug?.remoteAvatarCount())).toBe(1);
    await expect.poll(() => first.evaluate(() => window.__hearthfallDebug?.remoteAvatarModelCount())).toBe(1);

    await second.locator('#shard-button').click();
    await expect(first.locator('#peer-status')).toContainText('1/8', { timeout: 60_000 });
    await expect.poll(() => first.evaluate(() => window.__hearthfallDebug?.remoteAvatarCount())).toBe(0);
    await expect.poll(() => first.evaluate(() => window.__hearthfallDebug?.remoteAvatarModelCount())).toBe(0);
  } finally {
    await firstContext.close();
    await secondContext.close();
  }
});

test('three browser contexts converge through host promotion and departure', async ({ browser }) => {
  test.setTimeout(180_000);
  const contexts = await Promise.all([browser.newContext(), browser.newContext(), browser.newContext()]);
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const room = `QA${Date.now().toString().slice(-8)}`;
  try {
    for (const page of pages) {
      await page.goto(baseUrl.href);
      await expect(page.locator('body')).toHaveClass(/\bready\b/);
      await page.locator('#room-code').fill(room);
    }
    for (const page of pages) {
      await page.locator('#shard-button').click();
      await expect(page.locator('#shard-button')).toHaveText('LEAVE', { timeout: 60_000 });
    }
    for (const page of pages) {
      await expect(page.locator('#peer-status')).toContainText('3/8', { timeout: 60_000 });
    }
    await expect.poll(async () => new Set(await Promise.all(
      pages.map((page) => page.evaluate(() => window.__hearthfallDebug?.hostId())),
    )).size).toBe(1);
    await expect.poll(async () => (await Promise.all(
      pages.map((page) => page.evaluate(() => window.__hearthfallDebug?.isHost())),
    )).filter(Boolean).length).toBe(1);
    const hostIndex = await Promise.all(pages.map((page) => page.evaluate(() => window.__hearthfallDebug?.isHost())))
      .then((values) => values.findIndex(Boolean));
    expect(hostIndex).toBeGreaterThanOrEqual(0);
    const host = pages[hostIndex];
    if (!host) throw new Error('No elected host available for gathering.');

    const gatherer = pages.find((_, index) => index !== hostIndex);
    if (!gatherer) throw new Error('No non-host browser context available for gathering.');
    const node = await gatherer.evaluate(() => window.__hearthfallDebug?.resourceNodes().find((candidate) => candidate.kind === 'wood'));
    if (!node) throw new Error('No wood resource node available for multiplayer gathering.');
    await gatherer.evaluate((target) => window.__hearthfallDebug?.moveTo(target), node);
    await gatherer.waitForTimeout(500);
    const before = await host.evaluate((nodeId) => {
      const snapshot = window.__hearthfallDebug?.snapshot();
      return { wood: snapshot?.inventory.wood, gathered: snapshot?.gathered[nodeId] ?? 0 };
    }, node.id);
    if (before.wood === undefined) throw new Error('Missing initial wood inventory.');
    const expected = { wood: before.wood + 1, gathered: before.gathered + 1 };
    await gatherer.locator('[data-action="gather"]').click();
    for (const [index, page] of pages.entries()) {
      await expect.poll(() => page.evaluate((nodeId) => {
        const snapshot = window.__hearthfallDebug?.snapshot();
        return { wood: snapshot?.inventory.wood, gathered: snapshot?.gathered[nodeId] };
      }, node.id), `peer ${index}`).toEqual(expected);
    }

    await host.locator('#shard-button').click();
    const remaining = pages.filter((_, index) => index !== hostIndex);
    for (const page of remaining) {
      await expect(page.locator('#peer-status')).toContainText('2/8', { timeout: 60_000 });
    }
    await expect.poll(async () => new Set(await Promise.all(
      remaining.map((page) => page.evaluate(() => window.__hearthfallDebug?.hostId())),
    )).size).toBe(1);
    await expect.poll(async () => (await Promise.all(
      remaining.map((page) => page.evaluate(() => window.__hearthfallDebug?.isHost())),
    )).filter(Boolean).length).toBe(1);
    const [firstRemaining, secondRemaining] = remaining;
    if (!firstRemaining || !secondRemaining) throw new Error('Missing remaining browser contexts.');
    const sharedState = await firstRemaining.evaluate(() => {
      const snapshot = window.__hearthfallDebug?.snapshot();
      return { wood: snapshot?.inventory.wood, gathered: snapshot?.gathered };
    });
    await expect.poll(() => secondRemaining.evaluate(() => {
      const snapshot = window.__hearthfallDebug?.snapshot();
      return { wood: snapshot?.inventory.wood, gathered: snapshot?.gathered };
    })).toEqual(sharedState);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
