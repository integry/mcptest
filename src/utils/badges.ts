import type { ReleaseReadinessStatus } from './releaseReadiness';
import type { CatalogServerStatus } from '../types/catalog';

// This module is shared by the React app, the SEO prerender script, and the
// main Cloudflare Worker (bundled by wrangler). Keep it free of runtime
// imports so the worker bundle stays small.

export const BADGE_SITE_URL = 'https://mcptest.io';

/** An observed catalog connection-probe outcome, not a release decision. */
export type CatalogProbeOutcome =
  | 'catalog-negotiated'
  | 'catalog-auth-challenge'
  | 'catalog-payment-required'
  | 'catalog-probe-failed'
  | 'catalog-inconclusive'
  | 'catalog-not-checked';
export type CatalogBadgeVariant = CatalogProbeOutcome | 'catalog-stale';

/** Release, neutral, published-report watch and distinct catalog badge variants. */
export type BadgeVariant = ReleaseReadinessStatus | 'neutral' | 'breaking-change' | 'payment-required' | CatalogBadgeVariant;

interface BadgeDefinition {
  label: string;
  message: string;
  /** Right-hand segment color, taken from the light-theme semantic tokens in src/styles/tokens.css. */
  color: string;
  /** File name under public/badge/. */
  file: string;
}

const LABEL_COLOR = '#555';

export const BADGE_DEFINITIONS: Record<BadgeVariant, BadgeDefinition> = {
  neutral: { label: 'tested on', message: 'mcptest.io', color: '#167a2c', file: 'mcptest' },
  ready: { label: 'mcptest.io', message: 'ready', color: '#167a2c', file: 'ready' },
  review: { label: 'mcptest.io', message: 'review', color: '#975300', file: 'review' },
  'authorization-required': {
    label: 'mcptest.io',
    message: 'auth required',
    color: '#975300',
    file: 'authorization-required',
  },
  blocked: { label: 'mcptest.io', message: 'blocked', color: '#c42b2b', file: 'blocked' },
  unknown: { label: 'mcptest.io', message: 'unknown', color: '#6b746f', file: 'unknown' },
  'breaking-change': { label: 'mcptest.io', message: 'breaking change', color: '#c42b2b', file: 'breaking-change' },
  'payment-required': { label: 'mcptest.io', message: 'payment required', color: '#0b6f8a', file: 'payment-required' },
  'catalog-negotiated': { label: 'mcptest.io catalog', message: 'MCP negotiated', color: '#0b6f8a', file: 'catalog-negotiated' },
  'catalog-auth-challenge': { label: 'mcptest.io catalog', message: 'auth challenge', color: '#975300', file: 'catalog-auth-challenge' },
  'catalog-payment-required': { label: 'mcptest.io catalog', message: 'payment required', color: '#0b6f8a', file: 'catalog-payment-required' },
  'catalog-probe-failed': { label: 'mcptest.io catalog', message: 'probe failed', color: '#c42b2b', file: 'catalog-probe-failed' },
  'catalog-inconclusive': { label: 'mcptest.io catalog', message: 'inconclusive', color: '#6b746f', file: 'catalog-inconclusive' },
  'catalog-not-checked': { label: 'mcptest.io catalog', message: 'no dated probe', color: '#6b746f', file: 'catalog-not-checked' },
  'catalog-stale': { label: 'mcptest.io catalog', message: 'stale probe', color: '#6b746f', file: 'catalog-stale' },
};

export const BADGE_VARIANTS = Object.keys(BADGE_DEFINITIONS) as BadgeVariant[];

/** Selects only a release decision. A catalog result is never a release result. */
export const getBadgeVariantForResult = (status: ReleaseReadinessStatus | undefined): BadgeVariant => (
  status === 'ready' || status === 'review' || status === 'blocked'
    || status === 'unknown' || status === 'authorization-required' ? status : 'neutral'
);

