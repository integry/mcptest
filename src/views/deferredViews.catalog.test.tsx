// @vitest-environment node
import React, { Suspense } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const loads = vi.hoisted(() => ({ inspector: 0, catalog: 0, profile: 0, connect: 0 }));
vi.mock('../components/TabContent', () => {
  loads.inspector += 1;
  return { default: () => 'inspector ready' };
});
vi.mock('../components/CatalogView', () => {
  loads.catalog += 1;
  return { default: () => 'catalog ready' };
});
vi.mock('../components/ServerProfileRoute', () => {
  loads.profile += 1;
  return { default: () => 'profile ready' };
});
vi.mock('../components/ServerConnect', () => {
  loads.connect += 1;
  return { default: () => 'client setup ready' };
});

import { CatalogView, ServerProfileRoute, preloadViewsForPath } from './deferredViews';

describe('catalog route preload boundaries', () => {
  it('only preloads the full inventory views on catalog/profile routes and renders synchronously after preload', async () => {
    await preloadViewsForPath('/server/example.com/mcp');
    expect(loads).toEqual({ inspector: 1, catalog: 0, profile: 0, connect: 0 });
    await preloadViewsForPath('/');
    expect(loads).toEqual({ inspector: 1, catalog: 0, profile: 0, connect: 0 });

    await preloadViewsForPath('/catalog', '?q=resolve-library-id');
    expect(loads).toEqual({ inspector: 1, catalog: 1, profile: 0, connect: 0 });
    expect(renderToStaticMarkup(<Suspense fallback="loading"><CatalogView onTestServer={vi.fn()} /></Suspense>)).toBe('catalog ready');
    await preloadViewsForPath('/catalog/databases');
    expect(loads.catalog).toBe(1);

    await preloadViewsForPath('/servers/context7/');
    expect(loads).toEqual({ inspector: 1, catalog: 1, profile: 1, connect: 1 });
    expect(renderToStaticMarkup(<Suspense fallback="loading"><ServerProfileRoute serverId="context7" onTestServer={vi.fn()} /></Suspense>)).toBe('profile ready');
  });
});
