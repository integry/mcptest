import { snapshotStaticPageState } from '../src/staticPage/snapshotState';
import { gzipSync } from 'node:zlib';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { deferMountUntilInput, prerenderedScrollPositions } from '../src/staticPage/deferredMount';
import { enhanceStaticPage, isHandledByStaticPage } from '../src/staticPage/staticPage';
import CatalogView from '../src/components/CatalogView';
import { enhanceCatalogSearch } from '../src/staticPage/catalogSearch';
import { capturePrerenderedCatalog, getPrerenderedCatalog } from '../src/staticPage/prerenderedCatalog';
import { CATALOG_PAGE_SIZE } from '../src/utils/catalogPagination';
import { getCatalogServers, sortCatalogServers } from '../src/utils/catalogUtils';
import pageMetadata from '../src/data/pageMetadata.json';
import generator from './generate-seo-pages.js';

const servers = getCatalogServers();
// DOMParser treats noscript markup as rendered; emulate a scripting-enabled
// browser for interactive parity. The raw HTML and native links are checked separately.
const parse = (html: string) => new DOMParser().parseFromString(html.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ''), 'text/html');
const index = '<html><head><title>Catalog</title></head><body><div id="root"></div></body></html>';
const rowIndex = generator.buildCatalogRowIndex(servers);
const staticHtml = generator.renderCatalogHtml(index, pageMetadata.catalog, { servers, rowIndexHref: rowIndex.href });
const fallback = parse(staticHtml);
const react = parse(renderToStaticMarkup(<MemoryRouter initialEntries={['/catalog']}><CatalogView onTestServer={() => {}} /></MemoryRouter>));
const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, ' ').trim();

function describeCatalog(doc: Document) {
  return {
    heading: text(doc.querySelector('.catalog-view h2')),
    count: text(doc.querySelector('.catalog-results-count')),
    search: doc.querySelector('.catalog-search-field input')?.getAttribute('placeholder'),
    selects: Array.from(doc.querySelectorAll('select'), select => ({
      id: select.id, value: select.value,
      options: Array.from(select.options, option => [option.value, text(option)]),
    })),
    rail: Array.from(doc.querySelectorAll('.catalog-category-rail a'), a => [text(a), a.getAttribute('href'), a.getAttribute('aria-current')]),
    rows: Array.from(doc.querySelectorAll('.catalog-server-row'), row => ({
      classes: Array.from(row.querySelectorAll('[class]'), node => node.getAttribute('class')?.replace(/ disabled$/, '')),
      title: text(row.querySelector('h3')),
      source: [text(row.querySelector('.catalog-listing-source')), row.querySelector('.catalog-listing-source')?.getAttribute('href')],
      url: [text(row.querySelector('.catalog-server-url')), row.querySelector('.catalog-server-url')?.getAttribute('title')],
      description: text(row.querySelector('.catalog-server-description')),
      badges: text(row.querySelector('.catalog-server-meta')),
      status: text(row.querySelector('.catalog-runtime-status')),
      report: row.querySelector('.catalog-report-link')?.getAttribute('href'),
      test: text(row.querySelector('.catalog-test-button')),
      testDisabled: row.querySelector('.catalog-test-button')?.hasAttribute('disabled') || row.querySelector('.catalog-test-button')?.getAttribute('aria-disabled') === 'true',
      logo: row.querySelector('img')?.getAttribute('src'),
    })),
  };
}

