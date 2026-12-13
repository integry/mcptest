import { expect, test } from './fixtures';

for (const width of [320, 1440]) {
  for (const javascriptEnabled of [false, true]) {
    test.describe(`guide illustration at ${width}px, JS ${javascriptEnabled ? 'on' : 'off'}`, () => {
      test.use({ viewport: { width, height: 900 }, javaScriptEnabled: javascriptEnabled });

      test('has a decoded, captioned image within the reading column', async ({ page }) => {
        await page.goto('/learn/deploy-remote-mcp-server-on-aws-lambda');
        if (javascriptEnabled) {
          await page.keyboard.press('Shift');
          await expect(page.locator('.seo-shell-fallback')).toHaveCount(0);
        }
        const figure = page.locator('.reading-prose figure.reading-figure--image');
        const image = figure.getByRole('img', { name: /buffered response/i });
        await image.scrollIntoViewIfNeeded();
        await expect(figure.locator('figcaption')).toContainText('streaming Lambda function URL');
        const expected = width < 768 ? [640, 780] : [1200, 700];
        await expect.poll(() => image.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]))
          .toEqual(expected);
        const bounds = await image.boundingBox();
        expect(bounds?.x).toBeGreaterThanOrEqual(0);
        expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(width);
        expect((bounds?.width ?? 0) / (bounds?.height ?? 1)).toBeCloseTo(expected[0] / expected[1], 1);
      });
    });
  }
}

const additionalIllustrations = [
  ['mcp-long-running-tools', 'task-or-job'],
  ['mcp-oauth-2-1-reference', 'metadata-chain'],
  ['mcp-tool-errors-agents-can-act-on', 'failure-channel'],
  ['which-mcp-tool-changes-break-clients', 'compatibility-choices'],
  ['make-mcp-server-discoverable', 'discovery-start-points'],
  ['how-to-vet-an-mcp-server', 'limited-pilot'],
  ['remote-mcp-server-with-express', 'middleware-order'],
  ['test-mcp-server-with-curl-and-postman', 'choose-curl-sequence'],
] as const;

for (const { width, javascriptEnabled } of [
  { width: 320, javascriptEnabled: false },
  { width: 1440, javascriptEnabled: true },
]) {
  test.describe(`new guide illustrations at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, javaScriptEnabled: javascriptEnabled });

    for (const [slug, art] of additionalIllustrations) {
      test(`${slug} renders its caption and responsive image`, async ({ page }) => {
        await page.goto(`/learn/${slug}`);
        if (javascriptEnabled) {
          await page.keyboard.press('Shift');
          await expect(page.locator('.seo-shell-fallback')).toHaveCount(0);
        }
        const figure = page.locator('.reading-prose figure.reading-figure--image');
        const image = figure.getByRole('img');
        await image.scrollIntoViewIfNeeded();
        await expect(image).toHaveAttribute('alt', /\S.{20}/);
        await expect(figure.locator('figcaption')).toHaveText(/\S.{20}/);
        const suffix = width === 320 ? '-compact' : '';
        await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
          .toBe(width === 320 ? 640 : 1200);
        const measured = await image.evaluate((img: HTMLImageElement) => ({
          path: new URL(img.currentSrc).pathname,
          right: img.getBoundingClientRect().right,
        }));
        expect(measured.path).toBe(`/article-images/${slug}/${art}${suffix}.webp`);
        expect(measured.right).toBeLessThanOrEqual(width);
      });
    }
  });
}
