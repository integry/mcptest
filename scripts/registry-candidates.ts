import { getSubmissionEndpointError, normalizeCatalogEndpoint } from '../src/utils/catalogSubmission';
import { isSensitiveQueryKey } from '../src/utils/urlUtils';
import { redactStandaloneCredentials } from '../src/utils/capabilityInventory';
import type { CatalogServerSeed } from '../src/types/catalog';

export const REGISTRY_ORIGIN = 'https://registry.modelcontextprotocol.io';
const REGISTRY_OFFICIAL_META = 'io.modelcontextprotocol.registry/official';
export const MAX_REGISTRY_PAGES = 20;
export const MAX_REGISTRY_PAGE_BYTES = 2 * 1024 * 1024;
const MAX_PAGE_RECORDS = 100;
const MAX_REMOTES = 50;
const MAX_PROJECTED_REMOTES = 10_000;
const MAX_DISPLAYED_MATCHES = 20;

type JsonObject = Record<string, unknown>;
const object = (value: unknown): JsonObject | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : undefined;
const sortStrings = (items: Iterable<string>) => [...new Set(items)].sort();
const byJson = <T>(a: T, b: T) => JSON.stringify(a) < JSON.stringify(b) ? -1 : JSON.stringify(a) > JSON.stringify(b) ? 1 : 0;
const looksCredentialBearing = (value: string) => redactStandaloneCredentials(value) !== value
  || /\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(value);
const validName = (value: unknown): value is string => typeof value === 'string' && value.length <= 200
  && /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/.test(value) && !looksCredentialBearing(value);
const officialMeta = (row: JsonObject | undefined) => object(object(row?._meta)?.[REGISTRY_OFFICIAL_META]);

type Remote =
  | { transport: 'streamable-http' | 'legacy-sse'; url: string; declaresHeaders: boolean }
  | { reason: string };

type Status = 'active' | 'deprecated' | 'deleted' | 'unknown';
interface RecordProjection {
  name: string;
  version: string;
  status: Status;
  latest: boolean | null;
  remotes: Remote[];
}

const remoteProjection = (raw: unknown): Remote => {
  const remote = object(raw);
  if (!remote || (remote.type !== 'streamable-http' && remote.type !== 'sse')) {
    return { reason: 'Unsupported remote transport; expected streamable-http or SSE.' };
  }
  const url = remote.url;
  if (typeof url !== 'string' || url.length > 2048 || !/^https:\/\/[^/]/i.test(url) || /[\s\\?#]/u.test(url)) {
    return { reason: 'Missing or unsafe URL (including query strings or fragments).' };
  }
  // Reject URL templates, including escaped templates. Never substitute values.
  let decoded = url;
  try {
    for (let pass = 0; pass <= 4; pass++) {
      if (/[{}<>]/u.test(decoded)) return { reason: 'Templated URL requires manual review.' };
      if (/[\s\\?#\p{Cc}\p{Cf}]/u.test(decoded)) return { reason: 'Unsafe or ambiguously encoded URL.' };
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      if (pass === 4) return { reason: 'Ambiguously encoded URL requires manual review.' };
      decoded = next;
    }
  } catch {
    return { reason: 'Malformed URL encoding.' };
  }
  if (remote.variables !== undefined && (!object(remote.variables) || Object.keys(remote.variables as JsonObject).length)) {
    return { reason: 'Remote declares URL variables; manual review required.' };
  }
  const error = getSubmissionEndpointError(url);
  if (error) return { reason: error };
  const path = decoded.replace(/^https:\/\/[^/]+/i, '').split('/').filter(Boolean);
  if (looksCredentialBearing(decoded) || looksCredentialBearing(url)
      || path.some((part, i) => (part.includes('=') && isSensitiveQueryKey(part.split('=')[0]))
        || (i < path.length - 1 && isSensitiveQueryKey(part)))) {
    return { reason: 'Potential credential-bearing URL path; manual review required.' };
  }
  return {
    transport: remote.type === 'sse' ? 'legacy-sse' : 'streamable-http',
    url: new URL(url).href,
    declaresHeaders: Array.isArray(remote.headers) && remote.headers.length > 0,
  };
};

const project = (raw: unknown): RecordProjection | undefined => {
  const row = object(raw);
  const server = object(row?.server);
  const name = server?.name;
  const version = server?.version;
  // Constrain the identity before constructing an official record link. An
  // unusual version or malformed record can be reviewed at its source instead.
  if (!validName(name) || typeof version !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,254}$/.test(version)
      || version === 'latest' || looksCredentialBearing(version)) return undefined;
  const meta = officialMeta(row);
  const status = meta?.status === 'active' || meta?.status === 'deprecated' || meta?.status === 'deleted' ? meta.status : 'unknown';
  const latest = typeof meta?.isLatest === 'boolean' ? meta.isLatest : null;
  const rawRemotes = server?.remotes;
  // Never publish arbitrary description, icons, repository URLs, credentials,
  // command arguments, auth/header values or variable/default values.
  const remotes = rawRemotes === undefined || (Array.isArray(rawRemotes) && !rawRemotes.length)
    ? [{ reason: 'No remote endpoint advertised (local packages are out of scope).' }]
    : !Array.isArray(rawRemotes) || rawRemotes.length > MAX_REMOTES
      ? [{ reason: 'Malformed or excessive remote list; manual review required.' }]
      : rawRemotes.map(remoteProjection);
  return { name, version, status, latest, remotes: [...new Map(remotes.map(remote => [JSON.stringify(remote), remote])).values()].sort(byJson) };
};

const identity = (name: string, version: string) => JSON.stringify([name, version]);
const recordUrl = (name: string, version: string) =>
  `${REGISTRY_ORIGIN}/v0.1/servers/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}`;

const append = (map: Map<string, Set<string>>, key: string | undefined, id: string) => {
  if (key === undefined) return;
  if (!map.has(key)) map.set(key, new Set());
  map.get(key)!.add(id);
};
const exactUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.username || url.password || url.hash ? undefined : url.href;
  } catch {
    return undefined;
  }
};