describe('catalog prerender parity', () => {
  it('keeps the real-data initial document bounded independently of deferred rows', () => {
    const htmlBytes = Buffer.byteLength(staticHtml);
    const gzipBytes = gzipSync(staticHtml).length;
    console.info(`Catalog prerender (${servers.length} servers): HTML ${htmlBytes} bytes, gzip ${gzipBytes}; lazy index ${Buffer.byteLength(rowIndex.json)} bytes, gzip ${gzipSync(rowIndex.json).length}.`);
    expect(htmlBytes).toBeLessThan(800_000);
    expect(gzipBytes).toBeLessThan(120_000);
    expect(fallback.querySelectorAll('.catalog-server-list > li')).toHaveLength(CATALOG_PAGE_SIZE);
  });

  it('matches the React heading, controls, categories and first result page', () => {
    expect(describeCatalog(fallback)).toEqual(describeCatalog(react));
    expect(fallback.querySelector('[data-deferred-mount]')).not.toBeNull();
    expect(fallback.querySelector('.catalog-search-field input')?.id).toBe(react.querySelector('.catalog-search-field input')?.id);
    expect(fallback.querySelector('.catalog-search-field input')?.hasAttribute('readonly')).toBe(false);
    expect(react.querySelector('.catalog-search-field input')?.hasAttribute('readonly')).toBe(false);
    expect(fallback.querySelectorAll('select[inert]')).toHaveLength(3);
    expect(react.querySelectorAll('select[inert]')).toHaveLength(0);
  });

  it('fetches the immutable directory only on interaction and renders an off-page result before React mounts', async () => {
    const request = vi.fn(async () => new Response(rowIndex.json));
    vi.stubGlobal('fetch', request);
    const before = window.location.href;
    window.history.replaceState(null, '', '/catalog');
    document.body.innerHTML = fallback.body.innerHTML;
    const root = document.getElementById('root')!;
    capturePrerenderedCatalog(root, '/catalog');
    const prerendered = getPrerenderedCatalog('/catalog')!;
    const search = root.querySelector<HTMLInputElement>('#catalog-search')!;
    const next = root.querySelector<HTMLButtonElement>('[data-catalog-next]')!;
    const previous = root.querySelector<HTMLButtonElement>('[data-catalog-prev]')!;
    const ordered = sortCatalogServers(servers, 'catalog-order');
    try {
      enhanceCatalogSearch(root, search, prerendered, () => {});
      expect(request).not.toHaveBeenCalled();
      next.click();
      await vi.waitFor(() => expect(prerendered.list.firstElementChild?.getAttribute('data-catalog-server-id')).toBe(ordered[50].id));
      expect(new URLSearchParams(location.search).get('page')).toBe('2');
      expect(prerendered.list.children).toHaveLength(50);
      expect(request).toHaveBeenCalledExactlyOnceWith(rowIndex.href, expect.objectContaining({ signal: expect.any(AbortSignal) }));
      previous.click();
      await vi.waitFor(() => expect(prerendered.list.firstElementChild?.getAttribute('data-catalog-server-id')).toBe(ordered[0].id));
      expect(new URLSearchParams(location.search).get('page')).toBeNull();
      next.click();
      await vi.waitFor(() => expect(prerendered.list.firstElementChild?.getAttribute('data-catalog-server-id')).toBe(ordered[50].id));
      const target = ordered.at(-1)!;
      search.value = target.id;
      search.dispatchEvent(new Event('input'));
      expect(new URLSearchParams(location.search).get('page')).toBeNull();
      await vi.waitFor(() => expect(prerendered.list.firstElementChild?.getAttribute('data-catalog-server-id')).toBe(target.id));
      expect(prerendered.list.children.length).toBeLessThanOrEqual(CATALOG_PAGE_SIZE);
      expect(prerendered.rows.size).toBeLessThanOrEqual(2 * CATALOG_PAGE_SIZE);
      expect(request).toHaveBeenCalledTimes(1);
    } finally {
      document.body.replaceChildren();
      capturePrerenderedCatalog(document.createElement('div'), '');
      window.history.replaceState(null, '', before);
      vi.unstubAllGlobals();
    }
  });

  it.each(['direct', 'back-forward', 'same-url'])('uses the production static pager history keys through mount (%s)', async (scenario) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(rowIndex.json)));
    const before = window.location.href;
    window.history.replaceState(null, '', '/catalog');
    document.body.innerHTML = fallback.body.innerHTML;
    const root = document.getElementById('root')!;
    const shell = root.firstElementChild as HTMLElement;
    capturePrerenderedCatalog(root, '/catalog');
    const panel = root.querySelector<HTMLElement>('.main-content')!;
    const search = root.querySelector<HTMLInputElement>('#catalog-search')!;
    const mount = deferMountUntilInput({
      root, shouldStartOnInput: () => false, isHandled: isHandledByStaticPage,
      snapshotState: snapshotStaticPageState,
      prepare: async () => async () => {
        // An app commit replaces the static shell and scrolling panel. Existing
        // React parity tests exercise the real controlled CatalogView separately.
        const replacement = shell.cloneNode(true) as HTMLElement;
        replacement.removeAttribute('data-deferred-mount');
        root.replaceChildren(replacement);
      },
    });
    const firstKey = window.history.state.key;
    enhanceStaticPage(shell);
    try {
      await vi.waitFor(() => expect(root.querySelector('[data-static-catalog-pager]')).not.toBeNull());
      panel.scrollTop = 137;
      root.querySelector<HTMLButtonElement>('[data-catalog-next]')!.click();
      await vi.waitFor(() => expect(root.querySelector('[data-catalog-page-label]')?.textContent).toContain('Results 51–100'));
      const secondKey = window.history.state.key;
      expect(secondKey).not.toBe(firstKey);
      expect(prerenderedScrollPositions.get(firstKey)?.panelY).toBe(137);
      expect(panel.scrollTop).toBe(0);
      if (scenario === 'same-url') {
        search.value = 'context7';
        search.dispatchEvent(new Event('input'));
        await vi.waitFor(() => expect(root.querySelector('.catalog-results-count strong')?.textContent).not.toBe(String(servers.length)));
        search.value = '';
        search.dispatchEvent(new Event('input'));
        await vi.waitFor(() => expect(root.querySelector('[data-catalog-page-label]')?.textContent).toContain('Results 1–50'));
        await vi.waitFor(() => expect(location.pathname + location.search).toBe('/catalog'));
        expect(window.history.state.key).toBe(secondKey);
      }
      panel.scrollTop = 251;
      if (scenario !== 'direct') {
        window.history.back();
        await vi.waitFor(() => expect(window.history.state.key).toBe(firstKey));
        await vi.waitFor(() => expect(root.querySelector('[data-catalog-page-label]')?.textContent).toContain('Results 1–50'));
        expect(panel.scrollTop).toBe(137);
        expect(prerenderedScrollPositions.get(secondKey)?.panelY).toBe(251);
        window.history.forward();
        await vi.waitFor(() => expect(window.history.state.key).toBe(secondKey));
        await vi.waitFor(() => expect(root.querySelector('[data-catalog-page-label]')?.textContent).toContain(scenario === 'same-url' ? 'Results 1–50' : 'Results 51–100'));
        expect(panel.scrollTop).toBe(251);
      }
      search.focus();
      mount();
      await vi.waitFor(() => expect(root.querySelector('[data-deferred-mount]')).toBeNull());
      await vi.waitFor(() => expect(root.querySelector<HTMLElement>('.main-content')?.scrollTop).toBe(251));
      expect(prerenderedScrollPositions.get(firstKey)?.panelY).toBe(137);
      expect(prerenderedScrollPositions.get(secondKey)?.panelY).toBe(251);
      expect(document.activeElement).toBe(root.querySelector('#catalog-search'));
    } finally {
      document.body.replaceChildren();
      capturePrerenderedCatalog(document.createElement('div'), '');
      prerenderedScrollPositions.clear();
      window.history.replaceState(null, '', before);
      vi.unstubAllGlobals();
    }
  });

  it('keeps the input and existing rows when the deferred directory fails, then requests the React fallback', async () => {
    const request = vi.fn(async () => { throw new Error('offline'); });
    const unavailable = vi.fn();
    vi.stubGlobal('fetch', request);
    document.body.innerHTML = fallback.body.innerHTML;
    const root = document.getElementById('root')!;
    capturePrerenderedCatalog(root, '/catalog');
    const prerendered = getPrerenderedCatalog('/catalog')!;
    const search = root.querySelector<HTMLInputElement>('#catalog-search')!;
    try {
      enhanceCatalogSearch(root, search, prerendered, () => {}, unavailable);
      search.value = 'off-page search';
      search.dispatchEvent(new Event('input'));
      await vi.waitFor(() => expect(unavailable).toHaveBeenCalledTimes(1));
      expect(search.value).toBe('off-page search');
      expect(prerendered.list.children).toHaveLength(CATALOG_PAGE_SIZE);
      expect(root.querySelector('[data-catalog-loading]')?.textContent).toContain('Could not load');
    } finally {
      document.body.replaceChildren();
      capturePrerenderedCatalog(document.createElement('div'), '');
      vi.unstubAllGlobals();
    }
  });

  it('renders the bounded page and preserves every server in the lazy index and canonical ItemList', () => {
    const rows = fallback.querySelectorAll('.catalog-server-row');
    // The default catalog order lists higher relevance first.
    const ordered = sortCatalogServers(servers, 'catalog-order');
    expect(rows).toHaveLength(Math.min(CATALOG_PAGE_SIZE, ordered.length));
    for (const [i, server] of ordered.slice(0, CATALOG_PAGE_SIZE).entries()) {
      expect(rows[i].querySelector('.catalog-report-link')?.getAttribute('href')).toBe(`/servers/${server.id}/`);
      expect(rows[i].querySelector('a.catalog-test-button')?.getAttribute('href')).toMatch(/^\/server\//);
    }
    const entries = JSON.parse(rowIndex.json);
    expect(entries.map((entry: { id: string }) => entry.id)).toEqual(ordered.map(server => server.id));
    for (const entry of entries) {
      expect(entry.html).toContain(`href="/servers/${encodeURIComponent(entry.id)}/"`);
      expect(entry.html).toContain('class="btn btn-sm btn-outline-primary catalog-test-button');
    }
    const data = JSON.parse(fallback.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(data['@type']).toBe('ItemList');
    expect(data.numberOfItems).toBe(servers.length);
    expect(data.itemListElement).toEqual(ordered.map((server, i) => ({
      '@type': 'ListItem', position: i + 1, name: server.name, url: `https://mcptest.io/servers/${server.id}/`,
    })));
  });
});


