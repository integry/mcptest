import { catalogPageWindow } from '../utils/catalogPagination';
import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useCatalog } from '../hooks/useCatalog';
import { trackEvent } from '../utils/analytics';
import {
  CATALOG_CATEGORY_ALL,
  type CatalogServer,
  type CatalogSortOrder,
  type OAuthFilter,
} from '../types/catalog';
import {
  CATALOG_PATH,
  getCatalogCategoryIntro,
  getCatalogCategoryPath,
  getCatalogCategorySlugFromPath,
  summarizeCatalogCategory,
} from '../utils/catalogCategories';
import CatalogServerCard from './CatalogServerCard';
import { CatalogCategoryFooter, CatalogCategorySummaryList } from './CatalogCategoryDetails';
import { getPrerenderedCatalog, STATIC_SEARCH_EDITED_ATTRIBUTE, syncCatalogRows } from '../staticPage/prerenderedCatalog';
import { syncCatalogMatchedTool } from '../staticPage/catalogMatchedTool';
import { MAX_CATALOG_QUERY_LENGTH, CATALOG_OBSERVED_TOOL_NOTE, CATALOG_QUERY_TOO_LONG } from '../utils/catalogDiscovery';
import { internalLinkPath } from '../utils/internalLink';
import './CatalogCategory.css';

interface CatalogViewProps {
  isActive?: boolean;
  onTestServer: (server: CatalogServer) => void;
}

const OAUTH_FILTER_OPTIONS: Array<{ value: OAuthFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'no-auth', label: 'No auth' },
  { value: 'oauth', label: 'OAuth' },
  { value: 'bearer-token', label: 'Bearer' },
  { value: 'api-token', label: 'API token' },
  { value: 'api-key', label: 'API key' },
];

const SORT_OPTIONS: Array<{ value: CatalogSortOrder; label: string }> = [
  { value: 'catalog-order', label: 'Catalog order' },
  { value: 'name', label: 'Name' },
  { value: 'recently-tested', label: 'Recently tested' },
  { value: 'browser-ready', label: 'Browser ready' },
];

