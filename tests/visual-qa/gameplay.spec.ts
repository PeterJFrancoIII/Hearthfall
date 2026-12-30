import { expect, test, type Page } from '@playwright/test';
import type { BuildingType, ResourceId, ResourceNode, WorldState } from '../../packages/core-engine/src/types';

const baseUrl = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:5173');
baseUrl.searchParams.set('debug', '1');
const url = baseUrl.href;

async function openGame(page: Page): Promise<void> {
  await page.goto(url);
  await expect(page.locator('body')).toHaveClass(/\bready\b/);
  await expect(page.locator('#game-canvas')).toHaveAttribute('data-first-frame-rendered', 'true');
}

async function snapshot(page: Page): Promise<WorldState> {
  const value = await page.evaluate(() => window.__hearthfallDebug?.snapshot());
  if (!value) throw new Error('Hearthfall debug API is unavailable.');
  return value;
}

async function moveTo(page: Page, position: { x: number; z: number }): Promise<void> {
  await page.evaluate((target) => window.__hearthfallDebug?.moveTo(target), position);
}

async function gatherAll(page: Page, node: ResourceNode): Promise<void> {
  await moveTo(page, node);
  for (let press = 0; press < node.amount; press += 1) await page.keyboard.press('e');
  expect((await snapshot(page)).gathered[node.id]).toBe(node.amount);
}

test('gathers wood, stone, and shard nodes through the browser controls', async ({ page }) => {
  await openGame(page);
  const nodes = await page.evaluate(() => window.__hearthfallDebug?.resourceNodes() ?? []);
  for (const kind of ['wood', 'stone', 'shard'] as const satisfies ResourceId[]) {
    const node = nodes.find((candidate) => candidate.kind === kind);
    if (!node) throw new Error(`No ${kind} node available.`);
    await moveTo(page, node);
    const before = await snapshot(page);
    await page.keyboard.press('e');
    const after = await snapshot(page);
    expect(after.inventory[kind]).toBe(before.inventory[kind] + 1);
    expect(after.gathered[node.id]).toBe(1);
  }
});

test('crafted tools extend gathering reach through the browser controls', async ({ page }) => {
  await openGame(page);
  const node = await page.evaluate(() => window.__hearthfallDebug?.resourceNodes().find((candidate) => candidate.kind === 'wood'));
  if (!node) throw new Error('No wood node available for gathering reach test.');
  await moveTo(page, { x: node.x - 3.5, z: node.z });
  await page.keyboard.press('e');
  expect((await snapshot(page)).gathered[node.id]).toBeUndefined();
  await page.keyboard.press('c');
  await page.locator('[data-item="axe"]').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('e');
  expect((await snapshot(page)).gathered[node.id]).toBe(2);
});

test('crafts a Wayfarer Kit and boosts walking and running movement', async ({ page }) => {
  await openGame(page);
  await moveTo(page, { x: 0, z: 0 });
  await page.keyboard.press('c');
  await page.locator('[data-item="wayfarer"]').click();
  await page.keyboard.press('Escape');
  expect((await snapshot(page)).inventory.items.wayfarer).toBe(1);

  const movement = await page.evaluate(async () => {
    const mainSource = await (await fetch('/src/main.ts')).text();
    const match = mainSource.match(/import \{ game \} from "([^"]*game-store\.ts[^"]*)"/);
    const modulePath = match?.[1];
    if (!modulePath) throw new Error('Unable to locate the live game store module.');
    const module = await import(/* @vite-ignore */ modulePath);
    const measure = (run: boolean): number => {
      const start = { ...module.game.world.player };
      module.game.move(1, 0, 1 / 60, run);
      const distance = Math.hypot(module.game.world.player.x - start.x, module.game.world.player.z - start.z);
      module.game.world.player.x = start.x;
      module.game.world.player.z = start.z;
      module.game.physics?.setPosition(start);
      return distance;
    };
    return {
      walking: measure(false),
      running: measure(true),
    };
  });
  expect(movement.walking).toBeCloseTo(5.625 / 60, 3);
  expect(movement.running).toBeCloseTo(10 / 60, 3);
});

