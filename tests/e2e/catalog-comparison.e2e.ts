import { expect, hasHorizontalScroll, test } from './fixtures';

test('phone catalog comparison opens from a prerendered profile and restores a canonical share link', async ({ page, externalRequests }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/servers/context7/');
  const launch = page.getByRole('link', { name: 'Compare servers' });
  await launch.focus();
  await launch.press('Enter');
  const panel = page.getByRole('region', { name: 'Compare catalog servers' });
  await expect(panel).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByRole('article', { name: 'Context7' })).toBeVisible();

  const search = panel.getByLabel('Find another catalog server');
  await search.fill('web_search_exa');
  const add = panel.getByRole('button', { name: 'Add Exa', exact: true });
  await add.focus();
  await add.press('Enter');
  await expect(panel.getByRole('article', { name: 'Exa' })).toBeVisible();
  await expect(search).toBeFocused();
  await expect(panel.getByLabel('Share this comparison')).toHaveValue('https://mcptest.io/servers/context7/?compare=context7&compare=exa');

  await search.fill('github');
  await panel.getByRole('button', { name: 'Add GitHub', exact: true }).press('Enter');
  await expect(panel.getByRole('article', { name: 'GitHub' })).toBeVisible();
  await expect(panel.getByText('3 of 3 selected.', { exact: false })).toBeVisible();
  expect(await hasHorizontalScroll(page)).toBe(false);

  await page.reload();
  await expect(panel.getByRole('article')).toHaveCount(3);
  await panel.getByRole('button', { name: 'Remove Exa from comparison' }).press('Enter');
  await expect(panel.getByRole('article')).toHaveCount(2);
  await expect(panel.getByLabel('Share this comparison')).toHaveValue('https://mcptest.io/servers/context7/?compare=context7&compare=github');
  expect(await hasHorizontalScroll(page)).toBe(false);

  const close = panel.getByRole('link', { name: 'Close comparison' });
  await close.focus();
  await close.press('Enter');
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Compare servers' })).toBeFocused();
  expect(externalRequests).toEqual([]);
});
