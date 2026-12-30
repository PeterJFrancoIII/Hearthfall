import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

const baseUrl = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:5173');
baseUrl.searchParams.set('debug', '1');

async function openPair(browser: Browser): Promise<{ contexts: BrowserContext[]; pages: Page[] }> {
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const room = `QA${Date.now().toString().slice(-8)}`;
  for (const page of pages) {
    await page.goto(baseUrl.href);
    await expect(page.locator('body')).toHaveClass(/\bready\b/);
    await page.locator('#room-code').fill(room);
  }
  return { contexts, pages };
}

async function joinRoom(pages: Page[]): Promise<void> {
  for (const page of pages) {
    await page.locator('#shard-button').click();
    await expect(page.locator('#shard-button')).toHaveText('LEAVE', { timeout: 60_000 });
  }
  for (const page of pages) await expect(page.locator('#peer-status')).toContainText('2/8', { timeout: 60_000 });
}

async function installControl(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const modulePath = '/tests/network-qa/browser-harness.ts';
    const { installBrowserNetworkControl } = await import(/* @vite-ignore */ modulePath);
    await installBrowserNetworkControl();
  });
}

async function electedPages(pages: Page[]): Promise<{ host: Page; guest: Page }> {
  const flags = await Promise.all(pages.map((page) => page.evaluate(() => window.__hearthfallDebug?.isHost())));
  const hostIndex = flags.findIndex(Boolean);
  const host = pages[hostIndex];
  const guest = pages[hostIndex === 0 ? 1 : 0];
  if (!host || !guest) throw new Error('Missing elected host or guest.');
  return { host, guest };
}

test('a dropped action result can be retried with the same action ID', async ({ browser }) => {
  test.setTimeout(180_000);
  const { contexts, pages } = await openPair(browser);
  try {
    await joinRoom(pages);
    const { host, guest } = await electedPages(pages);
    await Promise.all([installControl(host), installControl(guest)]);
    await host.evaluate(() => window.__hearthfallNetworkQA?.dropNextActionResult());
    const node = await guest.evaluate(() => window.__hearthfallDebug?.resourceNodes().find((candidate) => candidate.kind === 'wood'));
    if (!node) throw new Error('No wood node available.');
    await guest.evaluate((target) => window.__hearthfallDebug?.moveTo(target), node);
    const before = await host.evaluate(() => window.__hearthfallDebug?.snapshot().inventory.wood);
    if (before === undefined) throw new Error('Missing initial wood inventory.');
    const expected = before + 1;

    await guest.locator('[data-action="gather"]').click();
    await expect.poll(() => host.evaluate(() => window.__hearthfallDebug?.snapshot().inventory.wood)).toBe(expected);
    await expect.poll(() => guest.evaluate(() => window.__hearthfallNetworkQA?.message()), { timeout: 15_000 })
      .toBe('Shard host did not respond. Action rejected; retry.');
    await guest.evaluate(() => window.__hearthfallNetworkQA?.retryLastAction());
    await expect.poll(() => guest.evaluate(() => window.__hearthfallNetworkQA?.message())).toBe('+1 wood');
    for (const page of [host, guest]) {
      await expect.poll(() => page.evaluate(() => window.__hearthfallDebug?.snapshot().inventory.wood)).toBe(expected);
      await expect.poll(() => page.evaluate((nodeId) => window.__hearthfallDebug?.snapshot().gathered[nodeId], node.id)).toBe(1);
    }
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test('regrows an exhausted node after host promotion in a real browser shard', async ({ browser }) => {
  test.setTimeout(180_000);
  const { contexts, pages } = await openPair(browser);
  try {
    await joinRoom(pages);
    const { host, guest } = await electedPages(pages);
    await installControl(host);
    const node = await guest.evaluate(() => window.__hearthfallDebug?.resourceNodes().find((candidate) => candidate.kind === 'wood'));
    if (!node) throw new Error('No wood node available for regrowth handoff.');
    await host.evaluate(({ nodeId, amount, remainingSeconds }) => {
      window.__hearthfallNetworkQA?.setGathered(nodeId, amount, remainingSeconds);
    }, { nodeId: node.id, amount: node.amount, remainingSeconds: 20 });
    await expect.poll(() => guest.evaluate((nodeId) => window.__hearthfallDebug?.snapshot().gathered[nodeId], node.id), { timeout: 60_000 }).toBe(node.amount);

    await host.locator('#shard-button').click();
    await expect(guest.locator('#peer-status')).toContainText('1/8', { timeout: 60_000 });
    await expect.poll(() => guest.evaluate(() => window.__hearthfallDebug?.isHost())).toBe(true);
    await expect.poll(() => guest.evaluate((nodeId) => window.__hearthfallDebug?.snapshot().gathered[nodeId], node.id), { timeout: 30_000 }).toBeUndefined();

    const before = await guest.evaluate(() => window.__hearthfallDebug?.snapshot().inventory.wood);
    if (before === undefined) throw new Error('Missing wood inventory after regrowth.');
    await guest.evaluate((target) => window.__hearthfallDebug?.moveTo(target), node);
    await guest.locator('[data-action="gather"]').click();
    await expect.poll(() => guest.evaluate(() => window.__hearthfallDebug?.snapshot().inventory.wood)).toBe(before + 1);
    await expect.poll(() => guest.evaluate((nodeId) => window.__hearthfallDebug?.snapshot().gathered[nodeId], node.id)).toBe(1);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test('a delayed snapshot from a departed host cannot roll back promoted state', async ({ browser }) => {
  test.setTimeout(180_000);
  const { contexts, pages } = await openPair(browser);
  try {
    await joinRoom(pages);
    const { host, guest } = await electedPages(pages);
    await Promise.all([installControl(host), installControl(guest)]);
    await host.evaluate(() => window.__hearthfallNetworkQA?.setWood(40));
    await expect.poll(() => guest.evaluate(() => window.__hearthfallDebug?.snapshot().inventory.wood), { timeout: 60_000 }).toBe(40);
    const oldHostId = await host.evaluate(() => window.__hearthfallDebug?.peerId());
    if (!oldHostId) throw new Error('Missing old host ID.');

    await host.locator('#shard-button').click();
    await expect(guest.locator('#peer-status')).toContainText('1/8', { timeout: 60_000 });
    await expect.poll(() => guest.evaluate(() => window.__hearthfallDebug?.isHost())).toBe(true);
    await guest.evaluate((source) => window.__hearthfallNetworkQA?.delayState(source, 3, 1, 1_500), oldHostId);
    await guest.waitForTimeout(2_000);
    expect(await guest.evaluate(() => window.__hearthfallDebug?.snapshot().inventory.wood)).toBe(40);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