test('regrows an exhausted resource node in the browser', async ({ page }) => {
  await openGame(page);
  const node = await page.evaluate(() => window.__hearthfallDebug?.resourceNodes()[0]);
  if (!node) throw new Error('No resource node available for regrowth test.');
  await moveTo(page, node);
  for (let press = 0; press < node.amount; press += 1) await page.keyboard.press('e');
  expect((await snapshot(page)).gathered[node.id]).toBe(node.amount);
  expect(await page.evaluate((id) => window.__hearthfallDebug?.regrow(id), node.id)).toBe(true);
  await expect.poll(() => page.evaluate((id) => window.__hearthfallDebug?.snapshot().gathered[id], node.id)).toBeUndefined();
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/\bready\b/);
  expect((await snapshot(page)).gathered[node.id]).toBeUndefined();
});

test('places and persists every building primitive', async ({ page }) => {
  await openGame(page);
  const nodes = await page.evaluate(() => window.__hearthfallDebug?.resourceNodes() ?? []);
  const resourceNodes = [
    ...nodes.filter((node) => node.kind === 'wood').slice(0, 5),
    ...nodes.filter((node) => node.kind === 'stone').slice(0, 5),
    ...nodes.filter((node) => node.kind === 'shard').slice(0, 1),
  ];
  for (const node of resourceNodes) await gatherAll(page, node);

  const types: BuildingType[] = ['floor', 'wall', 'doorway', 'roof', 'pillar', 'stair', 'hearth', 'watch-turret'];
  const positions = [
    { x: 4, z: 4 }, { x: 6, z: 4 }, { x: 8, z: 4 }, { x: 10, z: 4 },
    { x: 4, z: 6 }, { x: 6, z: 6 }, { x: 8, z: 6 }, { x: 10, z: 6 },
  ];
  for (const [index, type] of types.entries()) {
    await moveTo(page, positions[index] ?? { x: 4, z: 4 });
    await page.keyboard.press('b');
    await page.locator(`[data-building="${type}"]`).click();
    await page.locator('#place-building').click();
  }
  const beforeReload = await snapshot(page);
  expect(beforeReload.structures).toHaveLength(9);
  for (const type of types) expect(beforeReload.structures.some((structure) => structure.typeId === type)).toBe(true);
  await page.evaluate(() => window.__hearthfallDebug?.persist());
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/\bready\b/);
  const afterReload = await snapshot(page);
  expect(afterReload.structures.map((structure) => structure.typeId).sort()).toEqual(beforeReload.structures.map((structure) => structure.typeId).sort());
});

test('persists hearth ward decay only around the hearth', async ({ page }) => {
  await openGame(page);
  const result = await page.evaluate(async () => {
    const mainSource = await (await fetch('/src/main.ts')).text();
    const match = mainSource.match(/import \{ game \} from "([^"]*game-store\.ts[^"]*)"/);
    const modulePath = match?.[1];
    if (!modulePath) throw new Error('Unable to locate the live game store module.');
    const { game } = await import(/* @vite-ignore */ modulePath) as typeof import('../../src/game-store');
    const template = game.world.structures[0];
    if (!template) throw new Error('The Hearth Core is missing.');
    const nowEpochHr = Math.floor(Date.now() / 3_600_000);
    const oldStructure = { ...template, lastMaintainedEpochHr: nowEpochHr - 30 * 24 };
    game.world.structures.push(
      { ...oldStructure, id: 'browser-near-wall', typeId: 'wall' as const, x: 4, z: 0 },
      { ...oldStructure, id: 'browser-far-wall', typeId: 'wall' as const, x: 20, z: 0 },
    );
    game.world.inventory.items.ward = 1;
    await game.persist();
    return {
      structures: game.world.structures.map((structure) => structure.id),
      vault: game.world.vault.map((entry) => entry.id),
    };
  });
  expect(result.structures).toContain('browser-near-wall');
  expect(result.structures).not.toContain('browser-far-wall');
  expect(result.vault).toContain('browser-far-wall');

  await page.reload();
  await expect(page.locator('body')).toHaveClass(/\bready\b/);
  const restored = await snapshot(page);
  expect(restored.structures.map((structure) => structure.id)).toContain('browser-near-wall');
  expect(restored.structures.map((structure) => structure.id)).not.toContain('browser-far-wall');
  expect(restored.vault.map((entry) => entry.id)).toContain('browser-far-wall');
});

