import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { connect, expect, hasHorizontalScroll, mockUrl, test } from './fixtures';
import { getResultShareUrl } from '../../src/utils/urlUtils';

/**
 * Connected view guidance (issue #560): real connection stages, a summary
 * with one next action, a guided first tool call, the share prompt, plain
 * failures, and hints that a returning visitor never sees.
 */

const blockingViolations = async (page: Page, info: TestInfo, state: string) => {
  await page.evaluate(() => document.fonts.ready);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  await info.attach(`axe-${state}`, { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
  return results.violations
    .filter(v => v.impact === 'serious' || v.impact === 'critical')
    .map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target.join(' ')) }));
};

const summary = (page: Page) => page.locator('.connected-summary');
const resultView = (page: Page) => page.getByRole('tabpanel', { name: 'Result' });

for (const width of [1280, 390]) {
  test(`a new visitor is guided from connect to a tool call to optional release checks at ${width}px`, async ({ page, externalRequests }, testInfo) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 900 });

    // Hold the first MCP response so the stage list can be observed mid-attempt.
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let held = false;
    await page.route(mockUrl('2026'), async route => {
      if (!held && route.request().method() === 'POST') {
        held = true;
        await gate;
      }
      await route.fallback();
    });

    await connect(page, '2026');
    const stages = page.locator('.connection-stages');
    await expect(stages).toBeVisible();
    await expect(stages.locator('[data-stage="reach"]')).toHaveAttribute('data-status', 'active');
    await expect(stages.locator('[data-stage="negotiate"]')).toHaveAttribute('data-status', 'pending');
    // Without a response, nothing advances on its own.
    await page.waitForTimeout(400);
    await expect(stages.locator('[data-stage="reach"]')).toHaveAttribute('data-status', 'active');
    await expect(page.locator('.connection-progress [role="status"]')).toHaveText(/Reach the endpoint/);
    if (width === 1280) await testInfo.attach('connecting-stages', { body: await page.screenshot(), contentType: 'image/png' });
    release();

    // Summary: identity, negotiated session, counts and one next action; focus lands on it.
    await expect(page.getByRole('heading', { name: 'MCP connection ready' })).toBeVisible();
    const name = summary(page).getByRole('heading', { level: 2 });
    await expect(name).toHaveText(/mcptest-e2e-mock/);
    await expect(name).toBeFocused();
    const session = summary(page).getByRole('list', { name: 'Session' });
    await expect(session).toContainText('MCP 2026-07-28');
    await expect(session).toContainText('Streamable HTTP');
    await expect(session).toContainText('No auth');
    const capabilities = summary(page).getByRole('list', { name: 'Capabilities' });
    await expect(capabilities).toContainText('2 tools');
    await expect(capabilities).toContainText('1 resource');
    await expect(capabilities).toContainText('1 prompt');
    await expect(summary(page).getByRole('status')).toHaveText(/Connected\. 2 tools, 1 resource, 1 prompt/);

    // First call: the first tool opens on its own, so no pane lands empty or repeats a hint.
    const request = page.getByRole('region', { name: 'Request builder' });
    await expect(request.locator('.request-empty-state')).toHaveCount(0);
    await expect(page.locator('.onboarding-hint--tools')).toHaveCount(0);
    if (width === 1280) await testInfo.attach('connected-guided', { body: await page.screenshot(), contentType: 'image/png' });
    expect(await hasHorizontalScroll(page)).toBe(false);
    await expect(request).toContainText('Returns a structured weather forecast for a city.');
    await expect(request).toContainText('Fields marked * are required.');
    await page.getByLabel(/^city/).fill('Oslo');
    await page.locator('#executeBtn').click();

    // The result explains itself, focus moves to it and the call is announced.
    await expect(resultView(page).locator('.tool-result-explanation')).toContainText('Structured content is the typed JSON');
    await expect(page.getByRole('region', { name: 'Last result' })).toBeFocused();
    await expect(page.locator('.output-panel > [role="status"]')).toHaveText('Call 1: get_forecast returned a result.');
    await page.locator('.result-format-controls').getByRole('tab', { name: 'JSON-RPC' }).click();
    await expect(page.locator('.result-format-controls').getByRole('tab', { name: 'JSON-RPC' })).toHaveAttribute('aria-selected', 'true');
    await expect(resultView(page).locator('.tool-result-explanation')).toContainText('envelope is reconstructed');

    if (width === 1280) {
      // The form footer and format controls remain in view on short desktops.
      await page.setViewportSize({ width, height: 650 });
      await expect.poll(async () => {
        const button = await page.locator('#executeBtn').boundingBox();
        return button ? button.y + button.height : Infinity;
      }).toBeLessThanOrEqual(650);
      await page.locator('.request-panel-body').evaluate(element => { element.scrollTop = element.scrollHeight; });
      await page.locator('.result-region').evaluate(element => { element.scrollTop = element.scrollHeight; });
      const footer = await page.locator('#executeBtn').boundingBox();
      expect(footer!.y + footer!.height).toBeLessThanOrEqual(650);
      await expect(page.locator('.result-format-controls')).toBeInViewport();
      await page.setViewportSize({ width, height: 900 });
    }

    // One optional readiness suggestion follows success. It does not open a
    // report, or obscure the raw inspector and logs.
    const share = page.getByRole('complementary', { name: 'Optional release checks' });
    await expect(page.locator('.onboarding-hint')).toHaveCount(1);
    await expect(page).not.toHaveURL(/\/report\//);
    const caution = 'Other query values can remain; review the report and link before sharing.';
    await expect(share).toContainText('values under recognized sensitive URL query keys');
    await expect(share).toContainText(caution);
    await expect(summary(page).locator('[role="tooltip"]')).toContainText(caution);
    await expect(share.getByRole('link', { name: 'Run readiness report' })).toHaveAttribute('href', `/report/${encodeURIComponent(mockUrl('2026'))}`);
    await expect(summary(page).getByRole('link', { name: 'Share report', exact: true })).toBeVisible();
    const more = share.locator('summary');
    await expect(share.getByRole('link', { name: 'Add the GitHub Action to CI' })).not.toBeVisible();
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(share.getByRole('link', { name: 'Add the GitHub Action to CI' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(share.getByRole('link', { name: 'Add the GitHub Action to CI' })).not.toBeVisible();
    expect(await hasHorizontalScroll(page)).toBe(false);
    if (width === 1280) {
      await share.scrollIntoViewIfNeeded();
      await testInfo.attach('first-call-release-guidance', { body: await page.screenshot(), contentType: 'image/png' });
    }
    expect(await blockingViolations(page, testInfo, `guided-${width}`)).toEqual([]);

    // Dismissed hints stay dismissed on the next visit.
    const dismiss = share.getByRole('button', { name: 'Dismiss optional release checks' });
    await dismiss.focus();
    await page.keyboard.press('Enter');
    await expect(share).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Last result' })).toBeFocused();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mcptest-onboarding-dismissed') || '[]')))
      .toContain('share-report');
    await expect(page.getByRole('tab', { name: 'Logs & Events' })).toBeVisible();
    await page.getByRole('tab', { name: 'Logs & Events' }).click();
    await expect(page.getByRole('tabpanel', { name: 'Logs & Events' })).toBeVisible();
    const city = page.getByLabel(/^city/);
    await city.fill('Bergen');
    await city.press('Enter');
    await expect(page.locator('.output-panel > [role="status"]')).toHaveText('Call 2: get_forecast returned a result.');
    await expect(city).toBeFocused();
    await page.getByRole('tab', { name: 'Result', exact: true }).click();
    await expect(resultView(page)).toContainText('Bergen');
    await expect(page.locator('.onboarding-hint')).toHaveCount(0);
    expect(externalRequests).toEqual([]);
  });
}

