import { expect, test } from '@playwright/test';

test.describe('catalog server profile', () => {
  for (const [slug, id, label] of [
    ['context7', 'server-tool-schema-0', 'Input'],
    ['context7', 'server-agent-instructions', 'Agent prompt for Claude Code or Codex'],
    ['context7', 'server-client-compatibility', 'Client compatibility'],
    ['asana', 'server-provider-requirements', 'Provider setup requirements'],
  ]) {
    test(`keeps ${label} open from the first Enter and lets the user close it`, async ({ page }) => {
      await page.goto(`/servers/${slug}/`);
      const fallback = page.locator('#root > [data-deferred-mount]');
      const details = page.locator(`#${id}`);
      const summary = details.locator(':scope > summary');
      const duplicateIds = () => page.locator('.server-profile [id]').evaluateAll(nodes => {
        const ids = nodes.map(node => node.id);
        return ids.filter((id, index) => ids.indexOf(id) !== index);
      });
      await expect(fallback).toHaveCount(1);
      expect(await duplicateIds()).toEqual([]);
      await expect(summary).toContainText(label);
      const disclosureIds = () => page.locator('.server-profile details[id]').evaluateAll(nodes => nodes.map(node => node.id));
      const initialIds = await disclosureIds();
      await summary.press('Enter');
      await expect(fallback).toHaveCount(0);
      await expect(details).toHaveJSProperty('open', true);
      expect(await disclosureIds()).toEqual(initialIds);
      expect(await duplicateIds()).toEqual([]);
      await expect(summary).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(details).toHaveJSProperty('open', false);
    });
  }

  for (const staticOnly of [true, false]) {
    test(`keeps keyboard disclosures and copy feedback on the ${staticOnly ? 'static' : 'mounted'} page`, async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      if (staticOnly) await page.route('**/assets/bootstrapApp-*.js', route => route.abort());
      await page.goto('/servers/context7/');
      const fallback = page.locator('#root > [data-deferred-mount]');
      await expect(fallback).toHaveCount(1);
      const facts = page.locator('.server-profile-facts');
      await expect(facts).toContainText('Tools may require OAuth');
      await page.locator('#server-validation > summary').press('Enter');
      await expect(fallback).toHaveCount(staticOnly ? 1 : 0);
      await expect(facts).toContainText('Tools may require OAuth');
      await expect(page.locator('#server-validation[open] .server-check-warning')).toBeVisible();
      const copy = page.locator('[data-copy-from="server-address-0"]');
      await copy.press('Enter');
      await expect(copy).toHaveAccessibleName(/^Copied endpoint: Listed/);
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('https://mcp.context7.com/');
      await expect(copy).toHaveAccessibleName(/^Copy endpoint: Listed/);
    });
  }

  for (const width of [1440, 390, 320]) {
    test(`prioritizes the endpoint and client setup at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/servers/context7/');
      const profile = page.locator('.server-profile');
      const endpoint = profile.locator('#server-profile-endpoint');
      await expect(endpoint).toHaveText('https://mcp.context7.com/mcp');
      await expect(profile.getByRole('link', { name: 'Test it live' })).toHaveAttribute('href', /\/server\/mcp\.context7\.com\/mcp/);
      await expect(profile.locator('.authorization-setup')).toHaveCount(0);
      await expect(profile.locator('.server-connect-panel[data-client="claude-code"]')).toBeVisible();

      // The client switch works on the prerendered page and survives the app mount.
      await profile.locator('label[for="connect-codex-cli"]').click();
      await expect(page.locator("#root > [data-deferred-mount]")).toHaveCount(0);
      await expect(profile.locator('.server-connect-panel[data-client="codex-cli"]')).toBeVisible();
      await expect(profile.locator('.server-connect-panel[data-client="claude-code"]')).toBeHidden();

      const validation = profile.locator('#server-validation');
      await expect(validation.locator('.server-spec-list')).toBeHidden();
      await validation.locator(':scope > summary').click();
      await expect(validation.getByText('Transport', { exact: true })).toBeVisible();
      await expect(validation.getByText('Streamable HTTP', { exact: false })).toBeVisible();
      await expect(validation.getByText('Access note:', { exact: true })).toBeVisible();
      const probe = validation.locator('details').filter({ hasText: 'Full validation message' });
      await expect(probe.locator('p')).toBeHidden();
      await probe.locator('summary').press('Enter');
      await expect(probe.locator('p')).toBeVisible();
      await profile.locator('#server-sources > summary').click();
      await expect(profile.getByRole('heading', { name: 'Provider guidance' })).toBeVisible();
      await expect(profile.locator('.server-related-title a')).toHaveCount(6);
      await expect(profile.locator('.server-related-title span')).toHaveCount(6);
      await expect(validation.getByText('https://mcp.context7.com/mcp/oauth', { exact: true })).toBeVisible();

      const compatibility = profile.getByRole('region', { name: 'Client compatibility table' });
      await expect(compatibility).toBeHidden();
      await profile.locator('summary').filter({ hasText: /^Client compatibility$/ }).click();
      await expect(compatibility.getByRole('row')).toHaveCount(11);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }

  test('copies the exact preferred endpoint and keeps OAuth prerequisites before setup', async ({ context, page }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/servers/context7/');
    await page.getByRole('button', { name: 'Copy Context7 MCP endpoint' }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('https://mcp.context7.com/mcp');

    await page.locator('#server-validation > summary').click();
    await page.getByRole('button', { name: /^Copy endpoint: OAuth/ }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('https://mcp.context7.com/mcp/oauth');

    await page.goto('/servers/asana/');
    const profile = page.locator('.server-profile');
    const authorization = profile.locator('.authorization-setup');
    await expect(authorization.getByText('Hosted mcptest operator setup required')).toBeVisible();
    await expect(authorization.getByText('Client secret', { exact: true })).toBeHidden();
    await authorization.locator('summary').click();
    await expect(authorization.getByText('Client secret', { exact: true })).toBeVisible();
    expect(await authorization.evaluate(node => Boolean(
      node.compareDocumentPosition(document.querySelector('.server-connect')!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ))).toBe(true);
  });
});
