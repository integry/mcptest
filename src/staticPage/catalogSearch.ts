import { trackEvent } from '../utils/analytics';
import { makeCatalogSearchRecord, rankCatalogSearch, MAX_CATALOG_QUERY_LENGTH, CATALOG_QUERY_TOO_LONG } from '../utils/catalogDiscovery';
import { catalogPageWindow, readCatalogPage, hasCatalogAppFilters } from '../utils/catalogPagination';
import { prerenderedScrollPositions, pushStaticHistoryEntry, readHistoryScroll } from './deferredMount';
import { syncCatalogMatchedTool } from './catalogMatchedTool';
import { STATIC_SEARCH_EDITED_ATTRIBUTE, syncCatalogRows, type PrerenderedCatalog } from './prerenderedCatalog';

type IndexEntry = { id: string; name: string; text: string; tools: string[]; category: string; html: string };

export const enhanceCatalogSearch = (
  shell: HTMLElement,
  search: HTMLInputElement,
  catalog: PrerenderedCatalog,
  onHandled: (element: Element) => void,
  onUnavailable: () => void = () => {},
  mounting = false,
): void => {
  const mountView = search.closest<HTMLElement>('[data-catalog-mount]');
  const canServe = () => !hasCatalogAppFilters(new URLSearchParams(window.location.search));
  const count = shell.querySelector('.catalog-results-count strong')!;
  const empty = shell.querySelector<HTMLElement>('.catalog-empty-state')!;
  const emptyDescription = empty.querySelector('p');
  const defaultEmptyDescription = emptyDescription?.textContent ?? '';
  const region = shell.querySelector<HTMLElement>('.catalog-results-region')!;
  const pager = region.querySelector<HTMLElement>('.catalog-pagination');
  const prev = pager?.querySelector<HTMLButtonElement>('[data-catalog-prev]');
  const next = pager?.querySelector<HTMLButtonElement>('[data-catalog-next]');
  const label = pager?.querySelector<HTMLElement>('[data-catalog-page-label]');
  const loading = region.querySelector<HTMLElement>('[data-catalog-loading]');
  const panel = catalog.list.closest<HTMLElement>('.main-content');
  const initialIds = new Set(catalog.rows.keys());
  const fromRow = (row: HTMLLIElement) => ({
    id: row.dataset.catalogServerId!, name: row.querySelector('.catalog-server-title')?.textContent ?? '',
    text: row.dataset.catalogSearch ?? '', tools: row.dataset.catalogTools?.split(' ') ?? [],
    category: row.querySelector<HTMLAnchorElement>('.catalog-metadata-badge--category')!.pathname,
    html: '',
  });
  const records = (items: IndexEntry[]) => items.map(item => ({
    ...item, record: makeCatalogSearchRecord(item.id, item.name, item.text, item.tools),
  }));
  let rows = records(Array.from(catalog.rows.values(), fromRow));
  const indexHref = region.dataset.catalogRowIndex;
  // The initial HTML already contains the full index in small fixtures/catalogs.
  const needsIndex = rows.length < Number(count.textContent);
  let fullIndex: Promise<typeof rows> | undefined;
  const loadIndex = (): Promise<typeof rows> => {
    if (!needsIndex) return Promise.resolve(rows);
    if (!fullIndex) {
      fullIndex = (async () => {
        if (!indexHref || !/^\/catalog-row-index-[a-f0-9]{16}\.json$/.test(indexHref)) throw new Error('Missing catalog index');
        const response = await fetch(indexHref, { signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error('Catalog index unavailable');
        const entries: IndexEntry[] = await response.json();
        if (!Array.isArray(entries) || entries.length !== Number(initialCount)) throw new Error('Catalog index mismatch');
        // Versioned asset generated with escaped public rows at build time.
        return records(entries);
      })().catch(error => { fullIndex = undefined; throw error; });
    }
    return fullIndex;
  };
  const initialCount = count.textContent;
  const rail = Array.from(shell.querySelectorAll<HTMLAnchorElement>('.catalog-category-rail a'), link => ({
    link, path: link.pathname, count: link.querySelector('[aria-label]')!,
  }));
  let resultsTimer: number | undefined;
  let syncTimer: number | undefined;
  let lastQuery = new URLSearchParams(window.location.search).get('q')?.trim() ?? '';
  let requestedPage = readCatalogPage(new URLSearchParams(window.location.search));
  let revision = 0;
  let pendingScroll: { key: string | undefined; panelX: number; panelY: number } | undefined;
  let anchorFrame: number | undefined;
  let originalOverflowAnchor: string | undefined;
  const restorePanel = (position: NonNullable<typeof pendingScroll>) => {
    if (!panel?.isConnected || position.key !== window.history.state?.key) return;
    // Offscreen cards can finish layout after a page change. Do not let
    // scroll anchoring fight the explicit Back/Forward position.
    originalOverflowAnchor ??= panel.style.overflowAnchor || '';
    panel.style.overflowAnchor = 'none';
    panel.scrollTop = position.panelY;
    panel.scrollLeft = position.panelX;
    if (anchorFrame !== undefined) window.cancelAnimationFrame(anchorFrame);
    anchorFrame = window.requestAnimationFrame(() => {
      anchorFrame = window.requestAnimationFrame(() => {
        panel.style.overflowAnchor = originalOverflowAnchor ?? '';
        originalOverflowAnchor = undefined;
        anchorFrame = undefined;
      });
    });
  };
  const queryString = (query: string) => query ? `?${new URLSearchParams({ q: query })}` : '';
  const writeUrl = (push: boolean) => {
    if (!shell.isConnected) return;
    const query = search.value.trim();
    const url = new URL(window.location.href);
    if (query) url.searchParams.set('q', query);
    else url.searchParams.delete('q');
    if (requestedPage > 1) url.searchParams.set('page', String(requestedPage));
    else url.searchParams.delete('page');
    if (url.href !== window.location.href) {
      if (push) {
        pushStaticHistoryEntry(url, panel);
        pendingScroll = { key: window.history.state?.key, panelX: 0, panelY: 0 };
        restorePanel(pendingScroll);
      }
      else window.history.replaceState(window.history.state, '', url);
    }
    if (query && lastQuery !== query) trackEvent('catalog_search', { query_length: query.length });
    lastQuery = query;
  };
  const materialize = (item: IndexEntry): HTMLLIElement => {
    const retained = catalog.rows.get(item.id);
    if (retained) return retained;
    const template = document.createElement('template');
    template.innerHTML = item.html;
    const row = template.content.firstElementChild;
    if (!(row instanceof HTMLLIElement) || row.dataset.catalogServerId !== item.id) throw new Error('Invalid catalog row');
    catalog.rows.set(item.id, row);
    return row;
  };
  const updateResults = async () => {
    resultsTimer = undefined;
    if (!shell.isConnected || !canServe()) return;
    const currentRevision = ++revision;
    const query = search.value.trim();
    const params = queryString(query);
    try {
      if (needsIndex && rows.length < Number(initialCount)) {
        if (loading) { loading.hidden = false; loading.textContent = 'Loading catalog results…'; }
        catalog.list.setAttribute('aria-busy', 'true');
        rows = await loadIndex();
      }
      if (!shell.isConnected || currentRevision !== revision || query !== search.value.trim() || !canServe()) return;
      const matches = rankCatalogSearch(rows, query, item => item.record);
      const categories = new Map<string, number>();
      for (const { item } of matches) categories.set(item.category, (categories.get(item.category) ?? 0) + 1);
      const page = catalogPageWindow(matches.length, requestedPage);
      const wasClamped = requestedPage !== page.page;
      requestedPage = page.page;
      if (wasClamped) writeUrl(false);
      const visible = matches.slice(page.start, page.end).map(({ item, matchedTool }) => {
        const row = materialize(item);
        syncCatalogMatchedTool(row, matchedTool);
        return row;
      });
      syncCatalogRows(catalog.list, visible);
      const retained = new Set(visible);
      // Do not accumulate detached DOM for every visited page. Keep the
      // initial rows and current window for a seamless React handoff.
      for (const [id, row] of catalog.rows) if (!initialIds.has(id) && !retained.has(row)) catalog.rows.delete(id);
      for (const item of rail) {
        const total = item.path === '/catalog' ? matches.length : categories.get(item.path) ?? 0;
        item.count.textContent = String(total);
        item.count.setAttribute('aria-label', `${total} servers`);
        if (total || item.link.hasAttribute('aria-current')) {
          item.link.setAttribute('href', `${item.path}${params}`);
          item.link.removeAttribute('aria-disabled');
        } else {
          item.link.removeAttribute('href');
          item.link.setAttribute('aria-disabled', 'true');
        }
      }
      count.textContent = String(matches.length);
      catalog.list.hidden = matches.length === 0;
      empty.hidden = matches.length > 0;
      if (emptyDescription) emptyDescription.textContent = query.length > MAX_CATALOG_QUERY_LENGTH ? CATALOG_QUERY_TOO_LONG : defaultEmptyDescription;
      const focused = document.activeElement;
      if (pager) pager.hidden = page.pages === 1;
      if (prev) prev.disabled = page.page === 1;
      if (next) next.disabled = page.page === page.pages;
      // A focused native button becoming disabled can leave keyboard users
      // at the document body. Keep them on the remaining page control.
      if (focused === prev && prev?.disabled && next && !next.disabled) next.focus({ preventScroll: true });
      if (focused === next && next?.disabled && prev && !prev.disabled) prev.focus({ preventScroll: true });
      if (label) label.textContent = page.label;
      if (loading) loading.hidden = true;
      mountView?.setAttribute('data-catalog-mount', 'ready');
      catalog.list.removeAttribute('aria-busy');
      if (pendingScroll) {
        restorePanel(pendingScroll);
        pendingScroll = undefined;
      }
    } catch {
      if (!shell.isConnected || currentRevision !== revision) return;
      if (mountView && mountView.getAttribute('data-catalog-mount') !== 'ready') {
        // A failed fallback remains visibly unavailable, with a native reload.
        mountView.setAttribute('data-catalog-mount', 'failed');
      } else if (loading) { loading.hidden = false; loading.textContent = 'Could not load catalog results. Opening the full catalog…'; }
      catalog.list.removeAttribute('aria-busy');
      onUnavailable();
    }
  };
  const scheduleResults = () => {
    // Leave the native edit/caret task before replacing rows.
    if (resultsTimer === undefined) resultsTimer = window.setTimeout(() => { void updateResults(); }, 0);
  };
  const searchChanged = () => {
    search.setAttribute(STATIC_SEARCH_EDITED_ATTRIBUTE, '');
    requestedPage = 1;
    // Reset the page before a potential React handoff; the query remains
    // debounced and the edited input carries its current value through mount.
    const url = new URL(window.location.href);
    if (url.searchParams.has('page')) {
      url.searchParams.delete('page');
      window.history.replaceState(window.history.state, '', url);
    }
    scheduleResults();
    window.clearTimeout(syncTimer);
    // A native retry must use the current edit even while the app or index
    // is still unavailable. Keep normal static search's debounce otherwise.
    if (mountView && mountView.getAttribute('data-catalog-mount') !== 'ready') writeUrl(false);
    else syncTimer = window.setTimeout(() => writeUrl(false), 300);
  };
  search.addEventListener('focus', () => { if (!mounting) void loadIndex().catch(() => {}); }, { once: true });
  search.addEventListener('input', searchChanged);
  if (pager) pager.setAttribute('data-static-catalog-pager', '');
  const changePage = (button: HTMLButtonElement, delta: number) => {
    onHandled(button);
    const page = catalogPageWindow(Number(count.textContent), requestedPage + delta).page;
    if (page === requestedPage || resultsTimer !== undefined || catalog.list.hasAttribute('aria-busy')
      || (mountView && mountView.getAttribute('data-catalog-mount') !== 'ready')) return;
    requestedPage = page;
    window.clearTimeout(syncTimer);
    writeUrl(true);
    scheduleResults();
  };
  prev?.addEventListener('click', () => changePage(prev, -1));
  next?.addEventListener('click', () => changePage(next, 1));
  // Preserve the full search, never the result page, on native category links.
  const updateBadgeDestination = (event: Event) => {
    const badge = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('.catalog-metadata-badge--category');
    if (badge) badge.search = queryString(search.value.trim());
  };
  for (const type of ['pointerdown', 'click', 'contextmenu']) shell.addEventListener(type, updateBadgeDestination);
  const clear = empty.querySelector('[data-static-catalog-clear]');
  clear?.addEventListener('click', () => {
    onHandled(clear);
    search.value = '';
    search.focus();
    searchChanged();
  });
  if (search.hasAttribute(STATIC_SEARCH_EDITED_ATTRIBUTE)) searchChanged();
  else if (lastQuery || requestedPage > 1) {
    search.value = lastQuery;
    // Direct filtered/page links already start the full app. Do not fetch
    // the large static row index merely to replace it at the same time.
    // Real edits and paging still use the static index if needed.
    if (!mounting) scheduleResults();
  }
  // App or handoff loading may fail before or after this chunk arrives.
  // Only the all-server q/page path can be fulfilled by the public row index.
  mountView?.addEventListener('catalog-mount-failed', scheduleResults);
  if (mountView?.getAttribute('data-catalog-mount') === 'failed') scheduleResults();
  const restoreSearch = () => {
    if (!shell.isConnected) {
      window.removeEventListener('popstate', restoreSearch);
      return;
    }
    window.clearTimeout(syncTimer);
    const params = new URLSearchParams(window.location.search);
    const query = params.get('q')?.trim() ?? '';
    const page = readCatalogPage(params);
    const key = window.history.state?.key;
    const previousPosition = (key ? prerenderedScrollPositions.get(key) : undefined) ?? readHistoryScroll();
    // Paging followed by a search/reset can leave two distinct history keys
    // at the exact same URL/query/page. The position belongs to the key, not
    // to the URL or whether the result rows need changing.
    pendingScroll = previousPosition ? { key, ...previousPosition } : undefined;
    if (pendingScroll) restorePanel(pendingScroll);
    if (query === search.value && page === requestedPage) {
      if (resultsTimer === undefined && !catalog.list.hasAttribute('aria-busy')) pendingScroll = undefined;
      return;
    }
    lastQuery = search.value = query;
    requestedPage = page;
    if (!pendingScroll) {
      pendingScroll = { key, panelX: 0, panelY: 0 };
      restorePanel(pendingScroll);
    }
    // Restore again after the asynchronous rows are placed; this first pass
    // also serves a visitor who starts hydrating immediately after Back.
    search.removeAttribute(STATIC_SEARCH_EDITED_ATTRIBUTE);
    scheduleResults();
  };
  window.addEventListener('popstate', restoreSearch);
};