test('a returning visitor who has completed the steps sees no hints', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('mcptest-next-steps-completed', JSON.stringify(['tool', 'report']));
  });
  await connect(page, '2026');
  await expect(page.getByRole('heading', { name: 'MCP connection ready' })).toBeVisible();
  await expect(page.getByRole('listbox', { name: 'Tools' })).toBeVisible();
  await expect(page.locator('.onboarding-hint')).toHaveCount(0);
  await page.getByRole('option', { name: /get_forecast/ }).click();
  await page.getByLabel(/^city/).fill('Tartu');
  await page.locator('#executeBtn').click();
  await expect(resultView(page)).toContainText('"city": "Tartu"');
  await expect(page.locator('.onboarding-hint')).toHaveCount(0);
  // The primary action still moves on; it is not a hint.
  await expect(summary(page).getByRole('link', { name: 'Share report', exact: true })).toBeVisible();
});

test('a first tool error does not show release guidance or require success to use logs', async ({ page, externalRequests }) => {
  await connect(page, '2026');
  await page.getByRole('option', { name: /always_fails/ }).click();
  await page.locator('#executeBtn').click();
  await expect(page.locator('.output-panel > [role="status"]')).toHaveText('Call 1: always_fails reported an error result.');
  await expect(page.locator('.onboarding-hint')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Logs & Events' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Logs & Events' })).toBeVisible();
  expect(externalRequests).toEqual([]);
});

