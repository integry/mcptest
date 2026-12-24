import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const catalogMocks = vi.hoisted(() => ({
  filteredServers: [] as Array<{ id: string }>,
  page: 1,
  setPage: vi.fn(),
  setSearchQuery: vi.fn(),
  setOauthFilter: vi.fn(),
  setCategory: vi.fn(),
  setSortOrder: vi.fn(),
}));

vi.mock('../hooks/useCatalog', () => ({
  useCatalog: () => ({
    allServers: [{ id: 'example' }],
    filteredServers: catalogMocks.filteredServers,
    page: catalogMocks.page,
    setPage: catalogMocks.setPage,
    toolMatches: new Map(),
    categories: ['Developer tools'],
    categoryCounts: {
      all: 0,
      categories: [{ category: 'Developer tools', count: 0 }],
    },
    searchQuery: 'ASDFASDF',
    setSearchQuery: catalogMocks.setSearchQuery,
    oauthFilter: 'oauth',
    setOauthFilter: catalogMocks.setOauthFilter,
    category: 'Developer tools',
    setCategory: catalogMocks.setCategory,
    categoryNotFound: false,
    filterSearch: '?q=ASDFASDF&auth=oauth&sort=name',
    sortOrder: 'name',
    setSortOrder: catalogMocks.setSortOrder,
  }),
}));

vi.mock('./CatalogServerCard', () => ({
  default: () => null,
}));

import CatalogView from './CatalogView';
import { readStylesheet } from '../styles/readStylesheet';