/** The bounded fields read from an actual catalog validation result, not a seed. */
export interface CatalogBadgeEvidence {
  status: CatalogServerStatus;
  checkedAt?: string;
  requiresOAuth?: boolean;
  authType?: string;
  protocolVersion?: string;
  responseClass?: string;
  /** Preserves the raw probe outcome when merging a result with publisher data. */
  catalogProbeOutcome?: CatalogProbeOutcome;
}

/** Classify the observed connection probe independently of time and presentation. */
export const getCatalogProbeOutcome = (evidence: CatalogBadgeEvidence | undefined): CatalogProbeOutcome => {
  if (!evidence) return 'catalog-not-checked';
  if (evidence.responseClass === 'bot-protection' || evidence.responseClass === 'rate-limited') {
    return 'catalog-inconclusive';
  }
  if (evidence.status === 'offline') return 'catalog-probe-failed';
  if (evidence.status !== 'online') return 'catalog-inconclusive';
  if (evidence.protocolVersion) return 'catalog-negotiated';
  if (evidence.responseClass === 'payment-required') return 'catalog-payment-required';
  if (evidence.requiresOAuth || ['oauth', 'bearer-token', 'api-token', 'api-key'].includes(evidence.authType ?? '')) {
    return 'catalog-auth-challenge';
  }
  return 'catalog-inconclusive';
};

// The catalog's scheduled revalidation runs weekly. Treat two missed weekly
// windows as stale, rather than representing old evidence as current health.
export const CATALOG_BADGE_FRESHNESS_MS = 14 * 24 * 60 * 60 * 1000;

export interface CatalogBadgePresentation {
  variant: CatalogBadgeVariant;
  /** Canonical UTC timestamp; missing, malformed and future dates are unverified. */
  checkedAt?: string;
  /** Time before fresh evidence must expire from caches. */
  freshForMs: number;
}

export const getCatalogBadgePresentation = (
  evidence: CatalogBadgeEvidence | undefined,
  now = Date.now(),
): CatalogBadgePresentation => {
  const raw = evidence?.checkedAt;
  // The validator emits ISO UTC timestamps. Reject invalid/normalized calendar
  // dates, and never render arbitrary date strings from source data as SVG.
  if (!raw || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(raw)) {
    return { variant: 'catalog-not-checked', freshForMs: 0 };
  }
  const timestamp = Date.parse(raw);
  if (!Number.isFinite(timestamp) || timestamp > now) {
    return { variant: 'catalog-not-checked', freshForMs: 0 };
  }
  const checkedAt = new Date(timestamp).toISOString();
  if (raw !== checkedAt && raw !== checkedAt.replace('.000Z', 'Z')) {
    return { variant: 'catalog-not-checked', freshForMs: 0 };
  }
  const freshForMs = Math.max(0, CATALOG_BADGE_FRESHNESS_MS - (now - timestamp));
  const recordedOutcome = evidence?.catalogProbeOutcome;
  const outcome = typeof recordedOutcome === 'string' && recordedOutcome !== 'catalog-not-checked'
    && recordedOutcome.startsWith('catalog-') && Object.prototype.hasOwnProperty.call(BADGE_DEFINITIONS, recordedOutcome)
    ? recordedOutcome : getCatalogProbeOutcome(evidence);
  const variant = freshForMs === 0 ? 'catalog-stale' : outcome;
  return { variant, checkedAt, freshForMs };
};

export const getCatalogBadgeVariant = (evidence: CatalogBadgeEvidence | undefined, now = Date.now()): CatalogBadgeVariant => (
  getCatalogBadgePresentation(evidence, now).variant
);

/** Shared React and prerender copy: the preview is a snapshot, not an SLA or live check. */
export const getCatalogBadgeDescription = (presentation: CatalogBadgePresentation): string => (
  'This badge follows mcptest.io’s bundled catalog connection probe, not a release-readiness report. '
  + (presentation.checkedAt
    ? `Preview based on the probe recorded at ${presentation.checkedAt} (UTC). `
    : 'No dated connection probe is available for this preview. ')
  + 'Embedded badges show the check date and flag results as stale after 14 days. Negotiation alone does not establish tool access, correctness or client compatibility.'
);

