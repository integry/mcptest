import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  MemoryRouter,
  useLocation,
  useNavigate,
  type Location,
  type NavigateFunction,
} from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOG_CATEGORY_ALL } from '../types/catalog';
import { trackEvent } from '../utils/analytics';
import {
  buildCatalogSearchParams,
  getCatalogFiltersFromParams,
  useCatalog,
} from './useCatalog';

vi.mock('../utils/analytics', () => ({
  trackEvent: vi.fn(),
}));

const mockedTrackEvent = vi.mocked(trackEvent);

beforeAll(() => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

const renderCatalogHook = (initialEntry = '/catalog') => {
  let catalog: ReturnType<typeof useCatalog> | undefined;
  let location: Location | undefined;
  let navigate: NavigateFunction | undefined;
  const container = document.createElement('div');
  const root: Root = createRoot(container);

  const Probe = () => {
    catalog = useCatalog();
    location = useLocation();
    navigate = useNavigate();

    return null;
  };

  act(() => {
    root.render(
      React.createElement(
        MemoryRouter,
        { initialEntries: [initialEntry] },
        React.createElement(Probe)
      )
    );
  });

  return {
    get catalog() {
      if (!catalog) {
        throw new Error('Catalog hook was not rendered');
      }

      return catalog;
    },
    get location() {
      if (!location) {
        throw new Error('Router location was not rendered');
      }

      return location;
    },
    navigate(to: number) {
      if (!navigate) {
        throw new Error('Catalog navigation was not rendered');
      }
      navigate(to);
    },
    unmount() {
      act(() => {
        root.unmount();
      });
    },
  };
};

describe('catalog query params', () => {
  const categories = ['Finance', 'Productivity'];

  beforeEach(() => {
    vi.useFakeTimers();
    mockedTrackEvent.mockClear();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('reads valid params and normalizes search text', () => {
    const filters = getCatalogFiltersFromParams(
      new URLSearchParams('q=%20crypto%20&auth=oauth&category=Finance&sort=name'),
      categories
    );

    expect(filters).toEqual({
      searchQuery: 'crypto',
      oauthFilter: 'oauth',
      category: 'Finance',
      sortOrder: 'name',
    });
  });

  it('falls back to defaults for invalid auth and category params', () => {
    const filters = getCatalogFiltersFromParams(
      new URLSearchParams('q=agent&auth=basic&category=DoesNotExist'),
      categories
    );

    expect(filters).toEqual({
      searchQuery: 'agent',
      oauthFilter: 'all',
      category: CATALOG_CATEGORY_ALL,
      sortOrder: 'catalog-order',
    });
  });

  it.each(['bearer-token', 'api-token', 'api-key'] as const)('accepts the %s auth filter', (auth) => {
    const filters = getCatalogFiltersFromParams(new URLSearchParams(`auth=${auth}`), categories);

    expect(filters.oauthFilter).toBe(auth);
    expect(buildCatalogSearchParams('', auth, CATALOG_CATEGORY_ALL).get('auth')).toBe(auth);
  });

  it('omits default values when building params', () => {
    const params = buildCatalogSearchParams('   ', 'all', CATALOG_CATEGORY_ALL);

    expect(params.toString()).toBe('');
  });

  it('trims search text and preserves non-default filters when building params', () => {
    const params = buildCatalogSearchParams(
      '  crypto tools  ',
      'no-auth',
      'Productivity',
      'recently-tested'
    );

    expect(params.get('q')).toBe('crypto tools');
    expect(params.get('auth')).toBe('no-auth');
    expect(params.get('category')).toBe('Productivity');
    expect(params.get('sort')).toBe('recently-tested');
  });

  it('cleans invalid URL params without logging search analytics', () => {
    const view = renderCatalogHook(
      '/catalog?q=%20crypto%20&auth=basic&category=DoesNotExist&sort=random&extra=1'
    );

    expect(view.catalog.searchQuery).toBe('crypto');
    expect(view.catalog.oauthFilter).toBe('all');
    expect(view.catalog.category).toBe(CATALOG_CATEGORY_ALL);
    expect(view.catalog.sortOrder).toBe('catalog-order');
    expect(view.location.search).toBe('?q=crypto');

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(mockedTrackEvent).not.toHaveBeenCalled();
    view.unmount();
  });

  it('keeps pages in history and resets the page when the search changes', () => {
    const view = renderCatalogHook('/catalog?page=2');
    try {
      expect(view.catalog.page).toBe(2);
      act(() => view.catalog.setPage(3));
      expect(view.catalog.page).toBe(3);
      expect(view.location.search).toBe('?page=3');
      act(() => view.catalog.setPage(4));
      expect(view.location.search).toBe('?page=4');
      // Neither movement waits for the text-search debounce or disappears
      // from history if another page is clicked immediately afterward.
      act(() => view.navigate(-1));
      expect(view.catalog.page).toBe(3);
      act(() => view.navigate(-1));
      expect(view.catalog.page).toBe(2);
      act(() => view.catalog.setSearchQuery('Retell AI ChatGPT App'));
      expect(view.catalog.page).toBe(1);
      act(() => vi.advanceTimersByTime(350));
      expect(new URLSearchParams(view.location.search).get('page')).toBeNull();
      expect(new URLSearchParams(view.location.search).get('q')).toBe('Retell AI ChatGPT App');
    } finally { view.unmount(); }
  });

  it('hydrates category, auth, and sort together and produces filtered name order', () => {
    const view = renderCatalogHook('/catalog/finance?auth=no-auth&sort=name');

    expect(view.catalog.category).toBe('Finance');
    expect(view.catalog.categoryNotFound).toBe(false);
    expect(view.catalog.oauthFilter).toBe('no-auth');
    expect(view.catalog.sortOrder).toBe('name');
    expect(view.catalog.filteredServers.map(({ name }) => name)).toEqual([
      'Aiwyn Tax',
      'ARAG Spain Insurance Products',
      'Blockscout',
      'Broker Sync by ValuEdge',
      'Clarity AI SFDR 2.0',
      'CoinGecko',
      'CoinGecko (MCP app)',
      'Congress & Insider Stock Tracker by ValuEdge',
      'Crypto.com Market Data',
      'DoubleTaxation',
      'EOR Scope',
      'Equibles',
      'ExpenseOS',
      'Gemini',
      'Hookr',
      'Kuotia',
      'LiquiLens',
      'LiquiLens Undertow',
      'OpenMortgage',
      'Orla',
      'Overstappen.nl',
      'Portfolio Tracker by ValuEdge',
      'Quant Stock Research by ValuEdge',
      'QuarterWise 1099 Tax Planner',
      'Quote.Trade MCP Adapter',
      'Ramp Data',
      'Ratehub Mortgage',
      'Réassurez-Moi',
      'Seiche',
      'Stock Analysis by ValuEdge',
      'Stock Market News & Data by ValuEdge',
      'Stock Screener by ValuEdge',
      'Stock Watchlist Tracker by ValuEdge',
      'Stocklake',
      'TaxAct',
      'Technical Analysis by ValuEdge',
      'TipRanks Financial Data',
      'Trading Agent Data',
      'Trading Journal & Backtesting by ValuEdge',
      'TradingCalc',
      'ValuEdge Stock Research & Portfolio Analysis',
      'Yahoo Finance',
    ]);
    expect(view.location.pathname).toBe('/catalog/finance');
    expect(view.location.search).toBe('?auth=no-auth&sort=name');
    expect(view.catalog.filterSearch).toBe('?auth=no-auth&sort=name');
    expect(mockedTrackEvent).not.toHaveBeenCalled();
    view.unmount();
  });

  it('tags the batch 37 ValuEdge records and Linkly with no-auth, matching their stored auth type', () => {
    const view = renderCatalogHook('/catalog?auth=no-auth');
    const byId = new Map(view.catalog.filteredServers.map((server) => [server.id, server]));
    const ids = [
      'linkly',
      'valuedge',
      'valuedge-broker-sync',
      'valuedge-congress-insider-stock-tracker',
      'valuedge-portfolio-tracker',
      'valuedge-quant-stock-research',
      'valuedge-stock-market-news-data',
      'valuedge-stock-research-portfolio',
      'valuedge-stock-screener',
      'valuedge-stock-watchlist',
      'valuedge-technical-analysis',
      'valuedge-trading-journal-backtesting',
    ];

    for (const id of ids) {
      const server = byId.get(id);
      expect(server, id).toBeDefined();
      expect(server?.authType, id).toBe('none');
      expect(server?.tags, id).toContain('no-auth');
      expect(server?.tags, id).not.toContain('oauth');
    }
    view.unmount();
  });

  it('redirects the legacy category parameter to the category page, keeping other filters', () => {
    const view = renderCatalogHook('/catalog?category=Finance&auth=no-auth&sort=name');

    expect(view.location.pathname).toBe('/catalog/finance');
    expect(view.location.search).toBe('?auth=no-auth&sort=name');
    expect(view.catalog.category).toBe('Finance');
    expect(mockedTrackEvent).not.toHaveBeenCalled();
    view.unmount();
  });

  it('reports an unknown category slug without filtering the catalog by it', () => {
    const view = renderCatalogHook('/catalog/not-a-category');

    expect(view.catalog.categoryNotFound).toBe(true);
    expect(view.catalog.category).toBe(CATALOG_CATEGORY_ALL);
    expect(view.location.pathname).toBe('/catalog/not-a-category');
    view.unmount();
  });

  it('logs sorting only for user changes and persists the non-default value', () => {
    const view = renderCatalogHook('/catalog?sort=name');

    expect(view.catalog.sortOrder).toBe('name');
    expect(mockedTrackEvent).not.toHaveBeenCalled();

    act(() => {
      view.catalog.setSortOrder('browser-ready');
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(view.location.search).toBe('?sort=browser-ready');
    expect(mockedTrackEvent).toHaveBeenCalledWith('catalog_sort', {
      sort: 'browser-ready',
    });
    view.unmount();
  });

  it('navigates category changes to the category URL so back and forward restore selection', () => {
    const view = renderCatalogHook('/catalog?sort=name');

    act(() => {
      view.catalog.setCategory('Finance');
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(view.location.pathname).toBe('/catalog/finance');
    expect(view.location.search).toBe('?sort=name');
    expect(mockedTrackEvent).toHaveBeenCalledWith('catalog_filter_category', { category: 'Finance' });

    act(() => view.navigate(-1));
    expect(view.location.pathname).toBe('/catalog');
    expect(view.catalog.category).toBe(CATALOG_CATEGORY_ALL);

    act(() => view.navigate(1));
    expect(view.location.pathname).toBe('/catalog/finance');
    expect(view.catalog.category).toBe('Finance');

    act(() => {
      view.catalog.setCategory(CATALOG_CATEGORY_ALL);
    });
    expect(view.location.pathname).toBe('/catalog');
    expect(view.location.search).toBe('?sort=name');
    view.unmount();
  });

  it('restores changed URL queries through back and forward navigation', () => {
    const view = renderCatalogHook('/catalog?q=crypto');
    act(() => {
      view.catalog.setSearchQuery('github');
      view.catalog.setSortOrder('name');
    });
    act(() => { vi.advanceTimersByTime(300); });
    expect(view.location.search).toBe('?q=github&sort=name');

    act(() => view.navigate(-1));
    expect(view.catalog.searchQuery).toBe('crypto');
    act(() => view.navigate(1));
    expect(view.catalog.searchQuery).toBe('github');
    view.unmount();
  });

  it('logs search analytics only for user-entered non-empty searches', () => {
    const view = renderCatalogHook();

    act(() => {
      view.catalog.setSearchQuery('  crypto  ');
    });

    expect(mockedTrackEvent).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(view.location.search).toBe('?q=crypto');
    expect(mockedTrackEvent).toHaveBeenCalledTimes(1);
    expect(mockedTrackEvent).toHaveBeenLastCalledWith('catalog_search', {
      query_length: 6,
    });

    act(() => {
      view.catalog.setSearchQuery('');
    });

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(view.location.search).toBe('');
    expect(mockedTrackEvent).toHaveBeenCalledTimes(1);

    act(() => {
      view.catalog.setSearchQuery('crypto');
      vi.advanceTimersByTime(500);
    });

    expect(mockedTrackEvent).toHaveBeenCalledTimes(2);
    expect(mockedTrackEvent).toHaveBeenLastCalledWith('catalog_search', {
      query_length: 6,
    });
    view.unmount();
  });
});
