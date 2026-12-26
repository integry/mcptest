import { getCatalogProbeOutcome } from './badges';
import { resolveCatalogEndpointTransport } from './clientSetup';
import serverCatalog from '../data/serverCatalog.json';
import catalogValidation from '../data/catalogValidation.json';
import type {
  CatalogAuthType, CatalogProtocolEra, CatalogServer, CatalogServerSeed,
  CatalogValidationResult, CatalogValidationTransport, CatalogTransport,
} from '../types/catalog';

// A connection can use the exact catalog endpoint, identity, authorization and
// transport evidence without downloading the much larger observed inventories.
// This type does not imply an inventory was unavailable. Profile and search
// routes use catalogUtils when they actually need the full inventory.
export type CatalogServerMetadata = Omit<CatalogServer, 'capabilityInventory'>;

const CATALOG_SEEDS = Array.isArray(serverCatalog) ? (serverCatalog as CatalogServerSeed[]) : [];
const CATALOG_VALIDATION = Array.isArray(catalogValidation)
  ? (catalogValidation as CatalogValidationResult[])
  : [];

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

const isResponseClass = (value: unknown): value is NonNullable<CatalogServer['responseClass']> => (
  value === 'bot-protection' || value === 'rate-limited' || value === 'payment-required'
);

const validationByServerId = new Map(CATALOG_VALIDATION.map((result) => [result.serverId, result]));

const toCatalogServer = (seed: CatalogServerSeed): CatalogServerMetadata => {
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
  };
};

export const getCatalogServers = (): CatalogServerMetadata[] => CATALOG_SEEDS.map(toCatalogServer);

export const getCatalogServerById = (serverId: string): CatalogServerMetadata | undefined => {
  const seed = CATALOG_SEEDS.find((server) => server.id === serverId);
  return seed && toCatalogServer(seed);
};

/**
 * Resolve trusted catalog data only for a canonical, exact endpoint. Issuers,
 * hostnames, parent paths, redirects, and decoded/rewritten targets are not
 * evidence that an arbitrary endpoint belongs to a catalog provider.
 */
export const getCatalogServerByEndpoint = (endpoint: string): CatalogServerMetadata | undefined => {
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
