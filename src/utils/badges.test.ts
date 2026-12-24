import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import catalogValidation from '../data/catalogValidation.json';
import {
  BADGE_DEFINITIONS,
  BADGE_VARIANTS,
  CATALOG_BADGE_FRESHNESS_MS,
  getCatalogBadgePresentation,
  getCatalogProbeOutcome,
  renderCatalogBadgeSvg,
  type CatalogBadgeEvidence,
  createBadgeSnippets,
  createCatalogBadgeSnippets,
  createPublishedReportBadgeSnippets,
  createReportBadgeSnippets,
  getBadgeVariantForResult,
  getCatalogBadgeUrl,
  getCatalogBadgeVariant,
  getPublishedReportBadgeUrl,
  getReportUrl,
  getStaticBadgeUrl,
  renderBadgeSvg,
} from './badges';
import type { ReleaseReadinessStatus } from './releaseReadiness';
import { readStylesheet } from '../styles/readStylesheet';

describe('badge selection by result', () => {
  it.each<[ReleaseReadinessStatus, string]>([
    ['ready', 'ready'],
    ['review', 'review'],
    ['blocked', 'blocked'],
    ['unknown', 'unknown'],
    ['authorization-required', 'auth required'],
  ])('maps the %s release status to its own badge', (status, message) => {
    const variant = getBadgeVariantForResult(status);
    expect(variant).toBe(status);
    expect(BADGE_DEFINITIONS[variant].message).toBe(message);
    expect(renderBadgeSvg(variant)).toContain(`<title>mcptest.io: ${message}</title>`);
  });

  it('falls back to the neutral badge without a result', () => {
    expect(getBadgeVariantForResult(undefined)).toBe('neutral');
    expect(getBadgeVariantForResult('passed' as ReleaseReadinessStatus)).toBe('neutral');
    expect(getBadgeVariantForResult('catalog-negotiated' as ReleaseReadinessStatus)).toBe('neutral');
    expect(renderBadgeSvg('neutral')).toContain('<title>tested on: mcptest.io</title>');
  });

  it('uses the semantic design-token colors', () => {
    const css = readStylesheet('tokens');
    const token = (name: string) => css.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))?.[1];
    expect(BADGE_DEFINITIONS.ready.color).toBe(token('success-color'));
    expect(BADGE_DEFINITIONS.blocked.color).toBe(token('danger-color'));
    expect(BADGE_DEFINITIONS.review.color).toBe(token('warning-color'));
    expect(BADGE_DEFINITIONS['authorization-required'].color).toBe(token('warning-color'));
    expect(BADGE_DEFINITIONS.unknown.color).toBe(token('secondary-color'));
    expect(BADGE_DEFINITIONS['payment-required'].color).toBe(token('info-color'));
  });

});

describe('catalog connection-probe badges', () => {
  const checkedAt = '2026-12-01T12:00:00.000Z';
  const now = Date.parse(checkedAt) + 60_000;
  const evidence: CatalogBadgeEvidence = { status: 'online', checkedAt };
  const catalogVariant = (fields: Partial<CatalogBadgeEvidence>) => getCatalogBadgeVariant({ ...evidence, ...fields }, now);

  it('uses a distinct vocabulary for bounded observations, never release decisions', () => {
    expect(getCatalogBadgeVariant(undefined, now)).toBe('catalog-not-checked');
    expect(catalogVariant({ protocolVersion: '2025-11-25', authType: 'none' })).toBe('catalog-negotiated');
    expect(catalogVariant({ protocolVersion: '2026-07-28', authType: 'oauth' })).toBe('catalog-negotiated');
    expect(catalogVariant({ requiresOAuth: true, authType: 'oauth' })).toBe('catalog-auth-challenge');
    expect(catalogVariant({ authType: 'api-key' })).toBe('catalog-auth-challenge');
    expect(catalogVariant({ authType: 'unknown' })).toBe('catalog-inconclusive');
    expect(catalogVariant({ authType: 'none' })).toBe('catalog-inconclusive');
    expect(catalogVariant({ status: 'offline', protocolVersion: '2025-11-25' })).toBe('catalog-probe-failed');
    expect(catalogVariant({ status: 'unknown' })).toBe('catalog-inconclusive');
    expect(catalogVariant({ responseClass: 'payment-required' })).toBe('catalog-payment-required');
    expect(catalogVariant({ status: 'unknown', responseClass: 'bot-protection' })).toBe('catalog-inconclusive');
    expect(catalogVariant({ status: 'unknown', responseClass: 'rate-limited' })).toBe('catalog-inconclusive');
  });

  it('uses the raw validation outcome instead of auth inferred from publisher metadata', () => {
    expect(catalogVariant({ authType: 'api-key', catalogProbeOutcome: 'catalog-inconclusive' })).toBe('catalog-inconclusive');
    expect(catalogVariant({ authType: 'none', catalogProbeOutcome: 'catalog-auth-challenge' })).toBe('catalog-auth-challenge');
  });

  it('expires exactly after two weekly windows and stamps the date on dynamic badges', () => {
    const protocol = { ...evidence, protocolVersion: '2026-07-28' };
    const expires = Date.parse(checkedAt) + CATALOG_BADGE_FRESHNESS_MS;
    const fresh = getCatalogBadgePresentation(protocol, expires - 1);
    expect(fresh).toEqual({ variant: 'catalog-negotiated', checkedAt, freshForMs: 1 });
    expect(renderCatalogBadgeSvg(fresh)).toContain('<title>mcptest.io catalog: MCP negotiated · 2026-12-01</title>');
    const stale = getCatalogBadgePresentation(protocol, expires);
    expect(stale).toEqual({ variant: 'catalog-stale', checkedAt, freshForMs: 0 });
    expect(renderCatalogBadgeSvg(stale)).toContain('<title>mcptest.io catalog: stale probe · 2026-12-01</title>');
    expect(renderCatalogBadgeSvg(stale)).not.toContain('MCP negotiated');
    expect(getCatalogBadgeVariant({ ...protocol, status: 'offline' }, expires)).toBe('catalog-stale');
  });

  it.each([undefined, '', 'not-a-date', '2026-02-31T12:00:00Z', '2026-12-02T00:00:00.000Z', '<svg>', '2026-12-01'])(
    'does not claim dated evidence for invalid, missing or future checkedAt (%s)', (date) => {
      const result = getCatalogBadgePresentation({ ...evidence, checkedAt: date, protocolVersion: '2026-07-28' }, now);
      expect(result).toEqual({ variant: 'catalog-not-checked', freshForMs: 0 });
      expect(renderCatalogBadgeSvg(result)).toContain('<title>mcptest.io catalog: no dated probe</title>');
    },
  );

  it('every bundled result maps to a scoped probe outcome and has a canonical timestamp', () => {
    for (const entry of catalogValidation as CatalogBadgeEvidence[]) {
      const result = getCatalogBadgePresentation(entry, Date.parse(entry.checkedAt!));
      expect(result.variant).toBe(getCatalogProbeOutcome(entry));
      expect(result.variant).not.toBe('catalog-not-checked');
      expect(result.checkedAt).toBe(new Date(entry.checkedAt!).toISOString());
    }
  });

});

