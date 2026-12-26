import type { CatalogListingSourceKind, CatalogServer } from '../types/catalog';
import type { CapabilityInventorySectionV1 } from '../types/capabilityInventory';
import { CATALOG_BADGE_FRESHNESS_MS, getCatalogBadgePresentation, type CatalogProbeOutcome } from './badges';
import { formatCatalogAuth, formatCatalogTransport, formatProtocolEra, getCatalogServerPath } from './catalogSeo';
import { getPreferredCatalogEndpoint } from './clientSetup';
import { getSubmissionEndpointError } from './catalogSubmission';
import { redactStandaloneCredentials } from './capabilityInventory';
import { isSensitiveQueryKey } from './urlUtils';
import { serverActionPaths } from './serverNextSteps';

export const MAX_COMPARISON_SERVERS = 3;

/** Only the existing catalog IDs may enter a shareable comparison. The profile
 * itself is always first; unknown IDs, duplicates and every other param vanish. */
export function resolveComparisonServers(base: CatalogServer, params: URLSearchParams, catalog: readonly CatalogServer[]): CatalogServer[] {
  const available = new Map(catalog.map(server => [server.id, server]));
  const selected = [base];
  for (const id of params.getAll('compare').slice(0, 12)) {
    const server = available.get(id);
    if (!server || selected.some(item => item.id === server.id)) continue;
    selected.push(server);
    if (selected.length === MAX_COMPARISON_SERVERS) break;
  }
  return selected;
}

export const comparisonParams = (servers: readonly CatalogServer[]) =>
  new URLSearchParams(servers.slice(0, MAX_COMPARISON_SERVERS).map(server => ['compare', server.id]));

export const comparisonPath = (servers: readonly CatalogServer[]) =>
  `${getCatalogServerPath(servers[0].id)}?${comparisonParams(servers)}`;

const looksCredentialBearing = (value: string) => redactStandaloneCredentials(value) !== value
  || /\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(value);

/** No arbitrary, query-bearing, private, or credential-shaped URL is emitted
 * by comparison cards. For those entries, send readers to the existing profile. */
function safeEndpoint(raw: string | undefined): string | undefined {
  if (!raw || !/^https:\/\/[^/]/i.test(raw) || getSubmissionEndpointError(raw) || /[?#]/.test(raw)) return undefined;
  try {
    let decoded = raw;
    for (let pass = 0; pass <= 4; pass++) {
      if (looksCredentialBearing(decoded)
          || /[?#{}<>\s\\\p{Cc}\p{Cf}]/u.test(decoded)) return undefined;
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      if (pass === 4) return undefined;
      decoded = next;
    }
    const parts = decoded.replace(/^https:\/\/[^/]+/i, '').split('/').filter(Boolean);
    if (parts.some((part, index) => (part.includes('=') && isSensitiveQueryKey(part.split('=')[0]))
        || (index < parts.length - 1 && isSensitiveQueryKey(part)))) return undefined;
    return new URL(raw).href;
  } catch {
    return undefined;
  }
}

const SOURCE_LABELS: Record<CatalogListingSourceKind, string> = {
  publisher: 'Publisher source',
  'mcp-registry': 'MCP Registry listing',
  'client-directory': 'Client directory listing',
  'community-submission': 'Community submission',
  community: 'Community listing',
};

const OUTCOME_LABELS: Record<CatalogProbeOutcome, string> = {
  'catalog-negotiated': 'MCP negotiation completed',
  'catalog-auth-challenge': 'Authentication challenge received; no completed negotiation',
  'catalog-payment-required': 'Payment required; no completed negotiation',
  'catalog-probe-failed': 'Connection probe failed',
  'catalog-inconclusive': 'Connection probe inconclusive',
  'catalog-not-checked': 'No dated connection probe',
};

/** Counts are observations, not promises of what is available after auth. */
export function sectionEvidence(section: CapabilityInventorySectionV1<unknown>): string {
  if (section.status === 'unsupported') return 'Not advertised in this snapshot';
  if (section.status === 'unavailable') return 'Not observed (unavailable)';
  const partial = section.status === 'partial' || !section.paginationComplete || section.omittedCount > 0;
  if (partial) return `${section.retainedCount} retained of ${section.observedCount} observed; partial snapshot`;
  return `${section.observedCount} observed in complete snapshot`;
}

export function compareServerEvidence(server: CatalogServer, now = Date.now()) {
  const badge = getCatalogBadgePresentation(server, now);
  const dated = !!badge.checkedAt;
  // catalogProbeOutcome is derived from the unmerged validator record. The
  // merged authType may reflect publisher metadata, not an observed challenge.
  const recordedOutcome = server.catalogProbeOutcome;
  const outcome = dated && recordedOutcome && Object.prototype.hasOwnProperty.call(OUTCOME_LABELS, recordedOutcome)
    ? OUTCOME_LABELS[recordedOutcome] : dated ? 'No classified probe outcome retained' : OUTCOME_LABELS['catalog-not-checked'];
  const inventory = server.capabilityInventory;
  const snapshotAt = inventory ? Date.parse(inventory.observedAt) : Number.NaN;
  const datedSnapshot = Number.isFinite(snapshotAt) && snapshotAt <= now;
  const endpoint = getPreferredCatalogEndpoint(server);
  const handoff = safeEndpoint(endpoint.url) ? serverActionPaths(server) : undefined;
  return {
    id: server.id,
    name: server.name,
    category: server.category,
    profilePath: getCatalogServerPath(server.id),
    listingSource: Object.prototype.hasOwnProperty.call(SOURCE_LABELS, server.listingSource?.kind)
      ? SOURCE_LABELS[server.listingSource.kind] : 'Source not recorded',
    declaredAuth: formatCatalogAuth(server.declaredAuthType),
    declaredTransport: formatCatalogTransport(server.declaredTransport),
    outcome,
    checkedAt: badge.checkedAt,
    stale: badge.variant === 'catalog-stale',
    probeEndpoint: safeEndpoint(server.validatedUrl),
    probeEndpointWithheld: !!server.validatedUrl && !safeEndpoint(server.validatedUrl),
    observedTransport: dated ? formatCatalogTransport(server.transport) : 'Not observed',
    protocol: dated && server.protocolVersion && server.protocolEra && server.protocolEra !== 'unknown'
      ? formatProtocolEra(server.protocolEra, server.protocolVersion) : 'Not negotiated',
    browser: server.browserAccess === 'direct' ? 'Catalog records direct access'
      : server.browserAccess === 'proxy-required' ? 'Catalog records proxy required' : 'Not recorded',
    inventory: inventory ? {
      observedAt: datedSnapshot ? new Date(snapshotAt).toISOString() : undefined,
      old: datedSnapshot && now - snapshotAt >= CATALOG_BADGE_FRESHNESS_MS,
      endpoint: safeEndpoint(inventory.provenance.testedEndpoint),
      authenticated: inventory.authentication === 'authenticated',
      tools: sectionEvidence(inventory.tools),
      resources: sectionEvidence(inventory.resources),
      templates: sectionEvidence(inventory.resourceTemplates),
      prompts: sectionEvidence(inventory.prompts),
      examples: inventory.tools.items.map(tool => tool.name).filter(name => !looksCredentialBearing(name)).slice(0, 3),
    } : undefined,
    // These are normal explicit links; comparing never executes a request.
    links: handoff ? { test: handoff.test, report: handoff.report } : undefined,
  };
}