beforeAll(() => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

describe('CatalogView', () => {
  beforeEach(() => {
    catalogMocks.filteredServers = [];
    catalogMocks.page = 1;
    vi.clearAllMocks();
  });

  it('resets panel scroll after a page action and keeps keyboard focus at the page boundary', () => {
    catalogMocks.filteredServers = Array.from({ length: 51 }, (_, index) => ({ id: `page-${index}` }));
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const view = () => <MemoryRouter initialEntries={['/catalog']}><div className="main-content"><CatalogView onTestServer={vi.fn()} /></div></MemoryRouter>;
    try {
      act(() => root.render(view()));
      const panel = container.querySelector<HTMLElement>('.main-content')!;
      const next = container.querySelector<HTMLButtonElement>('[data-catalog-next]')!;
      const previous = container.querySelector<HTMLButtonElement>('[data-catalog-prev]')!;
      panel.scrollTop = 243;
      next.focus();
      act(() => next.click());
      expect(catalogMocks.setPage).toHaveBeenCalledWith(2);
      // The hook owns the selected page and React commits the incoming rows.
      catalogMocks.page = 2;
      act(() => root.render(view()));
      expect(panel.scrollTop).toBe(0);
      expect(next.disabled).toBe(true);
      expect(document.activeElement).toBe(previous);
      panel.scrollTop = 120;
      act(() => previous.click());
      catalogMocks.page = 1;
      act(() => root.render(view()));
      expect(panel.scrollTop).toBe(0);
      expect(previous.disabled).toBe(true);
      expect(document.activeElement).toBe(next);
    } finally { act(() => root.unmount()); container.remove(); }
  });

  it('anchors the search field with an icon and offers to clear every filter', () => {
    const container = document.createElement('div');
    const root = createRoot(container);

    act(() => {
      root.render(<MemoryRouter initialEntries={['/catalog']}><CatalogView onTestServer={vi.fn()} /></MemoryRouter>);
    });

    const searchIcon = container.querySelector('.catalog-search-field .catalog-search-icon');
    const emptyState = container.querySelector('.catalog-empty-state');
    const clearButton = emptyState?.querySelector<HTMLButtonElement>('button');

    expect(searchIcon?.classList).toContain('bi-search');
    expect(searchIcon?.getAttribute('aria-hidden')).toBe('true');
    expect(emptyState?.querySelector('h3')?.textContent).toContain(
      'No servers match your search and filters'
    );
    expect(clearButton?.textContent).toContain('Clear all filters');

    act(() => {
      clearButton?.click();
    });

    expect(catalogMocks.setSearchQuery).toHaveBeenCalledWith('');
    expect(catalogMocks.setOauthFilter).toHaveBeenCalledWith('all');
    expect(catalogMocks.setCategory).toHaveBeenCalledWith('all');
    expect(catalogMocks.setSortOrder).toHaveBeenCalledWith('catalog-order');

    const sortSelect = container.querySelector<HTMLSelectElement>('.catalog-sort-field select');
    expect(sortSelect?.value).toBe('name');
    expect(sortSelect?.selectedOptions[0]?.textContent).toBe('Sort: Name');
    expect(sortSelect?.labels[0]?.textContent).toBe('Sort');
    expect(sortSelect?.labels[0]?.classList).toContain('visually-hidden');

    const categoryRail = container.querySelector<HTMLElement>('.catalog-category-rail');
    expect(categoryRail?.getAttribute('aria-label')).toBe('Catalog categories');
    const railOptions = categoryRail?.querySelectorAll<HTMLElement>('.catalog-category-option') ?? [];
    expect(railOptions).toHaveLength(2);
    // An emptied category is inert; the selected one links to its page with the other filters.
    expect(railOptions[0]?.tagName).toBe('SPAN');
    expect(railOptions[0]?.getAttribute('aria-disabled')).toBe('true');
    expect(railOptions[1]?.getAttribute('href')).toBe('/catalog/developer-tools?q=ASDFASDF&auth=oauth&sort=name');
    expect(railOptions[1]?.getAttribute('aria-current')).toBe('page');

    act(() => {
      root.unmount();
    });
  });

  it('renders servers as one dense list of rows instead of a card grid', () => {
    catalogMocks.filteredServers = [{ id: 'example' }, { id: 'example-2' }];
    const container = document.createElement('div');
    const root = createRoot(container);

    act(() => {
      root.render(<MemoryRouter initialEntries={['/catalog']}><CatalogView onTestServer={vi.fn()} /></MemoryRouter>);
    });

    const list = container.querySelector<HTMLElement>('ul.catalog-server-list');
    const rows = container.querySelectorAll('li.catalog-server-list-item');
    const catalogCss = readStylesheet();

    expect(list?.getAttribute('aria-label')).toBe('Catalog servers');
    expect(rows).toHaveLength(2);
    expect(container.querySelector('.row.g-3, .catalog-result-column, .catalog-server-card')).toBeNull();
    expect(catalogCss).not.toMatch(/\.catalog-result-column/);
    // One surface holding hairline-divided rows, not a grid of cards.
    expect(catalogCss).toMatch(/\.catalog-server-list\s*\{[^}]*border:\s*1px solid var\(--border-color\);/);
    expect(catalogCss).toMatch(/\.catalog-server-list-item\s*\{[^}]*border-bottom:\s*1px solid var\(--border-color\);/);

    act(() => {
      root.unmount();
    });
  });

  it('keeps catalog actions visually light and aligns the outline action to the right', () => {
    const catalogCss = readStylesheet();
    const actionRule = catalogCss.match(/\.catalog-card-actions\s*\{([^}]*)\}/)?.[1] ?? '';
    const reportRule = catalogCss.match(/\.catalog-report-link\s*\{([^}]*)\}/)?.[1] ?? '';
    const reportHoverRule =
      catalogCss.match(/\.catalog-report-link:hover\s*\{([^}]*)\}/)?.[1] ?? '';
    const testRule =
      catalogCss.match(/\.catalog-test-button\.btn-outline-primary\s*\{([^}]*)\}/)?.[1] ?? '';

    expect(actionRule).toMatch(/flex-direction:\s*column;/);
    expect(actionRule).toMatch(/align-items:\s*flex-end;/);
    const phone = catalogCss.slice(catalogCss.indexOf('@container catalog (width < 44rem)'));
    expect(phone).toMatch(/\.catalog-card-actions\s*\{[^}]*flex-direction:\s*row;[^}]*flex-wrap:\s*wrap;/);
    expect(reportRule).toMatch(/color:\s*var\(--catalog-secondary-text\);/);
    expect(reportRule).toMatch(/font-weight:\s*500;/);
    expect(reportRule).toMatch(/text-decoration:\s*none;/);
    expect(reportRule).not.toMatch(/flex:/);
    expect(reportHoverRule).toMatch(/text-decoration:\s*underline;/);
    expect(reportHoverRule).toMatch(/color:\s*var\(--primary-color\);/);
    expect(testRule).toMatch(/margin-left:\s*auto;/);
    expect(testRule).not.toMatch(/flex:/);
  });

  it('marks the active category like the active sidebar item: accent wash, rail and accent text', () => {
    const catalogCss = readStylesheet();
    const activeCategoryRule = catalogCss.match(
      /\.catalog-category-option\[aria-current='page'\]\s*\{([^}]*)\}/
    )?.[1] ?? '';

    expect(activeCategoryRule).toMatch(/(?:^|[^-])color:\s*var\(--accent-text\);/);
    expect(activeCategoryRule).toMatch(/background:\s*var\(--accent-wash\);/);
    expect(activeCategoryRule).toMatch(/box-shadow:\s*inset var\(--rail-width\) 0 0 var\(--primary-color\);/);
    expect(activeCategoryRule).toMatch(/font-weight:\s*var\(--weight-semibold\);/);
  });

  it('folds the three selects into a Filters disclosure that counts the active filters', () => {
    const container = document.createElement('div');
    const root = createRoot(container);

    act(() => {
      root.render(<MemoryRouter initialEntries={['/catalog']}><CatalogView onTestServer={vi.fn()} /></MemoryRouter>);
    });

    const filters = container.querySelector<HTMLElement>('.catalog-filters')!;
    const toggle = filters.querySelector<HTMLButtonElement>('.catalog-filters-toggle')!;
    const fields = filters.querySelector<HTMLElement>('.catalog-filter-fields')!;

    // Search stays first and outside the disclosure.
    expect(filters.firstElementChild?.classList).toContain('catalog-search-field');
    expect(fields.contains(filters.querySelector('.catalog-search-field'))).toBe(false);
    expect(fields.querySelectorAll('select')).toHaveLength(3);
    expect(toggle.textContent).toContain('Filters');
    // Mocked state: auth "oauth", category "Developer tools", sort "name" are all non-default.
    expect(toggle.querySelector('.catalog-filters-count')?.textContent).toBe('3');
    expect(fields.dataset.activeFilters).toBe('3');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBe(fields.id);
    expect(fields.classList).not.toContain('is-open');

    act(() => {
      toggle.click();
    });

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(fields.classList).toContain('is-open');

    // Desktop keeps the grid: the wrapper is transparent and the toggle hidden until the phone breakpoint.
    const catalogCss = readStylesheet();
    expect(catalogCss).toMatch(/\.catalog-filter-fields\s*\{\s*display:\s*contents;\s*\}/);
    expect(catalogCss).toMatch(/\.catalog-filters-toggle\s*\{\s*display:\s*none;\s*\}/);
    const phone = catalogCss.slice(catalogCss.indexOf('@container catalog (width < 44rem)'));
    expect(phone).toMatch(/\.catalog-filters-toggle\s*\{[^}]*display:\s*flex;[^}]*min-height:\s*2\.75rem;/);
    expect(phone).toMatch(/\.catalog-filter-fields\s*\{\s*display:\s*none;\s*\}/);
    expect(phone).toMatch(/\.catalog-filter-fields\.is-open\s*\{[^}]*display:\s*grid;/);

    act(() => {
      root.unmount();
    });
  });
});
