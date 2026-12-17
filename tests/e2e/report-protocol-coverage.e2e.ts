import type { Page } from '@playwright/test';
import { expect, hasHorizontalScroll, mockUrl, test } from './fixtures';

async function runReport(page: Page, endpoint: string) {
  await page.goto('/report');
  await page.getByRole('main').getByLabel('MCP server URL').fill(endpoint);
  await page.getByRole('button', { name: 'Run report' }).click();
  const coverage = page.getByRole('region', { name: 'Protocol coverage', exact: true });
  await expect(coverage).toBeVisible({ timeout: 20_000 });
  return coverage;
}

function recordRpcMethods(page: Page, endpoint: string) {
  const methods: string[] = [];
  const target = new URL(endpoint);
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== target.origin || url.pathname.replace(/\/$/, '') !== target.pathname || request.method() !== 'POST') return;
    const message = request.postDataJSON() as { method?: string } | null;
    if (message?.method) methods.push(message.method);
  });
  return methods;
}

for (const [width, theme] of [[1440, 'light'], [320, 'light'], [320, 'dark']] as const) {
  test(`report distinguishes observed scope from untested modern behavior at ${width}px (${theme})`, async ({ page, externalRequests }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => localStorage.setItem('theme', value), theme);
    const endpoint = mockUrl('2026');
    const methods = recordRpcMethods(page, endpoint);
    const coverage = await runReport(page, endpoint);
    await expect(coverage).toContainText('Verified: MCP 2026-07-28 over Streamable HTTP.');
    await expect(coverage).toContainText('List checks completed.');
    await expect(coverage).toContainText('Not verified here: change notifications, multi-step server forms, and schema-defined tool argument headers.');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const inventoryLink = coverage.getByRole('link', { name: 'View list results' });
    await expect(inventoryLink).toHaveAttribute('href', '#release-capabilities-title');
    await expect(inventoryLink).toHaveCSS('text-decoration-line', 'underline');
    expect(await hasHorizontalScroll(page)).toBe(false);

    await inventoryLink.click();
    await expect(page.getByRole('heading', { name: 'Capabilities provided' })).toBeInViewport();
    const raw = page.getByText('View protocol checks and raw evidence', { exact: true });
    await raw.click();
    await expect(page.getByRole('heading', { name: 'Protocol negotiation', exact: true })).toBeVisible();

    expect(methods).toEqual(expect.arrayContaining(['server/discover', 'tools/list', 'resources/list', 'prompts/list']));
    expect(methods).not.toContain('subscriptions/listen');
    expect(methods).not.toContain('resources/subscribe');
    expect(methods).not.toContain('tools/call');
    expect(externalRequests).toEqual([]);
  });
}

test('partial report retains observed negotiation and distinguishes unsupported lists', async ({ page, externalRequests }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const endpoint = mockUrl('2026');
  await page.route(endpoint, async route => {
    const request = route.request();
    if (request.method() !== 'POST') return route.fallback();
    const { method, id } = request.postDataJSON() as { method: string; id: string | number };
    if (method !== 'resources/list' && method !== 'prompts/list') return route.fallback();
    const absent = method === 'prompts/list';
    return route.fulfill({
      headers: { 'Access-Control-Allow-Origin': request.headers().origin || 'http://127.0.0.1:4173' },
      json: { jsonrpc: '2.0', id, error: {
        code: absent ? -32601 : -32603, message: absent ? 'Method not found' : 'Fixture failed to list resources',
      } },
    });
  });
  const coverage = await runReport(page, endpoint);
  await expect(coverage).toContainText('Verified: MCP 2026-07-28 over Streamable HTTP.');
  await expect(coverage).toContainText('Some lists are incomplete; others are unsupported.');
  const inventory = page.getByRole('region', { name: 'Capabilities provided', exact: true });
  await expect(inventory.getByRole('region', { name: 'Resources', exact: true })).toContainText('Discovery was unavailable.');
  await expect(inventory.getByRole('region', { name: 'Prompts', exact: true })).toContainText('This server does not support this discovery method.');
  expect(externalRequests).toEqual([]);
});

test('authorization gate does not present an unobserved negotiation as verified', async ({ page, externalRequests }) => {
  const endpoint = mockUrl('2026');
  const target = new URL(endpoint);
  // Negotiation retries the slash variant. The owned fixture challenges both.
  await page.route(url => url.origin === target.origin && url.pathname.replace(/\/$/, '') === target.pathname, async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fallback();
    return route.fulfill({
      status: 401,
      headers: {
        'Access-Control-Allow-Origin': request.headers().origin || 'http://127.0.0.1:4173',
        'Access-Control-Expose-Headers': 'WWW-Authenticate',
        'WWW-Authenticate': 'Bearer',
      },
    });
  });
  const coverage = await runReport(page, endpoint);
  await expect(coverage).toContainText('Not verified; authorization required.');
  await expect(coverage).toContainText('No list results recorded.');
  await expect(coverage.getByRole('link', { name: 'View list results' })).toHaveCount(0);
  expect(externalRequests).toEqual([]);
});


test('report with failed negotiation exposes no verified connection or lists', async ({ page, externalRequests }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const coverage = await runReport(page, mockUrl('rate-limited'));
  await expect(coverage).toContainText('Negotiation: Did not complete.');
  await expect(coverage).toContainText('No list results recorded.');
  await expect(coverage.getByRole('link', { name: 'View list results' })).toHaveCount(0);
  expect(externalRequests).toEqual([]);
});

test('legacy protocol negotiation over Streamable HTTP is not reported as MCP 2026', async ({ page, externalRequests }) => {
  const coverage = await runReport(page, mockUrl('2025'));
  await expect(coverage).toContainText('Verified: MCP 2025-11-25 over Streamable HTTP.');
  await expect(coverage).toContainText('List checks completed.');
  await expect(coverage).not.toContainText('Verified: MCP 2026-07-28');
  expect(externalRequests).toEqual([]);
});