describe('static badge assets', () => {
  it.each(BADGE_VARIANTS)('public/badge asset for %s matches the renderer', (variant) => {
    const file = readFileSync(resolve(`public/badge/${BADGE_DEFINITIONS[variant].file}.svg`), 'utf8');
    expect(file).toBe(renderBadgeSvg(variant));
    expect(file).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"[^>]* role="img" aria-label="[^"]+">/);
    expect(file).not.toContain('<script');
    expect(file.length).toBeLessThan(1500);
  });
});

describe('badge snippets', () => {
  const endpoint = 'https://example.com/mcp?team=a b&x=(1)';
  const encoded = 'https%3A%2F%2Fexample.com%2Fmcp%3Fteam%3Da%20b%26x%3D(1)';

  it('builds the canonical report URL with the endpoint percent-encoded', () => {
    expect(getReportUrl(endpoint)).toBe(`https://mcptest.io/report/${encoded}`);
    expect(decodeURIComponent(getReportUrl(endpoint).slice('https://mcptest.io/report/'.length))).toBe(endpoint);
  });

  it('generates Markdown, HTML and reStructuredText that link to the report', () => {
    const snippets = createReportBadgeSnippets(endpoint, 'ready');
    const markdownUrl = `https://mcptest.io/report/${encoded.replace('(', '%28').replace(')', '%29')}`;
    expect(snippets.markdown).toBe(`[![mcptest.io: ready](https://mcptest.io/badge/ready.svg)](${markdownUrl})`);
    expect(snippets.html).toBe(`<a href="https://mcptest.io/report/${encoded}"><img src="https://mcptest.io/badge/ready.svg" alt="mcptest.io: ready"></a>`);
    expect(snippets.restructuredText).toBe([
      '.. image:: https://mcptest.io/badge/ready.svg',
      '   :alt: mcptest.io: ready',
      `   :target: https://mcptest.io/report/${encoded}`,
    ].join('\n'));
  });

  it('escapes markup characters in HTML and Markdown snippets', () => {
    const snippets = createBadgeSnippets({
      imageUrl: 'https://mcptest.io/badge/mcptest.svg',
      linkUrl: 'https://mcptest.io/report/a"b',
      alt: 'Tested [on] <mcptest>',
    });
    expect(snippets.html).toContain('href="https://mcptest.io/report/a&quot;b"');
    expect(snippets.html).toContain('alt="Tested [on] &lt;mcptest&gt;"');
    expect(snippets.markdown).toContain('[![Tested \\[on\\] <mcptest>]');
  });

  it('points published report snippets at the live report badge and the canonical report URL', () => {
    expect(getPublishedReportBadgeUrl(endpoint)).toBe(`https://mcptest.io/badge/report/${encoded}.svg`);
    const snippets = createPublishedReportBadgeSnippets(endpoint);
    expect(snippets.markdown).toContain(`(https://mcptest.io/badge/report/${encoded.replace('(', '%28').replace(')', '%29')}.svg)`);
    expect(snippets.html).toBe(`<a href="https://mcptest.io/report/${encoded}"><img src="https://mcptest.io/badge/report/${encoded}.svg" alt="Tested on mcptest.io"></a>`);
  });

  it('points catalog snippets at the worker badge and the server profile', () => {
    expect(getCatalogBadgeUrl('my server/x')).toBe('https://mcptest.io/badge/server/my%20server%2Fx.svg');
    expect(getStaticBadgeUrl('review', '')).toBe('/badge/review.svg');
    expect(createCatalogBadgeSnippets('context7').markdown).toBe(
      '[![Catalog connection probe on mcptest.io](https://mcptest.io/badge/server/context7.svg)](https://mcptest.io/servers/context7/)'
    );
  });
});
