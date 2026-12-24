import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useNavigate, type NavigateFunction } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { HOME_METADATA } from '../utils/pageMetadata';
import { useMetaTags } from './useMetaTags';

// Model the route-only chunk taking time to arrive. Keeping the original
// prerendered metadata until it arrives must not overwrite more recent routes.
const delayed = vi.hoisted(() => {
  let release!: () => void;
  let releaseSetup!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const setupGate = new Promise<void>(resolve => { releaseSetup = resolve; });
  return { gate, release, setupGate, releaseSetup, loads: 0, setupLoads: 0 };
});
vi.mock('../utils/catalogUtils', async importOriginal => {
  delayed.loads += 1;
  await delayed.gate;
  return importOriginal<typeof import('../utils/catalogUtils')>();
});
vi.mock('../utils/serverConnect', async importOriginal => {
  delayed.setupLoads += 1;
  await delayed.setupGate;
  return importOriginal<typeof import('../utils/serverConnect')>();
});

const metadataJson = () => JSON.parse(document.getElementById('server-structured-data')?.textContent ?? 'null');
const canonical = () => document.querySelector('link[rel="canonical"]')?.getAttribute('href');

describe('route-only catalog metadata', () => {
  it('retains the fully observed direct profile head while loading, ignores stale navigation and restores exact profile/category metadata', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    const previousHead = document.head.innerHTML;
    let root: Root | undefined;
    let navigate: NavigateFunction;
    const Probe = () => { navigate = useNavigate(); useMetaTags(); return null; };
    const mount = (path: string) => {
      root = createRoot(container);
      act(() => root!.render(<MemoryRouter initialEntries={[path]}><Probe /></MemoryRouter>));
    };
    const move = async (path: string) => { await act(async () => navigate(path)); };
    try {
      mount('/');
      expect(document.title).toBe(HOME_METADATA.title);
      await move('/servers/not-an-existing-server/');
      expect(document.title).toContain('Not Found');
      expect(delayed.loads).toBe(0);
      expect(delayed.setupLoads).toBe(0);
      // A client-side navigation changes its ordinary head at once, but does
      // not falsely claim it observed no inventory while the chunk is pending.
      await move('/servers/context7/');
      expect(document.title).toContain('Context7');
      expect(canonical()).toBe('https://mcptest.io/servers/context7/');
      expect(metadataJson()).toBeNull();
      act(() => root!.unmount());
      root = undefined;

      // The server's real initial head comes from SSG; use an explicit marker
      // to prove it is never replaced with an inventory-absent approximation.
      document.head.innerHTML = '<title>Prerendered profile</title><link rel="canonical" href="https://mcptest.io/servers/context7/"><script type="application/ld+json" id="server-structured-data">{"featureList":["observed tool"]}</script>';
      mount('/servers/context7/');
      await vi.waitFor(() => { expect(delayed.loads).toBe(1); expect(delayed.setupLoads).toBe(1); });
      expect(document.title).toBe('Prerendered profile');
      expect(metadataJson()).toEqual({ featureList: ['observed tool'] });
      // Loading the inventory alone must not replace the complete prerendered
      // head with a temporary version missing client-setup evidence.
      delayed.release();
      await import('../utils/catalogUtils');
      expect(document.title).toBe('Prerendered profile');
      expect(metadataJson()).toEqual({ featureList: ['observed tool'] });
      await move('/');
      expect(document.title).toBe(HOME_METADATA.title);
      const homeJson = metadataJson();
      delayed.releaseSetup();
      await act(async () => { await vi.dynamicImportSettled(); });
      expect(document.title).toBe(HOME_METADATA.title);
      expect(metadataJson()).toEqual(homeJson);

      await move('/servers/context7/');
      await act(async () => { await vi.dynamicImportSettled(); });
      const { getCatalogServerById, getCatalogServers } = await import('../utils/catalogUtils');
      const { getServerPageSeo } = await import('../utils/serverConnect');
      const expected = getServerPageSeo(getCatalogServerById('context7')!);
      expect(document.title).toBe(expected.title);
      expect(canonical()).toBe(expected.canonicalUrl);
      expect(metadataJson()).toEqual(expected.structuredData);
      expect(metadataJson().featureList.some((feature: string) => feature.startsWith('resolve-library-id'))).toBe(true);

      await move('/catalog/databases');
      await act(async () => { await vi.dynamicImportSettled(); });
      const { getCatalogCategorySeo, summarizeCatalogCategory } = await import('../utils/catalogCategories');
      const category = getCatalogCategorySeo(summarizeCatalogCategory(getCatalogServers(), 'Databases'));
      expect(document.title).toBe(category.title);
      expect(canonical()).toBe(category.canonicalUrl);
      expect(metadataJson()).toEqual(category.structuredData);
    } finally {
      delayed.release();
      delayed.releaseSetup();
      act(() => root?.unmount());
      document.head.innerHTML = previousHead;
    }
  }, 30_000);
});
