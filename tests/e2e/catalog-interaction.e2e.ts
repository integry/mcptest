import { expect, test } from '@playwright/test';

declare global {
  interface Window {
    catalogPerformanceData: { start: number; firstResultMs: number; tasks: number[] };
  }
}

test.use({ viewport: { width: 1440, height: 900 } });

test('catalog filters on the first keystroke and keeps the prerendered list through mount', async ({ page }) => {
  await page.goto('/catalog', { waitUntil: 'load' });
  const search = page.locator('#catalog-search');
  const list = page.locator('.catalog-server-list');
  const originalList = await list.elementHandle();
  const originalCount = await list.locator('li').count();
  expect(originalCount).toBe(50);
  await expect(page.locator('[data-deferred-mount]')).toBeVisible();

  await page.evaluate(() => {
    const count = document.querySelector('.catalog-results-count strong')!;
    const originalCount = count.textContent;
    const performanceData = window.catalogPerformanceData = { start: Infinity, firstResultMs: Infinity, tasks: [] };
    document.addEventListener('pointerdown', event => { performanceData.start = event.timeStamp; }, { capture: true, once: true });
    const tasks = new PerformanceObserver(entries => {
      for (const entry of entries.getEntries()) {
        if (entry.startTime + entry.duration >= performanceData.start) performanceData.tasks.push(entry.duration);
      }
    });
    tasks.observe({ type: 'longtask' });
    document.addEventListener('input', event => {
      const results = new MutationObserver(() => {
        if (count.textContent === originalCount) return;
        performanceData.firstResultMs = performance.now() - event.timeStamp;
        results.disconnect();
      });
      results.observe(count, { childList: true });
    }, { capture: true, once: true });
  });

  await search.click();
  await page.keyboard.type('G');
  await expect(search).toHaveValue('G', { timeout: 100 });
  await page.waitForFunction(() => Number.isFinite(window.catalogPerformanceData.firstResultMs));
  await page.keyboard.type('itHub');
  await expect(list.locator('.catalog-server-title[href="/servers/github/"]')).toBeVisible({ timeout: 1000 });
  await expect(page).toHaveURL(/\?q=GitHub$/);
  expect(await list.locator('li').count()).toBeLessThanOrEqual(originalCount);
  await expect(page.locator('[data-deferred-mount]')).toBeVisible();

  // Allow PerformanceObserver to deliver any task from the result frame.
  const { firstResultMs, tasks } = await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return window.catalogPerformanceData;
  });
  expect(firstResultMs).toBeLessThanOrEqual(500);
  expect(tasks.filter(duration => duration > 200)).toEqual([]);

  await page.keyboard.press('Tab');
  await expect(page.locator('[data-deferred-mount]')).toHaveCount(0);
  await expect(search).toHaveValue('GitHub');
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  expect(await list.evaluate((element, original) => element === original, originalList)).toBe(true);
});