// Approximate Verdana 11px advance widths, matching the font shields.io uses.
const CHARACTER_WIDTHS: Record<string, number> = {
  ' ': 3.9, '.': 3.9, '-': 4.9,
  a: 6.7, b: 6.9, c: 5.8, d: 6.9, e: 6.7, f: 3.9, g: 6.9, h: 7.0, i: 3.0, j: 3.8,
  k: 6.5, l: 3.0, m: 10.7, n: 7.0, o: 6.7, p: 6.9, q: 6.9, r: 4.7, s: 5.7, t: 4.3,
  u: 7.0, v: 6.5, w: 9.0, x: 6.5, y: 6.5, z: 5.8,
};

const textWidth = (text: string) => Math.round(
  [...text].reduce((total, character) => total + (CHARACTER_WIDTHS[character] ?? 7.0), 0)
);

const escapeXml = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

/** Accessible name for a badge, e.g. "mcptest.io: ready". */
export const getBadgeTitle = (variant: BadgeVariant) => {
  const { label, message } = BADGE_DEFINITIONS[variant];
  return `${label}: ${message}`;
};

/** Pixel width of a variant's badge; its height is always 20. */
export const getBadgeWidth = (variant: BadgeVariant): number => {
  const { label, message } = BADGE_DEFINITIONS[variant];
  return textWidth(label) + 10 + textWidth(message) + 10;
};

/** Width of a static badge (`/badge/<variant>.svg`, see getStaticBadgeUrl), or undefined for live badges. */
export const getStaticBadgeWidth = (src: string): number | undefined => {
  const file = src.match(/\/badge\/([\w-]+)\.svg$/)?.[1];
  const variant = BADGE_VARIANTS.find(candidate => BADGE_DEFINITIONS[candidate].file === file);
  return variant ? getBadgeWidth(variant) : undefined;
};

/** Renders a flat shields.io-style badge using system fonts and a <title> for screen readers. */
export const renderBadgeSvg = (variant: BadgeVariant): string => renderBadge(BADGE_DEFINITIONS[variant]);

/** Dynamic catalog embeddings include the date on the image itself. The
 * profile preview uses the same outcome, with its exact timestamp in text. */
export const renderCatalogBadgeSvg = ({ variant, checkedAt }: CatalogBadgePresentation): string => {
  const definition = BADGE_DEFINITIONS[variant];
  return renderBadge({
    ...definition,
    message: checkedAt ? `${definition.message} · ${checkedAt.slice(0, 10)}` : definition.message,
  });
};

