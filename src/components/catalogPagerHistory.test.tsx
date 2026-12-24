import React, { useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import CatalogView from './CatalogView';
import RouteScrollRestoration from './RouteScrollRestoration';

// Real router, catalog hook, pagination and scroll restoration. Only public
// listing data and unrelated UI/analytics are synthetic; no provider calls.
vi.mock('../data/serverCatalog.json', () => ({ default: Array.from({ length: 101 }, (_, index) => ({
  id: `page-fixture-${index}`, name: `Fixture ${index}`, url: `https://example.test/mcp/${index}`,
  description: '', category: 'Developer tools', tags: [], transport: 'streamable-http', requiresOAuth: false,
  listingSource: { kind: 'community' },
})) }));
vi.mock('../data/catalogValidation.json', () => ({ default: [] }));
vi.mock('../data/catalogCapabilities.json', () => ({ default: {} }));
vi.mock('../utils/analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('./CatalogServerCard', () => ({ default: () => null }));
vi.mock('./CatalogCategoryDetails', () => ({ CatalogCategoryFooter: () => null, CatalogCategorySummaryList: () => null }));

afterEach(() => {
  window.history.replaceState(null, '', '/');
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it('takes the outgoing scroll snapshot before a BrowserRouter page transition, then restores Back and Forward', async () => {
  // Deliberately use the real browser event scheduler, not act(), which can
  // flush urgent and transition updates together and conceal this race.
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
  window.history.replaceState({ idx: 0, key: 'pager-origin' }, '', '/catalog?page=2');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const Harness = () => {
    const panel = useRef<HTMLDivElement>(null);
    return <><div className="main-content" ref={panel}><CatalogView onTestServer={() => {}} /></div><RouteScrollRestoration panel={panel} /></>;
  };
  const waitForPage = (page: number) => vi.waitFor(() => expect(container.querySelector('[data-catalog-page-label]')?.textContent).toContain(`Page ${page} of 3`), { timeout: 2000 });
  try {
    root.render(<BrowserRouter><Harness /></BrowserRouter>);
    await waitForPage(2);
    const panel = container.querySelector<HTMLElement>('.main-content')!;
    const next = container.querySelector<HTMLButtonElement>('[data-catalog-next]')!;
    const previous = container.querySelector<HTMLButtonElement>('[data-catalog-prev]')!;
    panel.scrollTop = 180;
    next.focus();
    next.click();
    next.click(); // A second click on the same still-rendered control must not duplicate a history entry.
    await waitForPage(3);
    expect(location.search).toBe('?page=3');
    expect(panel.scrollTop).toBe(0);
    expect(document.activeElement).toBe(previous);
    panel.scrollTop = 82;
    history.back();
    await waitForPage(2);
    await vi.waitFor(() => expect(panel.scrollTop).toBe(180), { timeout: 2000 });
    history.forward();
    await waitForPage(3);
    await vi.waitFor(() => expect(panel.scrollTop).toBe(82), { timeout: 2000 });
  } finally {
    root.unmount();
  }
});
