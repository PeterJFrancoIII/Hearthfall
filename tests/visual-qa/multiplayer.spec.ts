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

test('a placed Watch Turret defeats the Mist Warden through host-authoritative multiplayer', async ({ browser }) => {
  test.setTimeout(180_000);
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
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
      await expect(page.locator('#peer-status')).toContainText('2/8', { timeout: 60_000 });
    }
    await expect.poll(async () => (await Promise.all(
      pages.map((page) => page.evaluate(() => window.__hearthfallDebug?.isHost())),
    )).filter(Boolean).length).toBe(1);
    const hostFlags = await Promise.all(pages.map((page) => page.evaluate(() => window.__hearthfallDebug?.isHost())));
    expect(hostFlags.filter(Boolean)).toHaveLength(1);
    const hostIndex = hostFlags.findIndex(Boolean);
    const host = pages[hostIndex];
    const guest = pages[hostIndex === 0 ? 1 : 0];
    if (!host || !guest) throw new Error('No elected host and guest available for turret combat.');

    await guest.locator('[data-action="build"]').click();
    await guest.locator('[data-building="watch-turret"]').dispatchEvent('click');
    await guest.locator('#place-building').dispatchEvent('click');
    const readCombat = (page: typeof host) => page.evaluate(() => {
      const snapshot = window.__hearthfallDebug?.snapshot();
      return {
        boss: snapshot?.boss,
        turrets: snapshot?.structures.filter((structure) => structure.typeId === 'watch-turret' && structure.hp > 0).length,
      };
    });
    await expect.poll(() => readCombat(host)).toMatchObject({ turrets: 1 });
    await expect.poll(() => readCombat(guest)).toMatchObject({ turrets: 1 });

    await guest.evaluate(() => window.__hearthfallDebug?.moveTo({ x: -18, z: -17 }));
    await guest.waitForTimeout(500);
    await host.evaluate(() => window.__hearthfallDebug?.moveTo({ x: -18, z: -17 }));

    for (let hit = 0; hit < 18; hit += 1) await guest.locator('[data-action="attack"]').click();
    for (const page of pages) {
      await expect.poll(() => page.evaluate(() => {
        const snapshot = window.__hearthfallDebug?.snapshot();
        return { boss: snapshot?.boss, turrets: snapshot?.structures.filter((structure) => structure.typeId === 'watch-turret' && structure.hp > 0).length };
      }), { timeout: 60_000 }).toEqual({ boss: { defeated: true, health: 0, parries: 0 }, turrets: 1 });
    }
    expect(await host.evaluate(() => window.__hearthfallDebug?.isHost())).toBe(true);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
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

test('a guest leaving and rejoining preserves shared state with one elected host', async ({ browser }) => {
  test.setTimeout(180_000);
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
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
      await expect(page.locator('#peer-status')).toContainText('2/8', { timeout: 60_000 });
    }
    await expect.poll(async () => {
      const hostIds = await Promise.all(pages.map((page) => page.evaluate(() => window.__hearthfallDebug?.hostId())));
      const hostFlags = await Promise.all(pages.map((page) => page.evaluate(() => window.__hearthfallDebug?.isHost())));
      return new Set(hostIds).size === 1 && hostFlags.filter(Boolean).length === 1;
    }).toBe(true);
    const hostFlags = await Promise.all(pages.map((page) => page.evaluate(() => window.__hearthfallDebug?.isHost())));
    const hostIndex = hostFlags.findIndex(Boolean);
    const host = pages[hostIndex];
    const guest = pages[hostIndex === 0 ? 1 : 0];
    if (!host || !guest) throw new Error('No elected host and guest available for shard rejoin.');

    const node = await guest.evaluate(() => window.__hearthfallDebug?.resourceNodes().find((candidate) => candidate.kind === 'wood'));
    if (!node) throw new Error('No wood resource node available for shard rejoin.');
    await guest.evaluate((target) => window.__hearthfallDebug?.moveTo(target), node);
    await expect.poll(() => host.evaluate(() => window.__hearthfallDebug?.remoteAvatarCount())).toBe(1);
    const before = await host.evaluate((nodeId) => {
      const snapshot = window.__hearthfallDebug?.snapshot();
      return { wood: snapshot?.inventory.wood, gathered: snapshot?.gathered[nodeId] ?? 0 };
    }, node.id);
    if (before.wood === undefined) throw new Error('Missing initial wood inventory.');
    const expected = { wood: before.wood + 1, gathered: before.gathered + 1 };
    await guest.locator('[data-action="gather"]').click();
    const readGather = (page: typeof host) => page.evaluate((nodeId) => {
      const snapshot = window.__hearthfallDebug?.snapshot();
      return { wood: snapshot?.inventory.wood, gathered: snapshot?.gathered[nodeId] };
    }, node.id);
    for (const page of pages) await expect.poll(() => readGather(page)).toEqual(expected);

    const readSharedState = (page: typeof host) => page.evaluate(() => {
      const snapshot = window.__hearthfallDebug?.snapshot();
      if (!snapshot) throw new Error('Missing shared world state.');
      return {
        inventory: snapshot.inventory,
        structures: snapshot.structures,
        vault: snapshot.vault,
        boss: snapshot.boss,
        gathered: snapshot.gathered,
        resourceRegrowth: snapshot.resourceRegrowth,
      };
    });
    const sharedState = await readSharedState(host);
    await expect.poll(() => readSharedState(guest)).toEqual(sharedState);

    await guest.locator('#shard-button').click();
    await expect(guest.locator('#shard-button')).toHaveText('HOST / JOIN');
    await expect(host.locator('#peer-status')).toContainText('1/8', { timeout: 60_000 });
    await guest.locator('#room-code').fill(room);
    await guest.locator('#shard-button').click();
    await expect(guest.locator('#shard-button')).toHaveText('LEAVE', { timeout: 60_000 });

    for (const page of pages) {
      await expect(page.locator('#peer-status')).toContainText('2/8', { timeout: 60_000 });
    }
    await expect.poll(async () => {
      const hostIds = await Promise.all(pages.map((page) => page.evaluate(() => window.__hearthfallDebug?.hostId())));
      const hostFlags = await Promise.all(pages.map((page) => page.evaluate(() => window.__hearthfallDebug?.isHost())));
      return new Set(hostIds).size === 1 && hostFlags.filter(Boolean).length === 1;
    }).toBe(true);
    await expect.poll(() => readSharedState(host)).toEqual(sharedState);
    await expect.poll(() => readSharedState(guest)).toEqual(sharedState);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
