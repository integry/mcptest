import React, { act, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { createDeferredComponent } from '../utils/deferredComponent';
import CatalogRouteBoundary from './CatalogRouteBoundary';

describe('route-local catalog/profile failure containment', () => {
  it.each([['catalog', '/catalog?q=resolve-library-id'], ['server profile', '/servers/context7/']] as const)(
    'keeps live Inspector mounted and result intact after the %s lazy import rejects', async (view, path) => {
      (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      const rejected = createDeferredComponent(() => Promise.reject(new Error('offline catalog inventory')));
      const Route = rejected.Component;
      const cleanup = vi.fn();
      let navigate: NavigateFunction;
      const Workspace = () => {
        const [result, setResult] = useState('No tool result');
        useEffect(() => () => { cleanup(); }, []);
        return <section data-workspace><button onClick={() => setResult('Oslo tool result')}>Run</button><output>{result}</output></section>;
      };
      const Harness = () => {
        const location = useLocation();
        navigate = useNavigate();
        return <>
          <div hidden={location.pathname !== '/'}><Workspace /></div>
          {location.pathname !== '/' && <CatalogRouteBoundary view={view} href={`${location.pathname}${location.search}`}>
            <Suspense fallback="Loading"><Route /></Suspense>
          </CatalogRouteBoundary>}
        </>;
      };
      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        act(() => root.render(<MemoryRouter><Harness /></MemoryRouter>));
        const workspace = container.querySelector('[data-workspace]');
        act(() => container.querySelector<HTMLButtonElement>('[data-workspace] button')!.click());
        await act(async () => navigate(path));
        await vi.waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toContain(`Could not load the ${view}`));
        expect(container.querySelector('[data-workspace]')).toBe(workspace);
        expect(workspace?.querySelector('output')?.textContent).toBe('Oslo tool result');
        expect(cleanup).not.toHaveBeenCalled();
        const freshPage = container.querySelector<HTMLAnchorElement>('[role="alert"] a[target="_blank"]')!;
        expect(freshPage.getAttribute('href')).toBe(path);
        expect(freshPage.rel).toContain('noopener');
        await act(async () => container.querySelector<HTMLAnchorElement>('[role="alert"] a[href="/"]')!.click());
        expect(container.querySelector('[role="alert"]')).toBeNull();
        expect(container.querySelector('[data-workspace]')).toBe(workspace);
        expect(workspace?.parentElement?.hidden).toBe(false);
        expect(workspace?.querySelector('output')?.textContent).toBe('Oslo tool result');
        expect(cleanup).not.toHaveBeenCalled();
      } finally {
        act(() => root.unmount());
        container.remove();
        error.mockRestore();
      }
    },
  );
});
