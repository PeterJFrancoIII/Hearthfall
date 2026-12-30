import { expect, test } from '@playwright/test';

const baseUrl = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:5173');
baseUrl.searchParams.set('debug', '1');
const url = baseUrl.href;
const modelNames = ['wayfarer', 'mist-warden', 'hearth-core', 'watch-turret', 'wayfarer-ally'];

test('renders generated models and persists a built world', async ({ page }) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  const loadedModels = new Set<string>();

  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (response) => {
    const match = /\/models\/([\w-]+)\.glb$/.exec(new URL(response.url()).pathname);
    if (match?.[1] && response.ok()) loadedModels.add(match[1]);
  });
  await page.goto(url);
  await expect(page.locator('body')).toHaveClass(/\bready\b/);
  await expect(page.locator('#game-canvas')).toHaveAttribute('data-first-frame-rendered', 'true');
  await expect.poll(() => [...loadedModels]).toEqual(expect.arrayContaining(modelNames));
  await expect.poll(() => page.evaluate(() => window.__hearthfallDebug?.player().activePlaySeconds ?? 0)).toBeGreaterThan(0);
  const bounds = await page.evaluate(() => window.__hearthfallDebug?.modelBounds());
  console.log('Model bounds:', JSON.stringify(bounds));
  for (const dimension of bounds?.wayfarer ?? []) {
    expect(dimension).toBeGreaterThan(0.1);
  }
  const playSeconds = await page.evaluate(() => window.__hearthfallDebug?.player().activePlaySeconds ?? 0);
  await page.evaluate((seconds) => window.__hearthfallDebug?.advancePlaytime(seconds), 59 - playSeconds);
  await expect(page.locator('#playtime')).toHaveText('00:00 ACTIVE');
  await expect(page.locator('#playtime')).toHaveText('00:01 ACTIVE', { timeout: 5000 });
  await page.screenshot({ path: 'tests/visual-qa/desktop-smoke.png' });

  const initialPosition = await page.evaluate(() => window.__hearthfallDebug.player());
  await page.keyboard.down('d');
  await page.waitForTimeout(300);
  await page.keyboard.up('d');
  await expect.poll(() => page.evaluate(() => window.__hearthfallDebug.player().x)).toBeGreaterThan(initialPosition.x);

  const nearestNode = await page.evaluate(() => window.__hearthfallDebug.nearestNode());
  if (!nearestNode) throw new Error('No resource node available for gathering test.');
  await page.evaluate((node) => window.__hearthfallDebug.moveTo(node), nearestNode);
  const resource = nearestNode.kind;
  const before = await page.locator(`#${resource}-value`).textContent();
  await page.keyboard.press('e');
  await expect(page.locator(`#${resource}-value`)).not.toHaveText(before ?? '');
  await page.keyboard.press('c');
  await page.locator('[data-item="axe"]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#wood-value')).not.toHaveText(before ?? '');

  await page.keyboard.press('b');
  await page.locator('[data-building="wall"]').click();
  await page.locator('#place-building').click();
  await expect(page.locator('#objective-title')).toHaveText('The Mist Warden stirs');
  await page.evaluate(() => window.__hearthfallDebug?.persist());
  const beforeReload = await page.evaluate(() => window.__hearthfallDebug?.snapshot());
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/\bready\b/);
  await expect(page.locator('#objective-title')).toHaveText('The Mist Warden stirs');
  const afterReload = await page.evaluate(() => window.__hearthfallDebug?.snapshot());
  expect(afterReload?.inventory).toEqual(beforeReload?.inventory);
  expect(afterReload?.structures).toEqual(beforeReload?.structures);
  expect(afterReload?.gathered).toEqual(beforeReload?.gathered);
  expect(errors).toEqual([]);
});

test('renders on a mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await expect(page.locator('#game-canvas')).toHaveAttribute('data-first-frame-rendered', 'true');
  await expect(page.locator('[data-touch="up"]')).toBeVisible();
  await page.screenshot({ path: 'tests/visual-qa/mobile-smoke.png' });
});
