import { getCatalogSearchText } from './catalogSearchText';
import { makeCatalogSearchRecord, observedToolNames, rankCatalogSearch, type CatalogSearchRecord } from './catalogDiscovery';
import catalogCapabilities from '../data/catalogCapabilities.json';
import { validateCapabilityInventory } from './capabilityInventory';
import {
  getCatalogServers as getMetadataServers,
  getCatalogServerById as getMetadataServerById,
  getCatalogServerByEndpoint as getMetadataServerByEndpoint,
  type CatalogServerMetadata,
} from './catalogMetadata';
import {
  CATALOG_CATEGORY_ALL,
  type CatalogFilters,
  type CatalogAuthType,
  type CatalogServer,
  type CatalogSortOrder,
  type OAuthFilter,
} from '../types/catalog';

export { getCatalogEndpointDiagnosticEvidence, type CatalogEndpointDiagnosticEvidence } from './catalogMetadata';

type CatalogFilterInput = Partial<Omit<CatalogFilters, 'oauth'>> & {
  oauth?: OAuthFilter;
  oauthFilter?: OAuthFilter;
};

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

// Full inventories are route-only. Metadata lookups are kept synchronous in
// catalogMetadata; attaching the inventory here preserves the same lazy
// normalization and result shape for catalog/search, profiles and prerendering.
const withInventory = (server: CatalogServerMetadata): CatalogServer => Object.defineProperty(server, 'capabilityInventory', {
  // Each metadata lookup creates fresh objects. Attach the same enumerable,
  // lazy getter without cloning the entire catalog a second time.
  enumerable: true,
  configurable: true,
  get: () => CATALOG_CAPABILITIES[server.id] ? getInventory(server.id) : undefined,
});

export const getCatalogServers = (): CatalogServer[] => getMetadataServers().map(withInventory);

export const getCatalogServerById = (serverId: string): CatalogServer | undefined => {
  const server = getMetadataServerById(serverId);
  return server && withInventory(server);
};

export const getCatalogServerByEndpoint = (endpoint: string): CatalogServer | undefined => {
  const server = getMetadataServerByEndpoint(endpoint);
  return server && withInventory(server);
};

const supportsAuthType = (server: CatalogServer, authType: CatalogAuthType): boolean => (
  server.authType === authType || server.alternativeAuthTypes?.includes(authType) === true
);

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