test('mobile catalog keeps a bounded window, searches the full directory and restores pages', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const indexRequests: string[] = [];
  page.on('request', request => { if (/catalog-row-index-.*\.json$/.test(request.url())) indexRequests.push(request.url()); });
  await page.goto('/catalog', { waitUntil: 'load' });
  const list = page.locator('.catalog-server-list');
  await expect(list.locator('li')).toHaveCount(50);
  expect(indexRequests).toHaveLength(0);
  await expect(page.locator('[data-static-catalog-pager]')).toBeVisible();
  const first = await list.locator('.catalog-server-title').first().getAttribute('href');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.locator('[data-catalog-page-label]')).toContainText('Results 51–100');
  await expect(page).toHaveURL(/\?page=2$/);
  await expect(page.locator('[data-deferred-mount]')).toBeVisible();
  await expect(list.locator('li')).toHaveCount(50);
  const second = await list.locator('.catalog-server-title').first().getAttribute('href');
  expect(second).not.toBe(first);
  const panel = page.locator('.main-content');
  const secondPosition = await panel.evaluate(element => {
    element.scrollTop = 240;
    return element.scrollTop;
  });
  expect(secondPosition).toBeGreaterThan(0);
  await page.goBack();
  await expect(list.locator('.catalog-server-title').first()).toHaveAttribute('href', first!);
  const firstPosition = await page.evaluate(() => history.state.routeScroll.panelY);
  await expect.poll(() => panel.evaluate(element => element.scrollTop)).toBe(firstPosition);
  await page.goForward();
  await expect(list.locator('.catalog-server-title').first()).toHaveAttribute('href', second!);
  await expect.poll(() => panel.evaluate(element => element.scrollTop)).toBe(secondPosition);
  await page.goBack();
  await expect(list.locator('.catalog-server-title').first()).toHaveAttribute('href', first!);
  const search = page.getByRole('searchbox', { name: 'Search servers' });
  await search.fill('Retell AI ChatGPT App');
  await expect(list.getByRole('link', { name: 'Retell AI ChatGPT App', exact: true })).toBeVisible();
  await expect(page.locator('[data-deferred-mount]')).toBeVisible();
  expect(await list.locator('li').count()).toBeLessThanOrEqual(50);
  await search.press('Tab');
  await expect(page.locator('[data-deferred-mount]')).toHaveCount(0);
  await expect(list.getByRole('link', { name: 'Retell AI ChatGPT App', exact: true })).toBeVisible();
  await expect(search).toHaveValue('Retell AI ChatGPT App');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('hydrated deep-linked catalog pages navigate immediately and keep terminal keyboard focus without downloading the static index', async ({ page }) => {
  const indexRequests: string[] = [];
  page.on('request', request => { if (/catalog-row-index-.*\.json$/.test(request.url())) indexRequests.push(request.url()); });
  await page.goto('/catalog?page=999999');
  await expect(page.locator('[data-deferred-mount]')).toHaveCount(0);
  const total = Number(await page.locator('.catalog-results-count strong').textContent());
  const last = Math.ceil(total / 50);
  const pageLabel = page.locator('[data-catalog-page-label]');
  const label = (number: number) => `Results ${(number - 1) * 50 + 1}–${Math.min(total, number * 50)} · Page ${number} of ${last}`;
  expect(last).toBeGreaterThan(3);
  await expect(page).toHaveURL(new RegExp(`\\?page=${last}$`));
  await expect(pageLabel).toHaveText(label(last));
  expect(indexRequests).toHaveLength(0);
  const previous = page.getByRole('button', { name: 'Previous', exact: true });
  const next = page.getByRole('button', { name: 'Next', exact: true });
  await expect(next).toBeDisabled();
  // Intentional page movements each belong in history. A second activation
  // on the still-rendered old page during a pending route is a duplicate,
  // not a new page movement; wait for the real first page to commit.
  await previous.press('Enter');
  await expect(page).toHaveURL(new RegExp(`\\?page=${last - 1}$`));
  await expect(pageLabel).toHaveText(label(last - 1));
  await previous.press('Enter');
  await expect(page).toHaveURL(new RegExp(`\\?page=${last - 2}$`));
  await expect(pageLabel).toHaveText(label(last - 2));
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`\\?page=${last - 1}$`));
  await expect(pageLabel).toHaveText(label(last - 1));
  const panel = page.locator('.main-content');
  await next.focus();
  const outgoingScroll = await panel.evaluate(element => { element.scrollTop = 180; return element.scrollTop; });
  expect(outgoingScroll).toBeGreaterThan(0);
  await next.press('Enter');
  await expect(page).toHaveURL(new RegExp(`\\?page=${last}$`));
  await expect(pageLabel).toHaveText(label(last));
  await expect(next).toBeDisabled();
  await expect(previous).toBeFocused();
  await expect.poll(() => panel.evaluate(element => element.scrollTop)).toBe(0);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`\\?page=${last - 1}$`));
  await expect(pageLabel).toHaveText(label(last - 1));
  await expect.poll(() => panel.evaluate(element => element.scrollTop)).toBe(outgoingScroll);
  expect(indexRequests).toHaveLength(0);
});
