// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as metadata from './catalogMetadata';
import * as full from './catalogUtils';
import { getPreferredCatalogEndpoint } from './clientSetup';
import { selectLandingQuickPicks } from './landingQuickPicks';
import { getCatalogServerSeo } from './catalogSeo';
import type { CatalogServer } from '../types/catalog';

// Do not invoke lazy inventory getters while comparing the metadata surface.
const projectMetadata = (server: CatalogServer | undefined) => server && Object.fromEntries(
  Object.keys(server).filter(key => key !== 'capabilityInventory').map(key => [key, server[key as keyof CatalogServer]])
);

describe('catalog metadata without observed inventory', () => {
  it('preserves every listing and validation field in the same order without inventory getters', () => {
    const summaries = metadata.getCatalogServers();
    const inventories = full.getCatalogServers();
    expect(summaries.length).toBeGreaterThan(1000);
    expect(summaries).toEqual(inventories.map(projectMetadata));
    expect(summaries.some(server => Object.prototype.hasOwnProperty.call(server, 'capabilityInventory'))).toBe(false);
    expect(selectLandingQuickPicks(summaries).map(getPreferredCatalogEndpoint))
      .toEqual(selectLandingQuickPicks(inventories).map(getPreferredCatalogEndpoint));
  });

  it('retains the full inventory for profile SEO and observed-tool search only', () => {
    const base = metadata.getCatalogServerById('context7')!;
    const exposed = full.getCatalogServerById('context7')!;
    expect(base).toEqual(projectMetadata(exposed));
    expect(exposed.capabilityInventory?.tools.items.some(tool => tool.name === 'resolve-library-id')).toBe(true);
    expect(getCatalogServerSeo(exposed).structuredData.featureList?.some(feature => feature.startsWith('resolve-library-id'))).toBe(true);
    expect(full.searchCatalogServers(full.getCatalogServers(), 'resolve-library-id').some(hit => hit.item.id === 'context7')).toBe(true);
  });

  it('keeps canonical exact primary, browser, validated and alternative endpoint evidence', () => {
    const summaries = metadata.getCatalogServers();
    // Take one listing from each relevant evidence shape. Existing exhaustive
    // catalogUtils endpoint/security tests also run against the same accessors.
    const examples = [
      summaries.find(server => server.id === 'context7')!,
      summaries.find(server => server.id === 'upwork')!,
      summaries.find(server => server.browserUrl && server.browserUrl !== server.url)!,
      summaries.find(server => server.validatedUrl && server.validatedUrl !== server.url)!,
      summaries.find(server => server.alternativeEndpoints?.some(endpoint => endpoint.url !== server.url))!,
    ];
    expect(examples.every(Boolean)).toBe(true);
    for (const server of examples) {
      const urls = [server.url, server.browserUrl, server.validatedUrl, ...(server.alternativeEndpoints?.map(endpoint => endpoint.url) ?? [])].filter(Boolean) as string[];
      for (const url of urls) {
        expect(metadata.getCatalogServerByEndpoint(url)).toEqual(projectMetadata(full.getCatalogServerByEndpoint(url)));
        expect(metadata.getCatalogEndpointDiagnosticEvidence(url)).toEqual(full.getCatalogEndpointDiagnosticEvidence(url));
      }
    }
    expect(metadata.getCatalogEndpointDiagnosticEvidence('https://mcp.upwork.com/mcp')?.authType).toBe('oauth');
    for (const url of ['https://mcp.upwork.com/custom', 'https://mcp.upwork.com/mcp/', 'https://mcp.upwork.com/mcp#fragment', 'https://user:password@mcp.upwork.com/mcp']) {
      expect(metadata.getCatalogServerByEndpoint(url)).toBeUndefined();
      expect(metadata.getCatalogEndpointDiagnosticEvidence(url)).toBeUndefined();
    }
  });
});
