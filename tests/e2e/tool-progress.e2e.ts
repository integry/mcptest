import { connectAndWait, expect, test } from './fixtures';

test('shows actual streamed MCP tool progress before the final result', async ({ page, externalRequests }) => {
  await connectAndWait(page, 'progress');
  const lists = page.getByRole('navigation', { name: 'Playground tool lists' });
  await lists.getByRole('option', { name: /get_forecast/ }).click();
  await page.getByLabel(/^city/).fill('Tallinn');
  // Keyboard activation exercises the ordinary inspector, not a test-only API.
  const run = page.locator('#executeBtn');
  await run.focus();
  await run.press('Enter');
  const progress = page.getByRole('status', { name: 'Tool call progress' });
  await expect(progress).toContainText('1 / 3');
  await expect(progress).toContainText('Preparing forecast');
  await expect(run).toBeDisabled();
  await expect(page.getByRole('region', { name: 'Last result' })).toContainText('Tallinn');
  await expect(progress).toHaveText('');
  await expect(run).toBeEnabled();
  expect(externalRequests).toEqual([]);
});
