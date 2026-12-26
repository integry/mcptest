import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import CatalogView from '../src/components/CatalogView';
import { enhanceCatalogSearch } from '../src/staticPage/catalogSearch';
import { getCatalogServerById } from '../src/utils/catalogUtils';
import pageMetadata from '../src/data/pageMetadata.json';
import generator from './generate-seo-pages.js';

describe('tool discovery in the rendered catalog', () => {
  it('finds the same previously observed tool before and after the app mounts', async () => {
    const servers = ['context7', 'exa', 'github'].map(id => getCatalogServerById(id)!).filter(Boolean);
    const html = generator.renderCatalogHtml('<html><head></head><body><div id="root"></div></body></html>', pageMetadata.catalog, { servers });
    document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
    const shell = document.querySelector<HTMLElement>('.catalog-view')!;
    const search = shell.querySelector<HTMLInputElement>('#catalog-search')!;
    const list = shell.querySelector<HTMLUListElement>('.catalog-server-list')!;
    const rows = new Map(Array.from(list.querySelectorAll<HTMLLIElement>('li'), row => [row.dataset.catalogServerId!, row]));
    const retained = rows.get('context7')!;
    expect(retained.dataset.catalogTools?.split(' ')).toContain('resolve-library-id');
    enhanceCatalogSearch(shell, search, { pathname: '/catalog', list, rows }, () => {});
    try {
      search.value = 'resolve-library-id';
      search.dispatchEvent(new Event('input'));
      await vi.waitFor(() => expect(list.children).toHaveLength(1));
      expect(list.firstElementChild).toBe(retained);
      const note = retained.querySelector('.catalog-matched-tool')!.textContent;
      expect(note).toBe('Observed tool: resolve-library-id');

      const mounted = renderToStaticMarkup(<MemoryRouter initialEntries={['/catalog?q=resolve-library-id']}><CatalogView onTestServer={() => {}} /></MemoryRouter>);
      const app = new DOMParser().parseFromString(mounted, 'text/html');
      const first = app.querySelector('.catalog-server-row')!;
      expect(first.querySelector('.catalog-server-title')?.textContent).toBe('Context7');
      expect(first.querySelector('.catalog-matched-tool')?.textContent).toBe(note);

      search.value = '';
      search.dispatchEvent(new Event('input'));
      await vi.waitFor(() => expect(list.children).toHaveLength(servers.length));
      expect(retained.querySelector('.catalog-matched-tool')).toBeNull();
    } finally {
      document.body.replaceChildren();
    }
  });
});
