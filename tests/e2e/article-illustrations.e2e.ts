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
        const image = figure.getByRole('img', { name: /buffered progress/i });
        await image.scrollIntoViewIfNeeded();
        await expect(figure.locator('figcaption')).toContainText('streaming Lambda function URL');
        const expected = width < 768 ? [640, 360] : [1200, 700];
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
  ['mcp-explained-for-everyone', 'host-client-server'],
  ['connect-remote-mcp-server', 'oauth-round-trip'],
  ['mcp-vs-api-vs-function-calling', 'one-server-many-hosts'],
  ['remote-vs-local', 'http-session-lifecycles'],
  ['deploy-remote-mcp-server', 'public-request-path'],
  ['mcp-error-connection-closed', 'disconnect-evidence'],
  ['mcp-error-request-timed-out', 'deadline-timeline'],
  ['mcp-session-not-found-after-deploy', 'state-placement'],
  ['designing-production-mcp-server', 'shared-workflow-state'],
  ['mcp-long-running-tools', 'deadline-versus-idle'],
  ['mcp-tool-annotations-and-client-retries', 'lost-reply-retry'],
  ['mcp-tool-output-schemas-and-structured-content', 'two-result-channels'],
] as const;

for (const { width, javascriptEnabled } of [
  { width: 320, javascriptEnabled: false },
  { width: 1440, javascriptEnabled: true },
]) {
  test.describe(`new guide illustrations at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, javaScriptEnabled: javascriptEnabled });

    for (const [slug, art] of additionalIllustrations) {
      test(`${slug}/${art} renders its caption and responsive image`, async ({ page }) => {
        await page.goto(slug === 'remote-vs-local' ? '/docs/remote-vs-local/' : `/learn/${slug}`);
        if (javascriptEnabled) {
          await page.keyboard.press('Shift');
          await expect(page.locator('.seo-shell-fallback')).toHaveCount(0);
        }
        const figure = page.locator('.reading-prose figure.reading-figure--image').filter({
          has: page.locator(`img[src$="/${art}.webp"]`),
        });
        await expect(figure).toHaveCount(1);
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
        const geometry = await figure.evaluate(async element => {
          await document.fonts.ready;
          const picture = element.querySelector('img')!.getBoundingClientRect();
          const boxes = Array.from(element.querySelectorAll('.reading-diagram-labels span'),
            label => label.getBoundingClientRect());
          return {
            contained: boxes.every(box => box.width > 0 && box.left >= picture.left - 1
              && box.right <= picture.right + 1 && box.top >= picture.top - 1 && box.bottom <= picture.bottom + 1),
            intersect: boxes.some((a, i) => boxes.slice(i + 1).some(b =>
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5
              && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5)),
          };
        });
        expect(geometry).toEqual({ contained: true, intersect: false });
      });
    }
  });
}

test.describe('meaning-bearing labels are visible on the narrow figure', () => {
  test.use({ viewport: { width: 320, height: 900 }, javaScriptEnabled: false });

  test('shows the three integration paths without needing the caption', async ({ page }) => {
    await page.goto('/learn/should-you-build-mcp-server');
    const diagram = page.locator('.reading-diagram');
    await diagram.scrollIntoViewIfNeeded();
    const labels = await diagram.locator('.reading-diagram-labels span').allTextContents();
    expect(labels).toEqual(expect.arrayContaining(['HTTP API', 'One host: direct call / plugin', 'MCP server', 'Many MCP hosts']));
    const layout = await diagram.evaluate(async element => {
      await document.fonts.ready;
      await element.querySelector('img')?.decode();
      const bounds = element.getBoundingClientRect();
      const boxes = Array.from(element.querySelectorAll('.reading-diagram-labels span'), label => label.getBoundingClientRect());
      return {
        allInside: boxes.every(box => box.width > 0 && box.left >= bounds.left - 1 && box.right <= bounds.right + 1
          && box.top >= bounds.top - 1 && box.bottom <= bounds.bottom + 1),
        anyOverlap: boxes.some((a, i) => boxes.slice(i + 1).some(b =>
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5
          && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5)),
      };
    });
    expect(layout).toEqual({ allInside: true, anyOverlap: false });
  });
});
