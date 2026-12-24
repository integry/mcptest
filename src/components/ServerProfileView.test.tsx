import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import ServerProfileView from './ServerProfileView';
import generator from '../../scripts/generate-seo-pages.js';
import { renderServerValidation, renderServerSources } from '../utils/serverProfileDetails';
import { getCatalogAuthAnswer } from '../utils/catalogSeo';
import { getServerPageSeo } from '../utils/serverConnect';
import { getPreferredCatalogEndpoint } from '../utils/clientSetup';
import { createCapabilityInventory } from '../utils/capabilityInventory';
import type { CatalogServer } from '../types/catalog';
import { getCatalogBadgePresentation, getBadgeTitle, getStaticBadgeUrl } from '../utils/badges';
import { getCatalogServerById } from '../utils/catalogUtils';

describe('ServerProfileView capability inventory', () => {
  it('keeps endpoint provenance and separates changed results from untested declarations', () => {
    const server = getCatalogServerById('context7')!;
    const container = document.createElement('div');
    container.innerHTML = renderServerValidation({
      ...server, declaredTransport: 'legacy-sse', declaredAuthType: 'oauth',
      validationMessage: 'probe; WARNING: <test> & verify',
    });
    expect(container.querySelector('.server-summary-grid')?.textContent).toContain('Listed: Legacy HTTP+SSE');
    expect(container.querySelector('.server-summary-grid')?.textContent).toContain('Listed: OAuth');
    expect(container.querySelector('.server-check-warning')?.textContent).toContain('<test> & verify');
    expect(container.querySelector('test')).toBeNull();
    expect(container.querySelectorAll('.server-address code')).toHaveLength(3);
    expect(container.querySelector('.server-connection-specs')?.textContent).toContain('Validated · Browser verified');
    container.innerHTML = renderServerValidation({ ...server, checkedAt: undefined, transport: 'unknown', status: 'unknown' });
    expect(container.querySelector('.server-summary-grid')?.textContent).toContain('Listed · not yet checked');
    container.innerHTML = renderServerSources({ ...server, homepageUrl: 'javascript:unsafe', caveats: ['<test>'] });
    expect(container.querySelector('a[href^="javascript:"], test')).toBeNull();
  });

  it('distinguishes Asana desktop app setup from hosted mcptest operator setup', () => {
    const asana = getCatalogServerById('asana');
    expect(asana).toBeDefined();

    const markup = renderToStaticMarkup(
      <MemoryRouter><ServerProfileView server={asana!} onTestServer={vi.fn()} /></MemoryRouter>
    );

    expect(markup).toContain('Hosted mcptest operator setup required');
    expect(markup).toContain('user-created Asana app and secret work with documented supported clients');
    expect(markup).toContain('Retry remains unavailable until the mcptest operator configures a confidential binding server-side');
    expect(markup).toContain('creating the app alone does not enable hosted mcptest');
  });

  it('renders the catalog snapshot with semantic provider headings', () => {
    const server: CatalogServer = {
      id: 'example', name: 'Example', url: 'https://example.com/mcp', description: 'Example server',
      category: 'Testing', tags: [], declaredTransport: 'streamable-http', transport: 'streamable-http',
      listingSource: { kind: 'community' },
      requiresOAuth: false, declaredAuthType: 'none', authType: 'none', protocolEra: 'stateless', status: 'online',
      alternativeAuthTypes: ['bearer-token'],
      alternativeEndpoints: [{
        url: 'https://example.com/token-mcp',
        authType: 'bearer-token',
        description: 'Use when supplying a token directly',
      }],
      caveats: ['Confirm consequential actions before submission.'],
      checkedAt: '2026-08-18T00:32:48', homepageUrl: 'https://example.com',
      logoUrl: '/server-logos/example.svg', logoSourceKind: 'generated-fallback', logoRetrievedAt: '2026-08-17',
      capabilityInventory: createCapabilityInventory({
        observedAt: '2026-08-17T22:00:00.000Z', testedEndpoint: 'https://example.com/mcp',
        route: 'direct', authentication: 'unauthenticated',
        statuses: { tools: 'complete', resources: 'complete', resourceTemplates: 'complete', prompts: 'complete' },
        discovered: {
          tools: [{
            name: 'find_items',
            description: 'Find items',
            inputSchema: {
              properties: { libraryId: { type: 'string' } },
              required: ['libraryId'],
            },
          }],
          resources: [{ name: 'Public items' }],
          resourceTemplates: [{ name: 'Item template' }],
          prompts: [{ name: 'summarize_items' }],
        },
      }),
    };
    const markup = renderToStaticMarkup(
      <MemoryRouter><ServerProfileView server={server} onTestServer={vi.fn()} /></MemoryRouter>
    );

    expect(markup).toContain('Tool inventory');
    expect(markup).toContain('Tools provided by Example');
    expect(markup).toContain('find_items');
    expect(markup).toContain('Aug 18, 2026 at 12:32 AM');
    expect(markup).not.toContain('12:32:48');
    expect(markup).toContain('server-spec-list server-connection-specs');
    expect(markup).toContain('technical-string technical-string-url');
    expect(markup).toContain('data-copy-from="server-profile-endpoint"');
    expect(markup).toContain('<code>libraryId: string</code>');
    expect(markup).toContain('Also supports Bearer token');
    expect(markup).toContain('Alternative credential');
    expect(markup).toContain('https://example.com/token-mcp');
    expect(markup).toContain('Provider guidance');
    expect(markup).toContain('Confirm consequential actions before submission.');
    const container = document.createElement('div');
    container.innerHTML = markup;
    const actions = container.querySelectorAll('.server-profile-actions a');
    expect(Array.from(actions).map((action) => ({
      text: action.textContent,
      action: action.getAttribute('data-server-action'),
      href: action.getAttribute('href'),
    }))).toEqual([
      {
        text: 'Test it live',
        action: 'test_live',
        href: '/server/example.com/mcp?transport=http',
      },
      {
        text: 'Run readiness report',
        action: 'report',
        href: '/report/https%3A%2F%2Fexample.com%2Fmcp',
      },
      {
        text: 'Compare servers',
        action: null,
        href: '/servers/example/?compare=example',
      },
    ]);
    expect(markup).toContain('server-profile-breadcrumb-parent');
    expect(markup).toContain('server-profile-breadcrumb-current');
    expect(markup).toContain('btn btn-sm btn-ghost server-endpoint-copy');
    expect(markup).not.toContain('btn btn-sm btn-outline-secondary');
    expect(markup).not.toContain('rounded-pill');
    expect(markup).not.toContain('dangerouslySetInnerHTML');
  });

  it('offers catalog badge snippets that use the worker badge endpoint', () => {
    const context7 = getCatalogServerById('context7');
    expect(context7).toBeDefined();
    const container = document.createElement('div');
    container.innerHTML = renderToStaticMarkup(
      <MemoryRouter><ServerProfileView server={context7!} onTestServer={vi.fn()} /></MemoryRouter>
    );

    const section = container.querySelector('section[aria-labelledby="server-badge-embed-title"]');
    expect(section?.querySelector('h2')?.textContent).toBe('Share and embed');
    const expected = getCatalogBadgePresentation(context7!);
    expect(section?.querySelector('img')?.getAttribute('src')).toBe(getStaticBadgeUrl(expected.variant, ''));
    expect(section?.querySelector('img')?.getAttribute('alt')).toBe(getBadgeTitle(expected.variant));
    expect(section?.textContent).toContain('not a release-readiness report');
    expect(section?.textContent).toContain(expected.checkedAt);
    expect(Array.from(section?.querySelectorAll('textarea') ?? []).map((field) => field.textContent)).toEqual([
      '[![Catalog connection probe on mcptest.io](https://mcptest.io/badge/server/context7.svg)](https://mcptest.io/servers/context7/)',
      '<a href="https://mcptest.io/servers/context7/"><img src="https://mcptest.io/badge/server/context7.svg" alt="Catalog connection probe on mcptest.io"></a>',
      '.. image:: https://mcptest.io/badge/server/context7.svg\n   :alt: Catalog connection probe on mcptest.io\n   :target: https://mcptest.io/servers/context7/',
    ]);
  });

  it('previews the scoped probe result for an OAuth catalog server', () => {
    const github = getCatalogServerById('github');
    const markup = renderToStaticMarkup(
      <MemoryRouter><ServerProfileView server={github!} onTestServer={vi.fn()} /></MemoryRouter>
    );
    expect(markup).toContain(`src="${getStaticBadgeUrl(getCatalogBadgePresentation(github!).variant, '')}"`);
    expect(markup).toContain('https://mcptest.io/badge/server/github.svg');
  });
});


