import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe('catalog server profile', () => {
  for (const slug of ['context7', 'asana', 'signal8']) {
    test(`keeps only client setup collapsed on ${slug} before and after the first keyboard interaction`, async ({ page }) => {
      await page.goto(`/servers/${slug}/`);
      const fallback = page.locator('#root > [data-deferred-mount]');
      const profile = page.locator('.server-profile');
      await expect(fallback).toHaveCount(1);
      const inspect = () => profile.evaluate(node => {
        const ids = [...node.querySelectorAll('[id]')].map(element => element.id);
        const targets = [...node.querySelectorAll<HTMLAnchorElement>('.server-outline a')];
        return {
          duplicates: ids.filter((id, index) => ids.indexOf(id) !== index),
          missing: targets.filter(a => !node.querySelector(a.hash)?.getClientRects().length).map(a => a.hash),
          concealed: [...node.querySelectorAll('details:not(#server-client-setup), [hidden], input[type=radio]')].map(el => el.tagName),
          clients: node.querySelectorAll('#server-client-setup .server-connect-panel').length,
          open: node.querySelector<HTMLDetailsElement>('#server-client-setup')?.open,
          schemas: [...node.querySelectorAll('.server-tool-parameters')].filter(el => el.getClientRects().length).length,
          headings: [...node.querySelectorAll('h2, h3')].map(el => el.textContent?.trim()),
        };
      });
      const initial = await inspect();
      expect(initial).toMatchObject({ duplicates: [], missing: [], concealed: [], clients: 10, open: false });
      if (slug !== 'asana') expect(initial.schemas).toBeGreaterThan(0);
      if (slug === 'asana') await expect(profile.locator('#server-provider-requirements')).toBeVisible();
      await profile.locator('.server-outline a[href="#server-client-compatibility"]').press('Enter');
      await expect(fallback).toHaveCount(0);
      await expect(page).toHaveURL(/#server-client-compatibility$/);
      await expect(profile.locator('#server-client-compatibility')).toBeInViewport();
      expect(await inspect()).toEqual(initial);
      for (const target of ['#server-agent-instructions pre', '#server-validation-message p', '#server-auth-help p', '#server-sources', '#server-share textarea', '.server-related-list']) {
        await expect(profile.locator(target).first()).toBeVisible();
      }
    });
  }

  for (const [slug, width] of [['context7', 320], ['asana', 390], ['signal8', 1440]] as const) {
    test(`reopens setup via the same mounted outline link on ${slug} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/servers/${slug}/`);
      await page.keyboard.press('Tab');
      await expect(page.locator('#root > [data-deferred-mount]')).toHaveCount(0);
      const setup = page.locator('#server-client-setup');
      const link = page.locator('.server-outline a[href="#server-connect-title"]');
      await expect(setup).toHaveJSProperty('open', false);
      const offset = () => page.locator('.main-content').evaluate(panel => panel.scrollTop);
      await link.scrollIntoViewIfNeeded();
      const readingPosition = await offset();
      await link.click();
      await expect(setup).toHaveJSProperty('open', true);
      await expect(setup.locator('summary')).toBeInViewport();
      const setupPosition = await offset();
      expect(setupPosition).toBeGreaterThan(readingPosition);
      await page.goBack();
      await expect(page).toHaveURL(url => !url.hash);
      await expect.poll(offset).toBe(readingPosition);
      await page.goForward();
      await expect(page).toHaveURL(/#server-connect-title$/);
      await expect.poll(offset).toBe(setupPosition);
      await setup.locator('summary').press('Enter');
      await expect(setup).toHaveJSProperty('open', false);

      for (const activation of ['keyboard', 'click']) {
        if (activation === 'click') await link.click();
        else await link.press('Enter');
        await expect(page).toHaveURL(/#server-connect-title$/);
        await expect(setup).toHaveJSProperty('open', true);
        await expect(setup.locator('summary')).toBeInViewport();
        await setup.locator('summary').press('Enter');
        await expect(setup).toHaveJSProperty('open', false);
      }
    });
  }

  for (const fragment of ['server-connect-title', 'connect-codex-cli', 'client-claude-code']) {
    test(`opens setup directly at #${fragment}, then preserves a manual close`, async ({ page }) => {
      await page.goto(`/servers/context7/#${fragment}`);
      const setup = page.locator('#server-client-setup');
      await expect(setup).toHaveJSProperty('open', true);
      await expect(page.locator(`#${fragment}`)).toBeInViewport();
      await setup.locator('summary').press('Enter');
      await expect(page.locator('#root > [data-deferred-mount]')).toHaveCount(0);
      await expect(setup).toHaveJSProperty('open', false);
      await expect(page.locator('#server-agent-instructions')).toBeVisible();
      await expect(page.locator('.server-connect-compat')).toBeVisible();
    });
  }

  test('retains the linked product name and initials if a local image fails', async ({ page }) => {
    await page.route('**/server-logos/**', route => route.abort());
    await page.goto('/servers/context7/');
    const list = page.locator('.server-related-list');
    await list.scrollIntoViewIfNeeded();
    await expect(list.locator('.server-related-mark img')).toHaveCount(0);
    await expect(list.locator('.server-related-mark')).toHaveCount(6);
    await expect(list.locator('a')).toHaveCount(6);
    await page.keyboard.press('Tab');
    await expect(page.locator('#root > [data-deferred-mount]')).toHaveCount(0);
    await list.scrollIntoViewIfNeeded();
    await expect(list.locator('.server-related-mark img')).toHaveCount(0);
  });

  for (const staticOnly of [true, false]) {
    test(`preserves the target and visible copy verb on the ${staticOnly ? 'static' : 'mounted'} page`, async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      if (staticOnly) await page.route('**/assets/bootstrapApp-*.js', route => route.abort());
      await page.goto('/servers/context7/');
      await page.keyboard.press('Tab');
      await expect(page.locator('#root > [data-deferred-mount]')).toHaveCount(staticOnly ? 1 : 0);

      await page.locator('#server-client-setup > summary').press('Enter');
      for (const [selector, name] of [
        ['.server-profile-hero .server-endpoint-copy', 'Copy Context7 MCP endpoint'],
        ['[data-client="claude-code"] .client-setup-copy', 'Copy Claude Code setup'],
        ['.server-connect-agent-copy', 'Copy as agent prompt'],
        ['#server-share .badge-embed-copy', 'Copy Markdown badge snippet'],
      ]) {
        const button = page.locator(selector).first();
        await expect(button).toHaveAccessibleName(name);
        await button.press('Enter');
        await expect(button).toHaveText('Copied');
        await expect(button).toHaveAccessibleName(name.replace(/^Copy/, 'Copied'));
        const scan = await new AxeBuilder({ page }).include(selector).withRules(['label-content-name-mismatch']).analyze();
        expect(scan.violations).toEqual([]);
        await expect(button).toHaveAccessibleName(name);
      }
    });

    test(`keeps visible access notes and copy feedback on the ${staticOnly ? 'static' : 'mounted'} page`, async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      if (staticOnly) await page.route('**/assets/bootstrapApp-*.js', route => route.abort());
      await page.goto('/servers/context7/');
      const fallback = page.locator('#root > [data-deferred-mount]');
      await expect(fallback).toHaveCount(1);
      const facts = page.locator('.server-profile-facts');
      await expect(facts).toContainText('Tools may require OAuth');
      await page.keyboard.press('Tab');
      await expect(fallback).toHaveCount(staticOnly ? 1 : 0);
      await expect(facts).toContainText('Tools may require OAuth');
      await expect(page.locator('#server-validation .server-check-warning')).toBeVisible();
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
      await profile.locator('#server-client-setup > summary').press('Enter');
      await expect(page.locator('#root > [data-deferred-mount]')).toHaveCount(0);
      await expect(profile.locator('#server-client-setup')).toHaveJSProperty('open', true);
      await expect(profile.locator('.server-connect-panel[data-client="claude-code"]')).toBeVisible();

      await profile.locator('.server-client-index a[href="#connect-codex-cli"]').click();
      await expect(page.locator("#root > [data-deferred-mount]")).toHaveCount(0);
      await expect(profile.locator('.server-connect-panel[data-client="codex-cli"]')).toBeInViewport();
      await expect(profile.locator('.server-connect-panel[data-client="claude-code"]')).toBeVisible();

      const validation = profile.locator('#server-validation');
      await expect(validation.locator('.server-spec-list')).toBeVisible();
      await expect(validation.getByText('Transport', { exact: true })).toBeVisible();
      await expect(validation.getByText('Streamable HTTP', { exact: false })).toBeVisible();
      await expect(validation.getByText('Access note:', { exact: true })).toBeVisible();
      await expect(validation.locator('#server-validation-message p')).toBeVisible();
      await expect(profile.getByRole('heading', { name: 'Provider guidance' })).toBeVisible();
      await expect(profile.locator('.server-related-title a')).toHaveCount(6);
      await expect(profile.locator('.server-related-title span')).toHaveCount(6);
      await expect(validation.getByText('https://mcp.context7.com/mcp/oauth', { exact: true })).toBeVisible();

      const compatibility = profile.getByRole('list', { name: 'Client compatibility', exact: true });
      await expect(compatibility).toBeVisible();
      await expect(compatibility.locator(':scope > li')).toHaveCount(10);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }

  for (const width of [1440, 1024, 390, 320]) {
    test(`keeps compatibility names readable and reasons visible at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/servers/context7/#server-client-compatibility');
      const region = page.getByRole('list', { name: 'Client compatibility', exact: true });
      const codex = region.locator(':scope > li').filter({ has: page.getByRole('link', { name: 'Codex', exact: true }) });
      for (const mounted of [false, true]) {
        if (mounted) {
          await page.keyboard.press('Tab');
          await expect(page.locator('#root > [data-deferred-mount]')).toHaveCount(0);
        }
        await expect(region.locator(':scope > li')).toHaveCount(10);
        await expect(codex.locator('ul > li')).toHaveCount(2);
        await expect(codex.getByText('Partial', { exact: true })).toBeVisible();
        const layout = await region.evaluate((node) => {
          const row = node.querySelector(':scope > li')!;
          const [name, status, reason] = Array.from(row.children);
          const n = name.getBoundingClientRect();
          const t = status.getBoundingClientRect();
          const r = reason.getBoundingClientRect();
          const headerLinks = Array.from(node.querySelectorAll(':scope > li > span a'));
          const namesFit = headerLinks.every((link) => {
            const range = document.createRange();
            range.selectNodeContents(link);
            return range.getClientRects().length === 1;
          });
          return { namesFit, overflow: node.scrollWidth - node.clientWidth, statusNextToName: t.x > n.x, reasonBelow: r.y > n.y + 5 };
        });
        expect(layout).toEqual({ namesFit: true, overflow: 0, statusNextToName: true, reasonBelow: width <= 899 });
      }
    });
  }

  test('copies the exact preferred endpoint and keeps OAuth prerequisites before setup', async ({ context, page }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/servers/context7/');
    await page.getByRole('button', { name: 'Copy Context7 MCP endpoint' }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('https://mcp.context7.com/mcp');

    await page.getByRole('button', { name: /^Copy endpoint: OAuth/ }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('https://mcp.context7.com/mcp/oauth');

    await page.goto('/servers/asana/');
    const profile = page.locator('.server-profile');
    const authorization = profile.locator('.authorization-setup');
    await expect(authorization.getByText('Hosted mcptest operator setup required')).toBeVisible();
    await expect(authorization.getByText('Client secret', { exact: true })).toBeVisible();
    expect(await authorization.evaluate(node => Boolean(
      node.compareDocumentPosition(document.querySelector('.server-connect')!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ))).toBe(true);
  });
});
