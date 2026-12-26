import AxeBuilder from '@axe-core/playwright';
import { handleFixtureRequest } from '../../cloudflare-worker/src/fixtures.js';
import { fixtureTestEnv } from '../../cloudflare-worker/src/fixtureTestEnv.js';
import { expect, hasHorizontalScroll, test } from './fixtures';

test('live lab requires explicit clicks, compares both real fixture outcomes, and works from a mobile keyboard', async ({ page, externalRequests }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const calls: string[] = [];
  let rejectNext: string | undefined;
  const { FIXTURE_STATE } = fixtureTestEnv();
  const origin = 'https://mcptest.io';
  const store = FIXTURE_STATE.get(FIXTURE_STATE.idFromName(origin + '/echo-stateless'));
  // Route the actual browser's same-origin requests through the actual Worker
  // fixture handler locally. No public fixtures or any third-party hosts are
  // contacted during this test.
  await page.route('**/fixtures/echo-stateless/mcp', async route => {
    const request = route.request();
    expect(request.method()).toBe('POST');
    expect(new URL(request.url()).hostname).toBe('127.0.0.1');
    const headers = request.headers();
    expect(headers.authorization).toBeUndefined();
    expect(headers.cookie).toBeUndefined();
    const body = request.postData()!;
    const parsed = JSON.parse(body);
    calls.push(parsed.method);
    if (rejectNext === parsed.method) {
      rejectNext = undefined;
      await route.fulfill({ status: 429, body: 'Synthetic rate limit' });
      return;
    }
    const response = await handleFixtureRequest(new Request(origin + '/fixtures/echo-stateless/mcp', {
      method: 'POST', headers, body,
    }), { store });
    if (!response) throw new Error('Missing local fixture response');
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });

  const pageResponse = await page.goto('/learn/first-tool-call-lab');
  expect(pageResponse?.status()).toBe(200);
  const lab = page.getByRole('region', { name: 'Live MCP tool call lab' });
  const discover = lab.getByRole('button', { name: 'Discover & list tools' });
  const send = lab.getByRole('button', { name: 'Send tools/call' });
  await expect(discover).toBeEnabled();
  await expect(send).toBeDisabled();
  await expect(lab.getByText('No discovery request sent yet.')).toBeVisible();
  expect(calls).toEqual([]);

  await discover.focus();
  await page.keyboard.press('Enter');
  await expect(lab.getByText(/Observed stateless MCP/)).toBeVisible();
  expect(calls).toEqual(['server/discover', 'tools/list']);
  await expect(send).toBeDisabled();

  const predictedSum = lab.getByRole('radio', { name: 'Tool result: sum 5' });
  await predictedSum.focus();
  await page.keyboard.press('Space');
  await expect(predictedSum).toBeChecked();
  await send.focus();
  await page.keyboard.press('Enter');
  await expect(lab.getByText('✓ Your prediction matched.')).toBeVisible();
  await expect(lab.getByText('1/2 verified experiments')).toBeVisible();
  expect(calls).toEqual(['server/discover', 'tools/list', 'tools/call']);

  const wrongType = lab.getByRole('radio', { name: /A string instead of a number/ });
  await wrongType.focus();
  await page.keyboard.press('Space');
  await expect(wrongType).toBeChecked();
  await expect(send).toBeDisabled();
  await predictedSum.focus();
  await page.keyboard.press('Space');
  await send.focus();
  await page.keyboard.press('Enter');
  await expect(lab.getByText('Your prediction differed from the observed response.')).toBeVisible();
  await expect(lab.getByText('2/2 verified experiments')).toBeVisible();
  await expect(lab.getByText('Invalid parameters: JSON-RPC -32602').last()).toBeVisible();
  expect(calls).toEqual(['server/discover', 'tools/list', 'tools/call', 'tools/call']);
  await lab.getByText('View actual tools/call exchange · HTTP 200').click();
  await expect(lab.locator('details[open] pre').last()).toContainText('Invalid params for tool add');

  await page.setViewportSize({ width: 320, height: 800 });
  expect(await hasHorizontalScroll(page)).toBe(false);
  const a11y = await new AxeBuilder({ page }).include('[aria-label="Live MCP tool call lab"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(a11y.violations.filter(item => item.impact === 'serious' || item.impact === 'critical')).toEqual([]);

  await lab.getByRole('button', { name: 'Reset lab' }).click();
  await expect(lab.getByText('0/2 verified experiments')).toBeVisible();
  await expect(send).toBeDisabled();
  expect(calls).toHaveLength(4);

  // Model a failed discovery on the narrow viewport. The message belongs
  // beside the discovery button, not off-screen below disabled call controls.
  const discoveryStep = lab.getByRole('region', { name: /Discover and inspect/ });
  const callStep = lab.getByRole('region', { name: /Predict and call/ });
  rejectNext = 'server/discover';
  await discover.click();
  await expect(discoveryStep.getByRole('alert')).toContainText('HTTP 429');
  await expect(discoveryStep.getByRole('alert')).toBeInViewport();
  await expect(discoveryStep.getByText('Discovery did not complete. No tools were called.')).toBeVisible();
  await expect(discoveryStep.getByText('No discovery request sent yet.')).toHaveCount(0);
  await expect(callStep.getByRole('alert')).toHaveCount(0);
  await expect(send).toBeDisabled();
  expect(calls.slice(4)).toEqual(['server/discover']);

  await discoveryStep.getByRole('button', { name: 'Retry discovery' }).click();
  await expect(discoveryStep.getByText(/Observed stateless MCP/)).toBeVisible();
  await expect(discoveryStep.getByRole('alert')).toHaveCount(0);
  expect(calls.slice(4)).toEqual(['server/discover', 'server/discover', 'tools/list']);

  // Tool-call errors stay with the second step and retain the prior discovery.
  await predictedSum.click();
  rejectNext = 'tools/call';
  await send.click();
  await expect(callStep.getByRole('alert')).toContainText('HTTP 429');
  await expect(discoveryStep.getByRole('alert')).toHaveCount(0);
  await expect(discoveryStep.getByText(/Observed stateless MCP/)).toBeVisible();
  await expect(lab.getByText('0/2 verified experiments')).toBeVisible();
  expect(calls.slice(4)).toEqual(['server/discover', 'server/discover', 'tools/list', 'tools/call']);

  await callStep.getByRole('button', { name: 'Retry tools/call' }).click();
  await expect(lab.getByText('1/2 verified experiments')).toBeVisible();
  await expect(callStep.getByRole('alert')).toHaveCount(0);
  expect(calls.slice(4)).toEqual(['server/discover', 'server/discover', 'tools/list', 'tools/call', 'tools/call']);
  expect(externalRequests).toEqual([]);
});
