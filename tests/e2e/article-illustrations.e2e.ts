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
