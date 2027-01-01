import { expect, hasHorizontalScroll, mockUrl, test } from './fixtures';

test('phone report separates evaluated score from the historical release verdict', async ({ page, externalRequests }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const legacy = mockUrl('2025');
  const endpoint = mockUrl('2026');
  await page.addInitScript(({ legacy }) => {
    if (!localStorage.getItem('mcpTestedServers')) {
      localStorage.setItem('mcpTestedServers', JSON.stringify([{ url: legacy, score: 100, timestamp: 1 }]));
    }
  }, { legacy });
  await page.goto('/report');

  const legacyRow = page.getByRole('button', { name: new RegExp(`^${legacy}`) });
  await expect(legacyRow).toContainText('Evaluation score: 100% · Release verdict: not recorded');
  const url = page.getByRole('main').getByLabel('MCP server URL');
  await url.fill(endpoint);
  // A keyboard-only submission needs no extra diagnostic opt-in.
  await url.press('Tab');
  const run = page.getByRole('button', { name: 'Run report' });
  await expect(run).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Share and embed' })).toBeVisible({ timeout: 30_000 });

  const release = page.locator('.release-decision');
  await expect(release).toContainText('Review before shipping');
  await expect(release.locator('.release-score')).toContainText('Evaluation score');
  await expect(release.locator('.release-score')).toContainText('Scored checks, not release readiness.');
  await expect(page.getByRole('checkbox', { name: /Check session resilience/ })).not.toBeChecked();

  const row = page.getByRole('button', { name: new RegExp(`^${endpoint}`) });
  await expect(row).toContainText('Release verdict: review before shipping');
  await expect(row).toContainText(/Evaluation score: \d+%/);
  const history = page.getByRole('region', { name: 'Report history', exact: true });
  await expect(history.locator('.report-history-item-heading').first()).toContainText('Release verdict: review before shipping');
  expect(await hasHorizontalScroll(page)).toBe(false);

  // The recorded result and the older missing verdict survive navigation.
  await page.goto('/report');
  await expect(row).toContainText('Release verdict: review before shipping');
  await expect(legacyRow).toContainText('Release verdict: not recorded');
  expect(await hasHorizontalScroll(page)).toBe(false);
  expect(externalRequests).toEqual([]);
});