const CatalogView: React.FC<CatalogViewProps> = ({ onTestServer, isActive = true }) => {
  const Heading = isActive ? 'h1' : 'h2';
  const location = useLocation();
  const lastCatalogPath = useRef(location.pathname);
  useLayoutEffect(() => {
    if (isActive) lastCatalogPath.current = location.pathname;
  }, [isActive, location.pathname]);
  // Keep the mounted list attached while another view is active. Its rows
  // retain their measured heights for the router's Back/Forward scroll.
  const pathname = isActive ? location.pathname : lastCatalogPath.current;
  const prerendered = getPrerenderedCatalog(pathname);
  const prerenderedSearch = prerendered?.list.closest('[data-deferred-mount]')
    ?.querySelector<HTMLInputElement>(`#catalog-search[${STATIC_SEARCH_EDITED_ATTRIBUTE}]`)?.value;
  const {
    allServers,
    filteredServers,
    page,
    setPage,
    toolMatches,
    categoryCounts,
    searchQuery,
    setSearchQuery,
    oauthFilter,
    setOauthFilter,
    category,
    setCategory,
    categoryNotFound,
    filterSearch = '',
    sortOrder,
    setSortOrder,
  } = useCatalog(prerenderedSearch);
  const pageWindow = catalogPageWindow(filteredServers.length, page);
  const paging = pathname === CATALOG_PATH;
  const visibleServers = useMemo(() => paging ? filteredServers.slice(pageWindow.start, pageWindow.end) : filteredServers,
    [paging, filteredServers, pageWindow.start, pageWindow.end]);
  const viewRef = useRef<HTMLDivElement>(null);
  const pageAction = useRef<{ button: HTMLButtonElement; focused: boolean } | undefined>(undefined);
  const movePage = (nextPage: number, button: HTMLButtonElement) => {
    pageAction.current = { button, focused: button === document.activeElement };
    setPage(nextPage);
  };
  useLayoutEffect(() => {
    const action = pageAction.current;
    if (!action) return;
    pageAction.current = undefined;
    const panel = viewRef.current?.closest<HTMLElement>('.main-content');
    // React's route snapshot saves the outgoing offset before this layout
    // effect. Only an explicit page action resets the incoming scroll.
    if (panel) { panel.scrollTop = 0; panel.scrollLeft = 0; }
    if (action.focused && action.button.disabled) {
      const selector = action.button.hasAttribute('data-catalog-next') ? '[data-catalog-prev]' : '[data-catalog-next]';
      viewRef.current?.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true });
    }
  }, [pageWindow.page]);
  const reuseRows = useMemo(
    () => prerendered && visibleServers.every(server => prerendered.rows.has(server.id)),
    [visibleServers, prerendered]
  );
  const testServer = (server: CatalogServer) => {
    trackEvent('catalog_open_server', { server_id: server.id, surface: 'list' });
    onTestServer(server);
  };
  const idPrefix = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Stable control IDs let deferredMount restore focus after the static swap.
  const filterFieldsId = 'catalog-filter-fields';
  // On /catalog/<slug> the category is the page itself, not a filter.
  const onCategoryPage = getCatalogCategorySlugFromPath(pathname) !== null;
  const categorySummary = useMemo(
    () => (onCategoryPage && category !== CATALOG_CATEGORY_ALL
      ? summarizeCatalogCategory(allServers, category)
      : undefined),
    [allServers, category, onCategoryPage]
  );
  // Search is always visible, so it does not count; the three selects do.
  const activeFilterCount = [
    oauthFilter !== 'all',
    category !== CATALOG_CATEGORY_ALL && !onCategoryPage,
    sortOrder !== 'catalog-order',
  ].filter(Boolean).length;

  const handleResetFilters = () => {
    setSearchQuery('');
    setOauthFilter('all');
    if (!onCategoryPage) setCategory(CATALOG_CATEGORY_ALL);
    setSortOrder('catalog-order');
  };

  if (categoryNotFound) {
    return (
      <div className="catalog-view">
        <section className="catalog-empty-state" aria-labelledby={`${idPrefix}-catalog-missing-title`}>
          <Heading id={`${idPrefix}-catalog-missing-title`} className="h3">Catalog category not found</Heading>
          <p>No catalog category has this address. It may have been renamed, or its servers moved to another category.</p>
          <Link className="btn btn-outline-primary" to={CATALOG_PATH}>Browse every category</Link>
        </section>
      </div>
    );
  }

  const totalInScope = categorySummary?.count ?? allServers.length;

  return (
    <div className="catalog-view" ref={viewRef}>
      <div className="catalog-command-bar">
        <div className="catalog-command-copy">
          {categorySummary ? (
            <>
              <nav aria-label="Breadcrumb" className="catalog-category-breadcrumb">
                <Link to={{ pathname: CATALOG_PATH, search: filterSearch }}>Server catalog</Link>
                <span aria-hidden="true">/</span>
                <span aria-current="page">{categorySummary.category}</span>
              </nav>
              <Heading className="mb-1">{categorySummary.category} MCP servers</Heading>
              <p className="catalog-category-intro">
                {getCatalogCategoryIntro(categorySummary).join(' ')}
              </p>
              <CatalogCategorySummaryList summary={categorySummary} />
            </>
          ) : (
            <>
              <Heading className="mb-1">Remote MCP server catalog</Heading>
              <p className="text-muted mb-0">
                Inspect transport, protocol era, and authentication before you connect.
              </p>
              <p className="text-muted small mb-0 mt-1">{CATALOG_OBSERVED_TOOL_NOTE}</p>
            </>
          )}
          <Link to="/submit" className="btn btn-outline-secondary mt-3">
            <i className="bi bi-plus-lg" aria-hidden="true" /> Submit server
          </Link>
          <div className="catalog-results-bar" aria-live="polite">
            <p className="catalog-results-count">
              {paging ? 'Matching' : 'Showing'} <strong>{filteredServers.length}</strong> of {totalInScope}{' '}
              {categorySummary ? `${categorySummary.category} ` : ''}
              {totalInScope === 1 ? 'server' : 'servers'}
            </p>
          </div>
        </div>

        <div className="catalog-filters">
          <div className="catalog-search-field">
            <i className="bi bi-search catalog-search-icon" aria-hidden="true" />
            <input
              id="catalog-search"
              type="search"
              className="form-control"
              aria-label="Search servers"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              maxLength={MAX_CATALOG_QUERY_LENGTH}
              placeholder="Search servers, tools, URLs or tags"
            />
          </div>

          <button
            type="button"
            className="catalog-filters-toggle"
            aria-expanded={filtersOpen}
            aria-controls={filterFieldsId}
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <i className="bi bi-sliders" aria-hidden="true" />
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="catalog-filters-count" aria-label={`${activeFilterCount} active`}>
                {activeFilterCount}
              </span>
            )}
            <i className="bi bi-chevron-down catalog-filters-chevron" aria-hidden="true" />
          </button>

          <div
            id={filterFieldsId}
            className={`catalog-filter-fields${filtersOpen ? ' is-open' : ''}`}
            data-active-filters={activeFilterCount}
          >
          <div className="catalog-auth-field">
            <label className="visually-hidden" htmlFor="catalog-auth">
              Authentication
            </label>
            <select
              id="catalog-auth"
              className="form-select"
              value={oauthFilter}
              onChange={(event) => setOauthFilter(event.target.value as OAuthFilter)}
            >
              {OAUTH_FILTER_OPTIONS.map((option) => {
                return (
                  <option key={option.value} value={option.value}>
                    Authentication: {option.label}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="catalog-sort-field">
            <label className="visually-hidden" htmlFor="catalog-sort">
              Sort
            </label>
            <select
              id="catalog-sort"
              className="form-select"
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value as CatalogSortOrder)}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  Sort: {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="catalog-category-field">
            <label className="visually-hidden" htmlFor="catalog-category">
              Category
            </label>
            <select
              id="catalog-category"
              className="form-select"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              <option value={CATALOG_CATEGORY_ALL} disabled={categoryCounts.all === 0}>
                Category: All ({categoryCounts.all})
              </option>
              {categoryCounts.categories.map(({ category: catalogCategory, count }) => (
                <option key={catalogCategory} value={catalogCategory} disabled={count === 0}>
                  Category: {catalogCategory} ({count})
                </option>
              ))}
            </select>
          </div>
          </div>
        </div>
      </div>

      <div className="catalog-content-layout">
        <nav className="catalog-category-rail" aria-label="Catalog categories">
          <p className="catalog-category-heading">Categories</p>
          <CategoryRailLink
            label="All"
            count={categoryCounts.all}
            to={{ pathname: CATALOG_PATH, search: filterSearch }}
            current={category === CATALOG_CATEGORY_ALL}
            onSelect={() => setCategory(CATALOG_CATEGORY_ALL)}
          />
          {categoryCounts.categories.map(({ category: catalogCategory, count }) => (
            <CategoryRailLink
              key={catalogCategory}
              label={catalogCategory}
              count={count}
              to={{ pathname: getCatalogCategoryPath(catalogCategory), search: filterSearch }}
              current={category === catalogCategory}
              onSelect={() => setCategory(catalogCategory)}
            />
          ))}
        </nav>

        <div className="catalog-results-region">
          {paging && pageWindow.pages > 1 && <nav className="catalog-pagination" aria-label="Catalog result pages">
            <button type="button" className="btn btn-outline-secondary" id="catalog-page-prev" data-catalog-prev disabled={pageWindow.page === 1} onClick={event => movePage(pageWindow.page - 1, event.currentTarget)}>Previous</button>
            <span data-catalog-page-label aria-live="polite">{pageWindow.label}</span>
            <button type="button" className="btn btn-outline-secondary" id="catalog-page-next" data-catalog-next disabled={pageWindow.page === pageWindow.pages} onClick={event => movePage(pageWindow.page + 1, event.currentTarget)}>Next</button>
          </nav>}
          {filteredServers.length === 0 ? (
            <section
              className="catalog-empty-state"
              aria-labelledby={`${idPrefix}-catalog-empty-title`}
            >
              <div className="catalog-empty-state-icon" aria-hidden="true">
                <i className="bi bi-search" />
              </div>
              <h3 id={`${idPrefix}-catalog-empty-title`}>
                No servers match your search and filters
              </h3>
              <p>
                {searchQuery.trim().length > MAX_CATALOG_QUERY_LENGTH ? CATALOG_QUERY_TOO_LONG : 'Change the search or filters, or clear them to see every server in scope.'}
              </p>
              <button
                type="button"
                className="btn btn-outline-primary"
                onClick={handleResetFilters}
              >
                Clear all filters
              </button>
            </section>
          ) : reuseRows && prerendered ? (
            <PrerenderedCatalogRows catalog={prerendered} servers={visibleServers} toolMatches={toolMatches} filterSearch={filterSearch} onTest={testServer} />
          ) : (
            <ul className="catalog-server-list" aria-label="Catalog servers">
              {visibleServers.map((server) => (
                <li key={server.id} className="catalog-server-list-item">
                  <CatalogServerCard
                    server={server}
                    onTest={testServer}
                    categorySearch={filterSearch}
                    matchedTool={toolMatches.get(server.id)}
                  />
                </li>
              ))}
            </ul>
          )}
          {categorySummary && <CatalogCategoryFooter summary={categorySummary} />}
        </div>
      </div>
    </div>
  );
};

/** React controls filters and navigation while the server-rendered list keeps its existing nodes. */
function PrerenderedCatalogRows({ catalog, servers, filterSearch, toolMatches, onTest }: {
  catalog: NonNullable<ReturnType<typeof getPrerenderedCatalog>>;
  servers: CatalogServer[];
  toolMatches: ReadonlyMap<string, string>;
  filterSearch: string;
  onTest: (server: CatalogServer) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const serversById = useMemo(() => new Map(servers.map(server => [server.id, server])), [servers]);

  useLayoutEffect(() => {
    const { list, rows } = catalog;
    const visible = servers.map(server => rows.get(server.id)!);
    syncCatalogRows(list, visible);
    for (const row of visible) {
      syncCatalogMatchedTool(row, toolMatches.get(row.dataset.catalogServerId!));
      const category = row.querySelector<HTMLAnchorElement>('.catalog-metadata-badge--category');
      if (category && category.search !== filterSearch) category.search = filterSearch;
    }
    list.hidden = false;
    if (list.parentElement !== host.current) host.current!.append(list);
  }, [catalog, servers, filterSearch, toolMatches]);

  return <div ref={host} onClick={event => {
    const path = internalLinkPath(event);
    if (!path) return;
    const target = event.target as Element;
    const testLink = target.closest('.catalog-test-button');
    if (testLink) {
      event.preventDefault();
      const row = testLink.closest<HTMLLIElement>('[data-catalog-server-id]');
      const server = row && serversById.get(row.dataset.catalogServerId!);
      if (server && server.status !== 'offline') onTest(server);
    } else {
      event.preventDefault();
      navigate(path);
    }
  }} />;
}

interface CategoryRailLinkProps {
  label: string;
  count: number;
  to: { pathname: string; search: string };
  current: boolean;
  onSelect: () => void;
}

/** A category in the rail is a link to its page; a category the search empties is inert. */
const CategoryRailLink: React.FC<CategoryRailLinkProps> = ({ label, count, to, current, onSelect }) => {
  const content = (
    <>
      <span>{label}</span>
      <span aria-label={`${count} servers`}>{count}</span>
    </>
  );
  if (count === 0 && !current) {
    return <span className="catalog-category-option" aria-disabled="true">{content}</span>;
  }
  return (
    <Link
      className="catalog-category-option"
      to={to}
      aria-current={current ? 'page' : undefined}
      onClick={(event) => {
        // setCategory navigates and records the filter analytics event.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        onSelect();
      }}
    >
      {content}
    </Link>
  );
};

export default CatalogView;