test('a shared fixture call remains a direct result with no release suggestion', async ({ page, externalRequests }) => {
  const path = getResultShareUrl(mockUrl('2026'), 'tool', 'get_forecast', { city: 'Oslo' });
  await page.goto(path);
  await expect(resultView(page)).toContainText('Oslo', { timeout: 20_000 });
  await expect(page).toHaveURL(/\/call\//);
  await expect(page.locator('.onboarding-hint')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Logs & Events' })).toBeVisible();
  expect(externalRequests).toEqual([]);
});

test('repeated runs started with Enter in a form field are each announced', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('mcptest-next-steps-completed', JSON.stringify(['tool', 'report']));
  });
  await connect(page, '2026');
  await page.getByRole('option', { name: /get_forecast/ }).click();
  const city = page.getByLabel(/^city/);
  const status = page.locator('.output-panel > [role="status"]');

  // Consecutive successes: same tool, same outcome, focus stays in the form.
  await city.fill('Oslo');
  await city.press('Enter');
  await expect(resultView(page)).toContainText('"city": "Oslo"');
  await expect(status).toHaveText('Call 1: get_forecast returned a result.');
  await city.fill('Bergen');
  await city.press('Enter');
  await expect(resultView(page)).toContainText('"city": "Bergen"');
  await expect(status).toHaveText('Call 2: get_forecast returned a result.');
  await expect(city).toBeFocused();

  // Consecutive failures: every failed call uses the same sentence.
  await page.route(mockUrl('2026'), async route => {
    if (route.request().method() === 'POST' && (route.request().postData() || '').includes('"tools/call"')) {
      await route.fulfill({ status: 500, contentType: 'text/plain', body: 'tool exploded' });
      return;
    }
    await route.fallback();
  });
  await city.fill('Tromsø');
  await city.press('Enter');
  await expect(status).toHaveText('Call 3: The call failed. The result panel explains what happened.');
  await city.fill('Bodø');
  await city.press('Enter');
  await expect(status).toHaveText('Call 4: The call failed. The result panel explains what happened.');
  await expect(city).toBeFocused();
});

test('a failed connection shows the failed stage and plain guidance before the technical detail', async ({ page }, testInfo) => {
  await connect(page, 'accept-406');
  const card = page.locator('.connection-console section[role="alert"]');
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute('data-guidance-id', 'media-type');
  await expect(card.locator('.failure-guidance-what')).toHaveText('The server refused the request format the MCP spec requires.');
  await expect(card.locator('.failure-guidance-learn a')).toHaveAttribute('href', '/learn/mcp-406-not-acceptable-415-and-405');
  await expect(page.locator('.connection-stages [data-status="failed"]')).toHaveCount(1);
  await expect(page.locator('.connection-stages [data-stage="reach"]')).toHaveAttribute('data-status', 'done');
  await card.scrollIntoViewIfNeeded();
  await testInfo.attach('connection-failure-guidance', { body: await page.screenshot(), contentType: 'image/png' });
  expect(await blockingViolations(page, testInfo, 'failure')).toEqual([]);
});

test('the list stage advances in the summary as each list request finishes', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('mcptest-next-steps-completed', JSON.stringify(['tool', 'report']));
  });
  // Hold the prompts list so the stage is observed between list responses.
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(mockUrl('2026'), async route => {
    if (route.request().method() === 'POST' && route.request().postDataJSON()?.method === 'prompts/list') await gate;
    await route.fallback();
  });
  await connect(page, '2026');
  const stage = summary(page).locator('[data-stage="list"]');
  await expect(stage).toHaveAttribute('data-status', 'active');
  await expect(stage).toContainText('3 of 4 lists received');
  await expect(summary(page).getByRole('status')).toHaveText('List tools, resources and prompts: 3 of 4 lists received.');
  release();
  await expect(stage).toHaveAttribute('data-status', 'done');
  await expect(stage).toContainText('2 tools, 1 resource, 1 prompt');
  await expect(summary(page).getByRole('status')).toHaveText(/Connected\. 2 tools, 1 resource, 1 prompt/);
});

test('a connection opens its first tool so the request panel is never empty', async ({ page }) => {
  await connect(page, '2026');
  await expect(page.getByLabel(/^city/)).toBeVisible();
  await expect(page.getByRole('option', { name: /get_forecast/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.request-empty-state')).toHaveCount(0);
  // The automatic choice happens once per connection: a later selection is kept, even after a list refresh.
  await page.getByRole('option', { name: /always_fails/ }).click();
  await page.getByRole('button', { name: /refresh/i }).first().click();
  await expect(page.getByRole('option', { name: /always_fails/ })).toHaveAttribute('aria-selected', 'true');
});