describe('server page SEO prerender parity', () => {
  it('links client directory listings instead of calling them official documentation', () => {
    const listingUrl = 'https://claude.com/connectors/context7';
    const server: CatalogServer = {
      ...getCatalogServerById('context7')!,
      listingSource: { kind: 'client-directory', url: listingUrl },
      directoryListings: [
        { directory: 'claude', id: 'wf.context7', url: listingUrl },
        { directory: 'chatgpt', id: 'context7', url: 'https://chatgpt.com/apps' },
      ],
    };
    const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
    const prerendered = parse(generator.renderServerHtml('<html><head><title></title></head><body><div id="root"></div></body></html>', server));
    const react = parse(renderToStaticMarkup(
      <MemoryRouter><ServerProfileView server={server} onTestServer={vi.fn()} /></MemoryRouter>
    ));
    for (const doc of [prerendered, react]) {
      const links = Array.from(doc.querySelectorAll('a'))
        .map((link) => [link.textContent?.trim(), link.getAttribute('href')]);
      expect(links).toContainEqual(['Claude connector directory listing', listingUrl]);
      expect(links).toContainEqual(['ChatGPT app directory listing', 'https://chatgpt.com/apps']);
      expect(doc.body.textContent).not.toContain('Official listing documentation');
    }
  });

  it.each(['canva', 'context7', 'airtable', 'docusign-developer', 'neon', 'upwork'])(
    'matches visible endpoint/auth answers and metadata for %s', (id) => {
      const server = getCatalogServerById(id)!;
      expect(server).toBeDefined();
      const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
      const prerendered = parse(generator.renderServerHtml('<html><head><title></title></head><body><div id="root"></div></body></html>', server));
      const react = parse(renderToStaticMarkup(
        <MemoryRouter><ServerProfileView server={server} onTestServer={vi.fn()} /></MemoryRouter>
      ));
      for (const selector of ['h1', '.server-profile-hero p', '.server-profile-facts', '[aria-labelledby="server-auth-title"]']) {
        const normalize = (doc: Document) => doc.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
        expect(normalize(prerendered)).toBe(normalize(react));
      }
      expect(react.querySelector('h1')?.textContent).toBe(`${server.name} MCP server`);
      for (const doc of [prerendered, react]) {
        const profile = doc.querySelector('.server-profile')!;
        const hero = profile.querySelector('.server-profile-hero')!;
        const endpoint = getPreferredCatalogEndpoint(server);
        expect(hero.querySelector('#server-profile-endpoint')?.textContent).toBe(endpoint.url);
        expect(hero.querySelector('.server-endpoint-box span')?.textContent).toBe(endpoint.provenanceLabel);
        expect(hero.querySelector('.server-endpoint-copy')?.getAttribute('data-copy-from')).toBe('server-profile-endpoint');
        expect(hero.querySelector('.server-profile-facts')?.textContent).toContain(getCatalogAuthAnswer(server).label);
        expect(profile.querySelector('section#server-validation')).not.toBeNull();
        expect(profile.querySelector('details:not(#server-client-setup)')).toBeNull();
        // renderToStaticMarkup renders the lazy client panel fallback. The
        // browser test verifies the mounted disclosure against the prerender.
        if (doc === prerendered) expect(profile.querySelector('details#server-client-setup:not([open]) > summary')).not.toBeNull();
        if (server.authType === 'none') expect(profile.querySelector('.authorization-setup')).toBeNull();
      }
      expect(prerendered.querySelector('[aria-labelledby="server-auth-title"] a')?.getAttribute('href'))
        .toBe(react.querySelector('[aria-labelledby="server-auth-title"] a')?.getAttribute('href'));
      const seo = getServerPageSeo(server);
      expect(prerendered.title).toBe(seo.title);
      for (const selector of ['meta[name="description"]', 'meta[property="og:description"]', 'meta[name="twitter:description"]']) {
        expect(prerendered.querySelector(selector)?.getAttribute('content')).toBe(seo.description);
      }
      expect(seo.title.length).toBeLessThanOrEqual(60);
      expect(seo.description.length).toBeLessThanOrEqual(158);
    }
  );
});