describe('catalog search deferred handoff', () => {
  it.each([
    { focused: true, query: 'github', url: '/catalog' },
    { focused: false, query: 'github', url: '/catalog' },
    { focused: true, query: '', url: '/catalog' },
    { focused: true, query: 'github', url: '/catalog?q=&auth=all' },
    { focused: false, query: 'github', url: '/catalog?q=github', edited: false },
  ])('keeps text typed before mount ($url, focused: $focused, query: $query)', async ({ focused, query, url, edited = true }) => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    document.body.innerHTML = fallback.body.innerHTML;
    const root = document.getElementById('root')!;
    enhanceStaticPage(root.firstElementChild as HTMLElement);
    const input = root.querySelector<HTMLInputElement>('#catalog-search')!;
    expect(input.readOnly).toBe(false);
    let ready!: (render: () => Promise<void>) => void;
    let commit!: () => void;
    let started!: () => void;
    const rendering = new Promise<void>(resolve => { started = resolve; });
    const gate = new Promise<void>(resolve => { commit = resolve; });
    const app = createRoot(root);
    const render = async () => {
      started();
      await gate;
      flushSync(() => app.render(
        <MemoryRouter initialEntries={[url]}><CatalogView onTestServer={() => {}} /></MemoryRouter>
      ));
    };
    const flush = () => new Promise(resolve => setTimeout(resolve, 10));
    deferMountUntilInput({
      root,
      prepare: () => new Promise(resolve => { ready = resolve; }),
      snapshotState: snapshotStaticPageState,
    });
    try {
      input.focus(); // One tap starts loading while leaving the input editable.
      if (edited) {
        input.value = 'git';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (!focused) input.blur();
      ready(render);
      await rendering;
      // Typing continues after prepare resolves, before React commits.
      const caret = Math.min(query.length, 3);
      if (edited) {
        input.value = query;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.setSelectionRange(caret, caret);
      }
      await act(async () => { commit(); await flush(); });
      const liveInput = root.querySelector<HTMLInputElement>('#catalog-search')!;
      expect(liveInput).not.toBe(input);
      expect(liveInput.value).toBe(query);
      if (focused) {
        expect(document.activeElement).toBe(liveInput);
        expect(liveInput.selectionStart).toBe(caret);
      } else {
        expect(document.activeElement).not.toBe(liveInput);
      }
      // Assert React state and filtering, not just a DOM value that the next
      // controlled render would erase.
      const rowCount = root.querySelectorAll('.catalog-server-row').length;
      if (query) expect(rowCount).toBeLessThan(servers.length);
      else expect(rowCount).toBe(Math.min(CATALOG_PAGE_SIZE, servers.length));
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 350)); });
      expect(liveInput.value).toBe(query);
    } finally {
      await act(async () => app.unmount());
      document.body.innerHTML = '';
    }
    // Each case mounts the full catalog (~1,000 rows) in jsdom, which takes
    // 2-3 s locally and more on CI. A timed-out case keeps running and clears
    // the DOM under the next case, so leave headroom as the catalog grows.
  }, 30_000);
});
