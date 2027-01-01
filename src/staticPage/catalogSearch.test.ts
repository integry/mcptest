import { afterEach, describe, expect, it, vi } from 'vitest';
import { enhanceCatalogSearch } from './catalogSearch';

vi.mock('../utils/analytics', () => ({ trackEvent: vi.fn() }));
const indexHref = '/catalog-row-index-0123456789abcdef.json';
const entries = Array.from({ length: 101 }, (_, i) => {
  const id = `server-${i + 1}`;
  const name = i === 100 ? 'Off-page target' : `Server ${i + 1}`;
  const html = `<li data-catalog-server-id="${id}"><article><div class="catalog-server-heading"><a class="catalog-server-title" href="/servers/${id}/">${name}</a></div><a class="catalog-metadata-badge--category" href="/catalog/developer-tools">Developer tools</a></article></li>`;
  return { id, name, text: name, tools: [], category: '/catalog/developer-tools', html };
});

function setup(url = '/catalog?q=deep-link&page=2') {
  window.history.replaceState(null, '', url);
  document.body.innerHTML = `<main class="main-content"><div class="catalog-view" data-catalog-mount="loading"><div class="catalog-results-bar"><p class="catalog-results-count">Matching <strong>101</strong></p></div><div class="catalog-mount-status" role="status"><p data-catalog-mount-loading>Loading requested catalog results…</p><p data-catalog-mount-failed>Could not load the requested catalog results. <a href="">Reload this page</a></p></div><input id="catalog-search" type="search">
    <div class="catalog-content-layout"><nav class="catalog-category-rail"><a href="/catalog" aria-current="page"><span aria-label="101 servers">101</span></a><a href="/catalog/developer-tools"><span aria-label="101 servers">101</span></a></nav>
    <div class="catalog-results-region" data-catalog-row-index="${indexHref}"><nav class="catalog-pagination"><button data-catalog-prev disabled>Previous</button><span data-catalog-page-label></span><button data-catalog-next>Next</button></nav><p data-catalog-loading hidden></p>
    <ul class="catalog-server-list">${entries.slice(0, 50).map(entry => entry.html.replace('<li ', `<li data-catalog-search="${entry.text}" `)).join('')}</ul><section class="catalog-empty-state" hidden><p>Change your search.</p><button data-static-catalog-clear>Clear</button></section></div></div></div></main>`;
  const shell = document.querySelector<HTMLElement>('.catalog-view')!;
  const search = shell.querySelector<HTMLInputElement>('#catalog-search')!;
  const list = shell.querySelector<HTMLUListElement>('.catalog-server-list')!;
  const rows = new Map(Array.from(list.children as HTMLCollectionOf<HTMLLIElement>, row => [row.dataset.catalogServerId!, row]));
  const request = vi.fn(async () => new Response(JSON.stringify(entries)));
  vi.stubGlobal('fetch', request);
  return { shell, search, list, rows, request, previous: shell.querySelector<HTMLButtonElement>('[data-catalog-prev]')!, next: shell.querySelector<HTMLButtonElement>('[data-catalog-next]')! };
}
afterEach(() => {
  document.body.replaceChildren();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

describe('static catalog during automatic deep-link mount', () => {
  it('does not download the full index just for startup or autofocus; real typing and terminal keyboard paging still work', async () => {
    const { shell, search, list, rows, request, previous, next } = setup();
    enhanceCatalogSearch(shell, search, { pathname: '/catalog', list, rows }, () => {}, () => {}, true);
    expect(search.value).toBe('deep-link');
    expect(shell.getAttribute('data-catalog-mount')).toBe('loading');
    next.click();
    expect(location.search).toBe('?q=deep-link&page=2');
    search.focus();
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(request).not.toHaveBeenCalled();
    search.value = 'Off-page target';
    search.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(list.textContent).toContain('Off-page target'));
    expect(request).toHaveBeenCalledOnce();
    expect(shell.getAttribute('data-catalog-mount')).toBe('ready');
    window.history.replaceState(null, '', '/catalog?page=2');
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    await vi.waitFor(() => expect(shell.querySelector('[data-catalog-page-label]')?.textContent).toContain('Page 2 of 3'));
    next.focus();
    next.click();
    await vi.waitFor(() => expect(next.disabled).toBe(true));
    expect(document.activeElement).toBe(previous);
    expect(list.children).toHaveLength(1);
    window.history.replaceState(null, '', '/catalog?page=2');
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    await vi.waitFor(() => expect(shell.querySelector('[data-catalog-page-label]')?.textContent).toContain('Page 2 of 3'));
    previous.focus();
    previous.click();
    await vi.waitFor(() => expect(previous.disabled).toBe(true));
    expect(document.activeElement).toBe(next);
    expect(list.children).toHaveLength(50);
    expect(request).toHaveBeenCalledOnce();
  });
});

describe('fallback after a failed automatic mount', () => {
  it.each([true, false])('serves the requested page if failure precedes enhancer initialization: %s', async before => {
    const { shell, search, list, rows, request, previous, next } = setup('/catalog?page=2');
    const fail = () => {
      shell.setAttribute('data-catalog-mount', 'failed');
      shell.dispatchEvent(new Event('catalog-mount-failed'));
    };
    if (before) fail();
    enhanceCatalogSearch(shell, search, { pathname: '/catalog', list, rows }, () => {}, () => {}, true);
    if (!before) {
      expect(request).not.toHaveBeenCalled();
      fail();
    }
    await vi.waitFor(() => expect(shell.getAttribute('data-catalog-mount')).toBe('ready'));
    expect(request).toHaveBeenCalledOnce();
    expect(list.firstElementChild?.getAttribute('data-catalog-server-id')).toBe('server-51');
    expect(list.children).toHaveLength(50);
    expect(shell.querySelector('[data-catalog-page-label]')?.textContent).toContain('Page 2 of 3');
    expect(previous.disabled).toBe(false);
    expect(next.disabled).toBe(false);
    expect(location.search).toBe('?page=2');
  });

  it.each(['auth=oauth', 'sort=name', 'category=Developer%20tools'])('does not silently ignore unsupported %s on a failed mount', async filter => {
    const { shell, search, list, rows, request, next } = setup(`/catalog?page=2&q=Server&${filter}`);
    enhanceCatalogSearch(shell, search, { pathname: '/catalog', list, rows }, () => {}, () => {}, true);
    shell.setAttribute('data-catalog-mount', 'failed');
    shell.dispatchEvent(new Event('catalog-mount-failed'));
    next.click();
    search.value = 'Off-page target';
    search.dispatchEvent(new Event('input'));
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(request).not.toHaveBeenCalled();
    expect(shell.getAttribute('data-catalog-mount')).toBe('failed');
    expect(new URLSearchParams(location.search).get('q')).toBe('Off-page target');
    expect(shell.querySelector<HTMLAnchorElement>('[data-catalog-mount-failed] a')?.href).toBe(location.href);
  });

  it('keeps stale rows unavailable when the fallback also fails, then allows a real query retry', async () => {
    const { shell, search, list, rows, request } = setup('/catalog?q=Off-page%20target');
    request.mockRejectedValueOnce(new Error('offline index'));
    const unavailable = vi.fn();
    enhanceCatalogSearch(shell, search, { pathname: '/catalog', list, rows }, () => {}, unavailable, true);
    shell.setAttribute('data-catalog-mount', 'failed');
    shell.dispatchEvent(new Event('catalog-mount-failed'));
    await vi.waitFor(() => expect(unavailable).toHaveBeenCalledOnce());
    expect(shell.getAttribute('data-catalog-mount')).toBe('failed');
    expect(request).toHaveBeenCalledOnce();
    search.value = 'Off-page target';
    search.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(shell.getAttribute('data-catalog-mount')).toBe('ready'));
    expect(request).toHaveBeenCalledTimes(2);
    expect(list.children).toHaveLength(1);
    expect(list.textContent).toContain('Off-page target');
  });
});
