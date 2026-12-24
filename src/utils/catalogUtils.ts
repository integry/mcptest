import { getCatalogProbeOutcome } from './badges';
import { getCatalogSearchText } from './catalogSearchText';
import { makeCatalogSearchRecord, observedToolNames, rankCatalogSearch, type CatalogSearchRecord } from './catalogDiscovery';
import { resolveCatalogEndpointTransport } from './clientSetup';
import serverCatalog from '../data/serverCatalog.json';
import catalogValidation from '../data/catalogValidation.json';
import catalogCapabilities from '../data/catalogCapabilities.json';
import { validateCapabilityInventory } from './capabilityInventory';
import {
  CATALOG_CATEGORY_ALL,
  type CatalogFilters,
  type CatalogAuthType,
  type CatalogProtocolEra,
  type CatalogServer,
  type CatalogServerSeed,
  type CatalogSortOrder,
  type CatalogValidationResult,
  type CatalogValidationTransport,
  type OAuthFilter,
  type CatalogTransport,
} from '../types/catalog';

type CatalogFilterInput = Partial<Omit<CatalogFilters, 'oauth'>> & {
  oauth?: OAuthFilter;
  oauthFilter?: OAuthFilter;
};

const CATALOG_SEEDS = Array.isArray(serverCatalog) ? (serverCatalog as CatalogServerSeed[]) : [];
const CATALOG_VALIDATION = Array.isArray(catalogValidation)
  ? (catalogValidation as CatalogValidationResult[])
  : [];
const CATALOG_CAPABILITIES = catalogCapabilities as Record<string, unknown>;
// These build-time snapshots never change during a page visit. Normalizing
// every inventory again for each catalog lookup creates long tasks on mount.
const inventoryCache = new Map<string, ReturnType<typeof validateCapabilityInventory>>();
const getInventory = (serverId: string) => {
  if (!inventoryCache.has(serverId)) {
    inventoryCache.set(serverId, validateCapabilityInventory(CATALOG_CAPABILITIES[serverId]));
  }
  return inventoryCache.get(serverId)!;
};

export interface CatalogEndpointDiagnosticEvidence {
  /** Concrete, endpoint-scoped hint; diagnostic evidence may remain broad. */
  preferredTransport?: CatalogTransport;
  transport: CatalogValidationTransport | CatalogTransport;
  authType: CatalogAuthType;
  supportsBearerToken: boolean;
  serverReachable: boolean;
}

