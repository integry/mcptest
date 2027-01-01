import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, hasHorizontalScroll, test } from './fixtures';
import { handoffFixture } from '../../src/utils/releaseHandoff.fixture';

test('private release handoff accepts two report files and downloads only fixed evidence', async ({ page, externalRequests }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const response = await page.goto('/learn/release-handoff');
  expect(response?.status()).toBe(200);
  const builder = page.getByRole('region', { name: 'Release handoff builder' });
  const baseline = builder.getByLabel('Baseline report');
  const candidate = builder.getByLabel('Candidate report');
  await expect(baseline).toBeEnabled();
  await expect(builder.getByRole('button', { name: 'Build handoff' })).toBeDisabled();

  const before = handoffFixture();
  const after = handoffFixture('2026-12-02T10:00:00.000Z');
  after.transport = { type: 'legacy-sse' };
  const upload = (record: unknown) => ({
    name: 'private-report-filename.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(record)),
  });
  await baseline.setInputFiles(upload(before));
  await candidate.setInputFiles(upload(after));
  await builder.getByRole('button', { name: 'Build handoff' }).click();
  const result = builder.getByRole('region', { name: 'Release handoff result' });
  await expect(result).toContainText('Breaking: 1');
  await expect(result).toContainText('Browser');
  await expect(result).not.toContainText('private-target.invalid');
  await expect(result).not.toContainText('secret-argument');
  expect(await hasHorizontalScroll(page)).toBe(false);
  const a11y = await new AxeBuilder({ page }).include('[aria-label="Release handoff builder"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(a11y.violations.filter(item => item.impact === 'serious' || item.impact === 'critical')).toEqual([]);

  const downloadEvent = page.waitForEvent('download');
  await result.getByRole('button', { name: 'Download Markdown handoff' }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe('mcptest-release-handoff.md');
  const text = await readFile((await download.path())!, 'utf8');
  expect(text).toContain('Breaking: 1');
  expect(text).not.toMatch(/secret-|private-target\.invalid|private-report-filename/);

  await candidate.setInputFiles(upload({ schemaVersion: 'invalid-secret' }));
  await expect(result).toHaveCount(0);
  await builder.getByRole('button', { name: 'Build handoff' }).click();
  await expect(builder.getByRole('alert')).toContainText('Candidate: File is not a supported mcptest v2 JSON report');
  await expect(builder.getByRole('alert')).not.toContainText('invalid-secret');
  await builder.getByRole('button', { name: 'Clear' }).click();
  await expect(builder.getByRole('alert')).toHaveCount(0);
  await expect(builder.getByRole('button', { name: 'Build handoff' })).toBeDisabled();
  expect(externalRequests).toEqual([]);
});
