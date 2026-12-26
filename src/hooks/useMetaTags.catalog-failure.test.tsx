import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useNavigate, type NavigateFunction } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { useMetaTags } from './useMetaTags';

vi.mock('../utils/catalogUtils', () => { throw new Error('offline capability chunk'); });
vi.mock('../utils/serverConnect', () => { throw new Error('offline setup chunk'); });

const canonical = () => document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;

describe('failed catalog/profile metadata import', () => {
  it('keeps the complete direct head but never leaves earlier-route JSON-LD or canonical on a failed SPA route', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const previousHead = document.head.innerHTML;
    document.head.innerHTML = '<title>Complete prerendered profile</title><link rel="canonical" href="https://mcptest.io/servers/context7/"><script type="application/ld+json" id="server-structured-data">{"featureList":["observed tool"],"softwareRequirements":["known setup"]}</script>';
    const root = createRoot(document.createElement('div'));
    let navigate: NavigateFunction;
    const Probe = () => { navigate = useNavigate(); useMetaTags(); return null; };
    const move = async (path: string) => {
      await act(async () => navigate(path));
      await act(async () => { await vi.dynamicImportSettled(); });
    };
    try {
      act(() => root.render(<MemoryRouter initialEntries={['/servers/context7/']}><Probe /></MemoryRouter>));
      await act(async () => { await vi.dynamicImportSettled(); });
      expect(document.title).toBe('Complete prerendered profile');
      expect(canonical()).toBe('https://mcptest.io/servers/context7/');
      expect(document.getElementById('server-structured-data')?.textContent).toContain('known setup');

      await move('/catalog/databases');
      expect(document.title).toBe('Databases MCP Servers | mcptest.io');
      expect(canonical()).toBe('https://mcptest.io/catalog/databases');
      expect(document.getElementById('server-structured-data')).toBeNull();

      await move('/servers/context7/');
      expect(document.title).toContain('Context7');
      expect(canonical()).toBe('https://mcptest.io/servers/context7/');
      expect(document.getElementById('server-structured-data')).toBeNull();
      expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).not.toContain('not observed');
    } finally {
      act(() => root.unmount());
      document.head.innerHTML = previousHead;
    }
  });
});