const normalizedEndpointKey = (value: string): string | undefined => {
  try {
    const url = new URL(value);
    // Trusted catalog guidance is endpoint-bound. Fragments and embedded
    // credentials are never part of an MCP endpoint and must not be silently
    // discarded during a security-sensitive match.
    if (url.hash || url.username || url.password) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
};

const isValidationTransport = (transport: string | undefined): transport is CatalogValidationTransport => {
  return (
    transport === 'streamable-http' ||
    transport === 'legacy-sse' ||
    transport === 'both' ||
    transport === 'unknown'
  );
};

const isCatalogAuthType = (authType: string | undefined): authType is CatalogAuthType => {
  return (
    authType === 'none' ||
    authType === 'oauth' ||
    authType === 'bearer-token' ||
    authType === 'api-token' ||
    authType === 'api-key' ||
    authType === 'unknown'
  );
};

const isCatalogProtocolEra = (era: string | undefined): era is CatalogProtocolEra => {
  return era === 'stateless' || era === 'stateful' || era === 'legacy' || era === 'unknown';
};

const getDeclaredAuthType = (seed: CatalogServerSeed): CatalogAuthType => {
  return isCatalogAuthType(seed.authType)
    ? seed.authType
    : seed.requiresOAuth
      ? 'oauth'
      : 'none';
};

const supportsAuthType = (server: CatalogServer, authType: CatalogAuthType): boolean => {
  return server.authType === authType || server.alternativeAuthTypes?.includes(authType) === true;
};

const isResponseClass = (value: unknown): value is NonNullable<CatalogServer['responseClass']> => (
  value === 'bot-protection' || value === 'rate-limited' || value === 'payment-required'
);

const validationByServerId = new Map(CATALOG_VALIDATION.map((result) => [result.serverId, result]));

const toCatalogServer = (seed: CatalogServerSeed): CatalogServer => {
  const validation = validationByServerId.get(seed.id);
  const declaredAuthType = getDeclaredAuthType(seed);
  const authType = declaredAuthType === 'api-key'
    || declaredAuthType === 'api-token'
    || declaredAuthType === 'bearer-token'
    ? declaredAuthType
    : isCatalogAuthType(validation?.authType)
      ? validation.authType
      : declaredAuthType;

  return {
    ...seed,
    declaredTransport: seed.transport,
    declaredAuthType,
    authType,
    status: validation?.status ?? 'unknown',
    transport: isValidationTransport(validation?.transport)
      ? validation.transport
      : 'unknown',
    requiresOAuth: authType === 'oauth',
    protocolEra: isCatalogProtocolEra(validation?.protocolEra)
      ? validation.protocolEra
      : 'unknown',
    protocolVersion: validation?.protocolVersion,
    validatedUrl: validation?.validatedUrl,
    authorizationServers: validation?.authorizationServers,
    catalogProbeOutcome: getCatalogProbeOutcome(validation),
    checkedAt: validation?.checkedAt,
    validationMessage: validation?.message,
    ...(isResponseClass(validation?.responseClass) ? { responseClass: validation.responseClass } : {}),
    // Listing and endpoint lookups need no inventory. Validate only
    // when a profile or category summary actually reads it.
    get capabilityInventory() {
      return CATALOG_CAPABILITIES[seed.id] ? getInventory(seed.id) : undefined;
    },
  };
};

export const getCatalogServers = (): CatalogServer[] => CATALOG_SEEDS.map(toCatalogServer);

export const getCatalogServerById = (serverId: string): CatalogServer | undefined => {
  const seed = CATALOG_SEEDS.find((server) => server.id === serverId);
  return seed && toCatalogServer(seed);
};

/**
 * Resolve trusted catalog data only for a canonical, exact endpoint. Issuers,
 * hostnames, parent paths, redirects, and decoded/rewritten targets are not
 * evidence that an arbitrary endpoint belongs to a catalog provider.
 */
export const getCatalogServerByEndpoint = (endpoint: string): CatalogServer | undefined => {
  const endpointKey = normalizedEndpointKey(endpoint);
  if (!endpointKey) return undefined;

  return getCatalogServers().find((server) => [
    server.url,
    server.browserUrl,
    server.validatedUrl,
    ...(server.alternativeEndpoints?.map(({ url }) => url) ?? []),
  ].some((value) => value && normalizedEndpointKey(value) === endpointKey));
};

/**
 * Resolve only exact catalog endpoints. Hostname or path heuristics would turn
 * unrelated user URLs into authoritative transport/auth evidence.
 */
export const getCatalogEndpointDiagnosticEvidence = (
  endpoint: string
): CatalogEndpointDiagnosticEvidence | undefined => {
  const endpointKey = normalizedEndpointKey(endpoint);
  if (!endpointKey) return undefined;

  for (const server of getCatalogServers()) {
    const primaryUrls = [server.url, server.browserUrl, server.validatedUrl].filter(
      (value): value is string => Boolean(value)
    );
    if (primaryUrls.some((value) => normalizedEndpointKey(value) === endpointKey)) {
      const validatedEndpointMatches = server.validatedUrl
        && normalizedEndpointKey(server.validatedUrl) === endpointKey;
      return {
        preferredTransport: resolveCatalogEndpointTransport(server, endpoint),
        transport: validatedEndpointMatches && server.transport !== 'unknown'
          ? server.transport
          : server.declaredTransport,
        authType: server.authType,
        supportsBearerToken: server.authType === 'bearer-token'
          || server.alternativeAuthTypes?.includes('bearer-token') === true,
        serverReachable: server.status === 'online' && Boolean(validatedEndpointMatches),
      };
    }

    const alternative = server.alternativeEndpoints?.find(({ url }) => (
      normalizedEndpointKey(url) === endpointKey
    ));
    if (alternative) {
      return {
        preferredTransport: resolveCatalogEndpointTransport(server, endpoint),
        transport: server.declaredTransport,
        authType: alternative.authType || server.authType,
        supportsBearerToken: alternative.authType === 'bearer-token'
          || server.authType === 'bearer-token'
          || server.alternativeAuthTypes?.includes('bearer-token') === true,
        serverReachable: server.status === 'online'
          && normalizedEndpointKey(server.validatedUrl || '') === endpointKey,
      };
    }
  }
  return undefined;
};

const searchRecords = new WeakMap<CatalogServer, CatalogSearchRecord>();
const searchRecordFor = (server: CatalogServer) => {
  let record = searchRecords.get(server);
  if (!record) {
    // Use the already imported public snapshots, not the expensive full-profile schema validator.
    const names = observedToolNames(CATALOG_CAPABILITIES[server.id]);
    record = makeCatalogSearchRecord(server.id, server.name, getCatalogSearchText(server), names);
    searchRecords.set(server, record);
  }
  return record;
};

export const searchCatalogServers = (servers: CatalogServer[], query: string) =>
  rankCatalogSearch(servers, query, searchRecordFor);

export const filterCatalogServers = (
  servers: CatalogServer[],
  filters: CatalogFilterInput
): CatalogServer[] => {
  const query = filters.query?.trim().toLowerCase() ?? '';
  const category = filters.category ?? CATALOG_CATEGORY_ALL;
  const oauthFilter = filters.oauthFilter ?? filters.oauth ?? 'all';

  if (!query && category === CATALOG_CATEGORY_ALL && oauthFilter === 'all') {
    return servers;
  }

  const candidates = query ? searchCatalogServers(servers, query).map(hit => hit.item) : servers;
  return candidates.filter((server) => {
    if (category !== CATALOG_CATEGORY_ALL && server.category !== category) {
      return false;
    }

    if (oauthFilter === 'oauth') {
      return supportsAuthType(server, 'oauth');
    }

    if (oauthFilter === 'bearer-token') {
      return supportsAuthType(server, 'bearer-token');
    }

    if (oauthFilter === 'api-key') {
      return supportsAuthType(server, 'api-key');
    }

    if (oauthFilter === 'api-token') {
      return supportsAuthType(server, 'api-token');
    }

    if (oauthFilter === 'no-auth') {
      return supportsAuthType(server, 'none');
    }

    return true;
  });
};

const compareCatalogNames = (a: CatalogServer, b: CatalogServer): number => {
  return a.name.localeCompare(b.name);
};

const getValidCheckedAt = (server: CatalogServer): number | null => {
  if (!server.checkedAt) {
    return null;
  }

  const timestamp = Date.parse(server.checkedAt);
  return Number.isNaN(timestamp) ? null : timestamp;
};

const BROWSER_ACCESS_RANK = {
  direct: 0,
  'proxy-required': 1,
  unknown: 2,
} as const;

/**
 * Stable-sort a copy of catalog results. Source data is never mutated and the
 * original index remains the final deterministic tie breaker.
 */
export const sortCatalogServers = (
  servers: CatalogServer[],
  order: CatalogSortOrder
): CatalogServer[] => {
  const indexedServers = servers.map((server, originalIndex) => ({ server, originalIndex }));

  if (order === 'catalog-order') {
    // Array.prototype.sort is stable, so equal scores keep their seed order.
    indexedServers.sort((a, b) => (b.server.relevance ?? 0) - (a.server.relevance ?? 0));
    return indexedServers.map(({ server }) => server);
  }

  indexedServers.sort((a, b) => {
    if (order === 'recently-tested') {
      const aCheckedAt = getValidCheckedAt(a.server);
      const bCheckedAt = getValidCheckedAt(b.server);

      if (aCheckedAt !== null && bCheckedAt === null) return -1;
      if (aCheckedAt === null && bCheckedAt !== null) return 1;
      if (aCheckedAt !== null && bCheckedAt !== null && aCheckedAt !== bCheckedAt) {
        return bCheckedAt - aCheckedAt;
      }
    }

    if (order === 'browser-ready') {
      const aRank = BROWSER_ACCESS_RANK[a.server.browserAccess ?? 'unknown'];
      const bRank = BROWSER_ACCESS_RANK[b.server.browserAccess ?? 'unknown'];

      if (aRank !== bRank) return aRank - bRank;
    }

    const nameComparison = compareCatalogNames(a.server, b.server);
    return nameComparison || a.originalIndex - b.originalIndex;
  });

  return indexedServers.map(({ server }) => server);
};

export interface CatalogCategoryCount {
  category: string;
  count: number;
}

/**
 * Count categories after search/auth filtering while intentionally ignoring
 * the selected category. Supplying the full category set keeps zero rows in
 * the facet navigation.
 */
export const getCatalogCategoryCounts = (
  servers: CatalogServer[],
  filters: CatalogFilterInput,
  categories: string[] = getCatalogCategories(servers)
): { all: number; categories: CatalogCategoryCount[] } => {
  const matchingServers = filterCatalogServers(servers, {
    ...filters,
    category: CATALOG_CATEGORY_ALL,
  });
  const counts = new Map<string, number>();

  matchingServers.forEach((server) => {
    counts.set(server.category, (counts.get(server.category) ?? 0) + 1);
  });

  return {
    all: matchingServers.length,
    categories: categories.map((category) => ({
      category,
      count: counts.get(category) ?? 0,
    })),
  };
};

export const getCatalogCategories = (servers: CatalogServer[]): string[] => {
  return Array.from(new Set(servers.map((server) => server.category))).sort((a, b) =>
    a.localeCompare(b)
  );
};