/** Build a review-only queue from explicitly supplied public API pages.
 * No DNS, network requests, endpoint calls, catalog edits or automatic merges.
 */
export function buildRegistryCandidateManifest(pages: readonly unknown[], seeds: readonly CatalogServerSeed[]) {
  if (!pages.length || pages.length > MAX_REGISTRY_PAGES) throw new Error(`Supply 1–${MAX_REGISTRY_PAGES} saved registry pages.`);
  const groups = new Map<string, Map<string, RecordProjection>>();
  let rowsRead = 0;
  let invalidIdentityRows = 0;
  let repeatedRows = 0;
  let projectedRemotes = 0;
  const unresolvedLatestNames = new Set<string>();
  for (const [index, raw] of pages.entries()) {
    const page = object(raw);
    const meta = object(page?.metadata);
    if (!Array.isArray(page?.servers) || page.servers.length > MAX_PAGE_RECORDS || meta?.count !== page.servers.length) {
      throw new Error(`Page ${index + 1} is not a bounded Registry v0.1 list response (maximum ${MAX_PAGE_RECORDS} records).`);
    }
    for (const row of page.servers) {
      rowsRead++;
      const projected = project(row);
      if (!projected) {
        invalidIdentityRows++;
        // If a safely identifiable name has a withheld/malformed version,
        // its latest claim can still make another version ambiguous. Do not
        // echo the invalid version or invent a partial record.
        const entry = object(row);
        const name = object(entry?.server)?.name;
        if (validName(name) && officialMeta(entry)?.isLatest === true) unresolvedLatestNames.add(name.toLowerCase());
        continue;
      }
      projectedRemotes += projected.remotes.length;
      if (projectedRemotes > MAX_PROJECTED_REMOTES) {
        throw new Error(`Too many projected remotes (maximum ${MAX_PROJECTED_REMOTES}). Review smaller batches.`);
      }
      const key = identity(projected.name, projected.version);
      if (!groups.has(key)) groups.set(key, new Map());
      const variants = groups.get(key)!;
      const fingerprint = JSON.stringify(projected);
      if (variants.has(fingerprint)) repeatedRows++;
      variants.set(fingerprint, projected);
    }
  }

  const registryNames = new Map<string, Set<string>>();
  const exactEndpoints = new Map<string, Set<string>>();
  const possibleEndpoints = new Map<string, Set<string>>();
  for (const seed of seeds) {
    if (seed.registryName) append(registryNames, seed.registryName.toLowerCase(), seed.id);
    for (const url of [seed.url, seed.browserUrl, ...(seed.alternativeEndpoints ?? []).map(endpoint => endpoint.url)]) {
      if (!url) continue;
      append(exactEndpoints, exactUrl(url), seed.id);
      // The submission normalizer deliberately conflates www, trailing slash,
      // HTTP/SSE siblings and case differences. Use only as a review signal.
      append(possibleEndpoints, normalizeCatalogEndpoint(url), seed.id);
    }
  }
  const latestClaims = new Map<string, Set<string>>();
  const candidateEndpoints = new Map<string, Set<string>>();
  for (const [key, variants] of groups) {
    for (const record of variants.values()) {
      // A non-active version can still claim isLatest. Hold an active
      // candidate when any other version (even deleted/deprecated or with
      // unknown status) claims latest in the same supplied evidence.
      if (record.latest !== true) continue;
      append(latestClaims, record.name.toLowerCase(), key);
      if (record.status !== 'active') continue;
      for (const remote of record.remotes) {
        if ('url' in remote) append(candidateEndpoints, normalizeCatalogEndpoint(remote.url), key);
      }
    }
  }

  const records = [...groups.entries()].map(([key, variants]) => {
    const record = variants.values().next().value as RecordProjection;
    const existingRegistryIds = sortStrings(registryNames.get(record.name.toLowerCase()) ?? []);
    const common = { registryName: record.name, registryVersion: record.version,
      registryUrl: recordUrl(record.name, record.version),
      existingRegistryCount: existingRegistryIds.length, existingRegistryIds: existingRegistryIds.slice(0, MAX_DISPLAYED_MATCHES) };
    // Conflicting records are held even if one was active. Never choose by
    // input order or "newer" version string: upstream status can change.
    if (variants.size > 1) return { ...common, disposition: 'conflicting-record', status: 'unknown', latest: null, remotes: [] };
    const withStatus = { ...common, status: record.status, latest: record.latest };
    if (record.status === 'deprecated' || record.status === 'deleted') return { ...withStatus, disposition: 'inactive', remotes: [] };
    if (record.status !== 'active' || record.latest === null) return { ...withStatus, disposition: 'unknown-registry-status', remotes: [] };
    if (!record.latest) return { ...withStatus, disposition: 'superseded', remotes: [] };
    if (unresolvedLatestNames.has(record.name.toLowerCase()) || (latestClaims.get(record.name.toLowerCase())?.size ?? 0) > 1) {
      return { ...withStatus, disposition: 'conflicting-latest', remotes: [] };
    }
    const remotes = record.remotes.map(remote => {
      if ('reason' in remote) return { ...remote, disposition: 'unsupported' };
      const exactCatalogIds = sortStrings(exactEndpoints.get(remote.url) ?? []);
      const possibleKey = normalizeCatalogEndpoint(remote.url)!;
      const possibleCatalogIds = sortStrings(possibleEndpoints.get(possibleKey) ?? []).filter(id => !exactCatalogIds.includes(id));
      const otherRegistryKeys = sortStrings(candidateEndpoints.get(possibleKey) ?? []).filter(other => other !== key);
      const otherRegistryRecords = otherRegistryKeys.slice(0, MAX_DISPLAYED_MATCHES)
        .map(other => recordUrl(...JSON.parse(other) as [string, string]));
      const disposition = exactCatalogIds.length ? 'existing-endpoint'
        : existingRegistryIds.length ? 'existing-registry-name'
        : possibleCatalogIds.length ? 'possible-existing-endpoint'
        : otherRegistryKeys.length ? 'possible-registry-duplicate'
        : 'new-candidate';
      return {
        ...remote, disposition,
        exactCatalogCount: exactCatalogIds.length, exactCatalogIds: exactCatalogIds.slice(0, MAX_DISPLAYED_MATCHES),
        possibleCatalogCount: possibleCatalogIds.length, possibleCatalogIds: possibleCatalogIds.slice(0, MAX_DISPLAYED_MATCHES),
        otherRegistryCount: otherRegistryKeys.length, otherRegistryRecords,
      };
    });
    return { ...withStatus, disposition: remotes.some(remote => remote.disposition !== 'unsupported') ? 'review' : 'no-eligible-remote', remotes };
  }).sort((a, b) => byJson([a.registryName, a.registryVersion], [b.registryName, b.registryVersion]));

  return {
    formatVersion: 1,
    source: 'Saved Official MCP Registry v0.1 list responses (unverified local input)',
    metadataLicense: 'CC0-1.0 (Registry-submitted metadata; not server code or artwork)',
    sourceTermsUrl: 'https://modelcontextprotocol.io/registry/terms-of-service',
    coverage: { pagesRead: pages.length, rowsRead, invalidIdentityRows, repeatedRows, uniqueRecords: groups.size },
    // This tool only reviews supplied pages; no claim of registry completeness,
    // publisher endorsement, availability, authentication or safety.
    reviewRequired: true,
    records,
  };
}
