import { expect, test } from './fixtures';

test('catalog badge is dated connection evidence before and after the profile mounts', async ({ page, context, externalRequests }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/servers/context7/');
  const fallback = page.locator('#root > [data-deferred-mount]');
  const embed = page.locator('#server-share');
  const preview = embed.locator('img');
  const assertBadge = async () => {
    await expect(embed).toContainText('not a release-readiness report');
    await expect(embed).toContainText(/Preview based on the probe recorded at \d{4}-\d{2}-\d{2}T/);
    await expect(embed).toContainText('does not establish tool access');
    await expect(preview).toHaveAttribute('src', /^\/badge\/catalog-(negotiated|auth-challenge|payment-required|probe-failed|inconclusive|stale)\.svg$/);
    await expect(preview).toHaveAttribute('alt', /^mcptest.io catalog: (MCP negotiated|auth challenge|payment required|probe failed|inconclusive|stale probe)$/);
    await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    await expect(embed.getByRole('textbox', { name: 'Markdown' })).toHaveValue(
      '[![Catalog connection probe on mcptest.io](https://mcptest.io/badge/server/context7.svg)](https://mcptest.io/servers/context7/)',
    );
  };
  await expect(fallback).toHaveCount(1);
  await assertBadge();
  await page.keyboard.press('Tab');
  await expect(fallback).toHaveCount(0);
  await assertBadge();
  await embed.getByRole('button', { name: 'Copy Markdown badge snippet' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('https://mcptest.io/badge/server/context7.svg');
  expect(externalRequests.filter(url => url.includes('mcp.context7.com'))).toEqual([]);
});