const renderBadge = ({ label, message, color }: BadgeDefinition): string => {
  const labelTextWidth = textWidth(label);
  const messageTextWidth = textWidth(message);
  const labelWidth = labelTextWidth + 10;
  const messageWidth = messageTextWidth + 10;
  const width = labelWidth + messageWidth;
  const title = escapeXml(`${label}: ${message}`);
  const labelX = labelWidth / 2;
  const messageX = labelWidth + messageWidth / 2;
  const text = (value: string, x: number, length: number) => (
    `<text x="${x}" y="15" fill="#010101" fill-opacity=".3" textLength="${length}">${escapeXml(value)}</text>`
    + `<text x="${x}" y="14" textLength="${length}">${escapeXml(value)}</text>`
  );
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="${title}">`,
    `<title>${title}</title>`,
    '<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>',
    `<clipPath id="r"><rect width="${width}" height="20" rx="3" fill="#fff"/></clipPath>`,
    `<g clip-path="url(#r)"><rect width="${labelWidth}" height="20" fill="${LABEL_COLOR}"/><rect x="${labelWidth}" width="${messageWidth}" height="20" fill="${color}"/><rect width="${width}" height="20" fill="url(#s)"/></g>`,
    '<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="11">',
    text(label, labelX, labelTextWidth),
    text(message, messageX, messageTextWidth),
    '</g>',
    '</svg>',
    '',
  ].join('\n');
};

/** URL of the static badge asset served from public/badge/. */
export const getStaticBadgeUrl = (variant: BadgeVariant, siteUrl = BADGE_SITE_URL) => (
  `${siteUrl}/badge/${BADGE_DEFINITIONS[variant].file}.svg`
);

/** URL of the worker-served badge for a catalog server. */
export const getCatalogBadgeUrl = (serverId: string, siteUrl = BADGE_SITE_URL) => (
  `${siteUrl}/badge/server/${encodeURIComponent(serverId)}.svg`
);

/** URL of the worker-served badge that follows the latest published report for an endpoint. */
export const getPublishedReportBadgeUrl = (endpoint: string, siteUrl = BADGE_SITE_URL) => (
  `${siteUrl}/badge/report/${encodeURIComponent(endpoint)}.svg`
);

/** Canonical public report URL for an endpoint, matching ReportView's /report/<encoded> route. */
export const getReportUrl = (endpoint: string, siteUrl = BADGE_SITE_URL) => (
  `${siteUrl}/report/${encodeURIComponent(endpoint)}`
);

/** Canonical catalog profile URL, matching the prerendered /servers/<id>/ page. */
export const getServerProfileUrl = (serverId: string, siteUrl = BADGE_SITE_URL) => (
  `${siteUrl}/servers/${encodeURIComponent(serverId)}/`
);

export interface BadgeSnippets {
  markdown: string;
  html: string;
  restructuredText: string;
}

const escapeMarkdownText = (value: string) => value.replace(/([\\[\]])/g, '\\$1');
// Markdown destinations break on whitespace and unbalanced parentheses.
const escapeMarkdownUrl = (value: string) => value
  .replace(/ /g, '%20')
  .replace(/\(/g, '%28')
  .replace(/\)/g, '%29');

/** Builds copyable embed snippets for a badge image that links to a report page. */
export const createBadgeSnippets = ({
  imageUrl,
  linkUrl,
  alt,
}: {
  imageUrl: string;
  linkUrl: string;
  alt: string;
}): BadgeSnippets => ({
  markdown: `[![${escapeMarkdownText(alt)}](${escapeMarkdownUrl(imageUrl)})](${escapeMarkdownUrl(linkUrl)})`,
  html: `<a href="${escapeXml(linkUrl)}"><img src="${escapeXml(imageUrl)}" alt="${escapeXml(alt)}"></a>`,
  restructuredText: [
    `.. image:: ${imageUrl}`,
    `   :alt: ${alt.replace(/\s+/g, ' ')}`,
    `   :target: ${linkUrl}`,
  ].join('\n'),
});

/** Snippets for a live report: the static result badge linking to the report for the endpoint. */
export const createReportBadgeSnippets = (endpoint: string, variant: BadgeVariant) => createBadgeSnippets({
  imageUrl: getStaticBadgeUrl(variant),
  linkUrl: getReportUrl(endpoint),
  alt: getBadgeTitle(variant),
});

/** Snippets for a published report: the live badge that follows the latest published snapshot. */
export const createPublishedReportBadgeSnippets = (endpoint: string) => createBadgeSnippets({
  imageUrl: getPublishedReportBadgeUrl(endpoint),
  linkUrl: getReportUrl(endpoint),
  alt: 'Tested on mcptest.io',
});

/** Snippets for a catalog server: the worker badge that follows the latest validation data. */
export const createCatalogBadgeSnippets = (serverId: string) => createBadgeSnippets({
  imageUrl: getCatalogBadgeUrl(serverId),
  linkUrl: getServerProfileUrl(serverId),
  alt: 'Catalog connection probe on mcptest.io',
});
