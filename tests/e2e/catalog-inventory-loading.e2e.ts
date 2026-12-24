import fs from 'node:fs';
import { connectAndWait, expect, test } from './fixtures';

// Identify the real content chunk from the exact production visualizer data;
// do not merely assert a filename convention or skip when it changes.
const inventoryAssets = () => {
  const stats = JSON.parse(fs.readFileSync('dist/.vite/bundle-stats.json', 'utf8')) as {
    nodeMetas: Record<string, { id: string; moduleParts: Record<string, string> }>;
  };
  const assets = Object.values(stats.nodeMetas)
    .filter(module => /\/src\/data\/catalogCapabilities\.json$/.test(module.id))
    .flatMap(module => Object.keys(module.moduleParts).map(path => `/${path}`));
  expect(assets.length).toBeGreaterThan(0);
  return new Set(assets);
};

test('Inspector connects and calls before loading observed catalog inventories; catalog search and profile load them on demand', async ({ page, externalRequests }) => {
  const assets = inventoryAssets();
  const requests: string[] = [];
  page.on('request', request => {
    if (assets.has(new URL(request.url()).pathname)) requests.push(request.url());
  });
  await connectAndWait(page, '2026');
  const lists = page.getByRole('navigation', { name: 'Playground tool lists' });
  await lists.getByRole('option', { name: /get_forecast/ }).click();
  await page.getByLabel(/^city/).fill('Oslo');
  await page.locator('#executeBtn').click();
  await expect(page.getByRole('tabpanel', { name: 'Result' })).toContainText('Light rain');
  expect(requests).toEqual([]);

  await page.locator('#app-sidenav-desktop').getByRole('link', { name: 'Catalog', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Remote MCP server catalog' })).toBeVisible();
  expect(requests.length).toBeGreaterThan(0);
  const search = page.getByRole('searchbox', { name: 'Search servers' });
  await search.fill('resolve-library-id');
  await expect(page).toHaveURL(/\?q=resolve-library-id$/);
  const result = page.locator('.catalog-server-list a.catalog-server-title[href="/servers/context7/"]');
  await expect(result).toBeVisible();
  await result.click();
  await expect(page.getByRole('region', { name: 'Tool inventory' })).toContainText('resolve-library-id');
  await expect(page.locator('#server-structured-data')).toContainText('resolve-library-id');
  await page.goBack();
  await expect(search).toHaveValue('resolve-library-id');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'MCP connection ready' })).toBeVisible();
  await expect(page.getByRole('tabpanel', { name: 'Result' })).toContainText('Light rain');
  expect(externalRequests).toEqual([]);
});

test('direct static server profile retains full evidence and its head until route inventory is ready', async ({ page, externalRequests }) => {
  const assets = inventoryAssets();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let requested = false;
  await page.route(url => assets.has(url.pathname), async route => {
    requested = true;
    await gate;
    await route.continue();
  });
  try {
    await page.goto('/servers/context7/');
    const inventory = page.getByRole('region', { name: 'Tool inventory' });
    await expect(inventory).toContainText('resolve-library-id');
    await expect(page.locator('[data-deferred-mount]')).toBeVisible();
    expect(requested).toBe(false);
    const originalHead = await page.locator('#server-structured-data').textContent();
    await page.keyboard.press('Shift');
    await expect.poll(() => requested).toBe(true);
    await expect(page.locator('[data-deferred-mount]')).toBeVisible();
    await expect(inventory).toContainText('resolve-library-id');
    expect(await page.locator('#server-structured-data').textContent()).toBe(originalHead);
    release();
    await expect(page.locator('[data-deferred-mount]')).toHaveCount(0);
    await expect(inventory).toContainText('resolve-library-id');
    await expect(page.locator('#server-structured-data')).toContainText('resolve-library-id');
    await expect(page.getByRole('heading', { level: 1, name: 'Context7 MCP server', exact: true })).toBeVisible();
    expect(externalRequests).toEqual([]);
  } finally { release(); }
});

test('failed catalog preload preserves static search results on direct filtered URL', async ({ page, externalRequests }) => {
  const assets = inventoryAssets();
  let blocked = 0;
  const warnings: string[] = [];
  page.on('console', message => { if (message.type() === 'warning') warnings.push(message.text()); });
  await page.route(url => assets.has(url.pathname), async route => { blocked += 1; await route.abort(); });
  await page.goto('/catalog?q=resolve-library-id');
  await expect.poll(() => blocked).toBeGreaterThan(0);
  await expect.poll(() => warnings.some(message => message.includes('Could not load the app'))).toBe(true);
  await expect(page.locator('#root > [data-deferred-mount]')).toHaveCount(1);
  await expect(page.getByRole('searchbox', { name: 'Search servers' })).toHaveValue('resolve-library-id');
  // #928's public static index recovers the requested query, not stale rows.
  await expect(page.locator('[data-catalog-mount]')).toHaveAttribute('data-catalog-mount', 'ready');
  await expect(page.locator('.catalog-server-list a.catalog-server-title[href="/servers/context7/"]')).toBeVisible();
  expect(externalRequests).toEqual([]);
});

test('failed profile preload keeps the original static tool inventory', async ({ page, externalRequests }) => {
  const assets = inventoryAssets();
  let blocked = 0;
  const warnings: string[] = [];
  page.on('console', message => { if (message.type() === 'warning') warnings.push(message.text()); });
  await page.route(url => assets.has(url.pathname), async route => { blocked += 1; await route.abort(); });
  await page.goto('/servers/context7/');
  const inventory = page.getByRole('region', { name: 'Tool inventory' });
  await expect(inventory).toContainText('resolve-library-id');
  const original = await inventory.elementHandle();
  await page.keyboard.press('Shift');
  await expect.poll(() => blocked).toBeGreaterThan(0);
  await expect.poll(() => warnings.some(message => message.includes('Could not load the app'))).toBe(true);
  await expect(page.locator('#root > [data-deferred-mount]')).toHaveCount(1);
  await expect(inventory).toContainText('resolve-library-id');
  expect(await inventory.evaluate((element, before) => element === before, original)).toBe(true);
  expect(externalRequests).toEqual([]);
});

test('failed catalog navigation keeps the connected Inspector and its last tool result', async ({ page, externalRequests }) => {
  const assets = inventoryAssets();
  let blocked = 0;
  await page.route(url => assets.has(url.pathname), async route => { blocked += 1; await route.abort(); });
  await connectAndWait(page, '2026');
  await page.getByRole('navigation', { name: 'Playground tool lists' }).getByRole('option', { name: /get_forecast/ }).click();
  await page.getByLabel(/^city/).fill('Oslo');
  await page.locator('#executeBtn').click();
  const result = page.getByRole('tabpanel', { name: 'Result' });
  await expect(result).toContainText('Light rain');
  expect(blocked).toBe(0);
  await page.locator('#app-sidenav-desktop').getByRole('link', { name: 'Catalog', exact: true }).click();
  const failure = page.getByRole('alert').filter({ hasText: 'Could not load the catalog' });
  await expect(failure).toBeVisible();
  expect(blocked).toBeGreaterThan(0);
  await expect(failure.getByRole('link', { name: 'Open in new tab' })).toHaveAttribute('href', '/catalog');
  await expect(failure.getByRole('link', { name: 'Open in new tab' })).toHaveAttribute('target', '_blank');
  await failure.getByRole('link', { name: 'Back to Playground' }).click();
  await expect(page.getByRole('heading', { name: 'MCP connection ready' })).toBeVisible();
  await expect(result).toContainText('Light rain');
  expect(externalRequests).toEqual([]);
});