test('persists a crafted-gear boss victory', async ({ page }) => {
  await openGame(page);
  await page.keyboard.press('c');
  await page.locator('[data-item="blade"]').click();
  await page.keyboard.press('Escape');
  await moveTo(page, { x: -18, z: -17 });
  for (let hit = 0; hit < 9; hit += 1) await page.keyboard.press('f');
  await expect.poll(() => page.evaluate(() => window.__hearthfallDebug?.snapshot().boss.defeated)).toBe(true);
  await page.evaluate(() => window.__hearthfallDebug?.persist());
  const beforeReload = await snapshot(page);
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/\bready\b/);
  const afterReload = await snapshot(page);
  expect(afterReload.boss).toEqual(beforeReload.boss);
  await expect(page.locator('#boss-status')).toHaveText('Defeated · the ruins are quiet');
});

test('a placed Watch Turret defeats the Mist Warden in normal play', async ({ page }) => {
  test.setTimeout(90_000);
  await openGame(page);
  await page.keyboard.press('b');
  await page.locator('[data-building="watch-turret"]').click();
  await page.locator('#place-building').click();
  expect((await snapshot(page)).structures.some((structure) => structure.typeId === 'watch-turret')).toBe(true);
  await moveTo(page, { x: -18, z: -17 });
  await expect.poll(() => page.evaluate(() => window.__hearthfallDebug?.snapshot().boss.defeated), { timeout: 60_000 }).toBe(true);
  await page.evaluate(() => window.__hearthfallDebug?.persist());
  const beforeReload = await snapshot(page);
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/\bready\b/);
  const afterReload = await snapshot(page);
  expect(afterReload.boss.defeated).toBe(true);
  expect(afterReload.structures).toEqual(beforeReload.structures);
});

test('persists a three-parry boss victory', async ({ page }) => {
  await openGame(page);
  await moveTo(page, { x: -18, z: -17 });
  for (let parry = 0; parry < 3; parry += 1) {
    await page.waitForFunction(() => {
      const combat = window.__hearthfallDebug?.combat();
      if (combat?.phase !== 'telegraph' || combat.telegraphRemaining > 0.3) return false;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));
      return true;
    });
    await expect.poll(() => page.evaluate(() => window.__hearthfallDebug?.snapshot().boss.parries)).toBe(parry + 1);
  }
  await expect.poll(() => page.evaluate(() => window.__hearthfallDebug?.snapshot().boss.defeated)).toBe(true);
  await page.evaluate(() => window.__hearthfallDebug?.persist());
  const beforeReload = await snapshot(page);
  expect(beforeReload.boss.parries).toBe(3);
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/\bready\b/);
  expect((await snapshot(page)).boss).toEqual(beforeReload.boss);
});

test('submits, votes for, and reloads a sanitized Wish Forge proposal', async ({ page }) => {
  await openGame(page);
  await page.keyboard.press('v');
  await expect(page.locator('#submit-wish')).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__hearthfallDebug?.advancePlaytime(15 * 60));
  await page.evaluate(() => window.__hearthfallDebug?.persist());
  await page.keyboard.press('v');
  await page.locator('#wish-input').fill('I wish for a timed parry combat mechanic. <!-- private --> https://example.com');
  await page.locator('#submit-wish').click();
  const proposal = page.locator('.proposal').first();
  await expect(proposal).toContainText('Timed parry');
  expect(await proposal.textContent()).not.toContain('private');
  expect(await proposal.textContent()).not.toContain('example.com');
  const vote = page.locator('[data-vote]').first();
  await vote.click();
  await expect(proposal).toContainText('1 votes');
  await page.evaluate(() => window.__hearthfallDebug?.persist());
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/\bready\b/);
  await page.keyboard.press('v');
  await expect(page.locator('.proposal').first()).toContainText('1 votes');
});
