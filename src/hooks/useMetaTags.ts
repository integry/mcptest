import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { getCatalogServerById, getCatalogServers } from '../utils/catalogMetadata';
import {
  findCatalogCategoryBySlug,
  getCatalogCategoryNames,
  getCatalogCategoryPath,
  getCatalogCategorySeo,
  getCatalogCategorySlugFromPath,
  summarizeCatalogCategory,
} from '../utils/catalogCategories';
import {
  getCatalogServerIdFromPath,
  getCatalogServerPath,
  getCatalogServerTitle,
  getCatalogServerMetaDescription,
  SITE_URL,
} from '../utils/catalogSeo';
import { SERVICE_PAGE_METADATA, MCP_TEST_CLIENT_METADATA, MCP_TEST_SERVERS_METADATA, OAUTH_CHECKER_METADATA, BREAKING_CHANGES_METADATA, CATALOG_METADATA, DISCOVERY_METADATA, HOME_METADATA, REPORT_METADATA, SUBMIT_METADATA } from '../utils/pageMetadata';
import { BREAKING_CHANGES_TOOL_PATH } from '../utils/breakingChangesRoute';
import { OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH, getOgImagePath } from '../utils/ogImage';
import { parseResultShareUrl } from '../utils/urlUtils';
import { OAUTH_CHECKER_PATH, DISCOVERY_CHECKER_PATH, DASHBOARDS_PATH, MCP_TEST_SERVERS_PATH, MCP_TEST_CLIENT_PATH, SERVICE_PAGE_PATH, isKnownAppPath } from '../utils/appRoutes';
import { APP_ROUTE_OPTIONS, SERVICE_PAGE_ENABLED } from '../servicePage/buildFlag';
import {
  LEARN_INDEX_METADATA,
  getContentPage,
  getLearnArticleMetadata,
  isLearnIndexPath,
} from '../content/learnRegistry';
import { getLandingFaqStructuredData } from '../content/landingCopy';
import { getKeywordLandingFaqStructuredData, getKeywordLandingPage } from '../content/keywordLandingPages';

const DEFAULT_IMAGE = `${SITE_URL}/logo.png`;

/**
 * App-only pages (no prerendered file of their own): each gets a title that
 * names it, so the tab and the history match the sidebar's active entry.
 */
const getAppPageMetadata = (pathname: string): { title: string; description: string; robots?: string } | undefined => {
  if (pathname === '/report' || pathname.startsWith('/report/')) {
    return REPORT_METADATA;
  }
  if (pathname === '/submit') {
    return SUBMIT_METADATA;
  }
  if (pathname === DASHBOARDS_PATH || pathname.startsWith(`${DASHBOARDS_PATH}/`)) {
    // Dashboards hold the visitor's own saved calls; there is nothing to index.
    return {
      title: 'Dashboards | mcptest.io',
      description: 'Saved MCP tool calls you can re-run and health-check together.',
      robots: 'noindex, follow',
    };
  }
  return undefined;
};

/** The build-time Open Graph card for a prerendered page path. */
const ogImage = (pagePath: string) => `${SITE_URL}${getOgImagePath(pagePath)}`;

const setMetaTag = (property: string, content: string) => {
  let element = document.querySelector(`meta[property='${property}']`);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute('property', property);
    document.head.appendChild(element);
  }
  element.setAttribute('content', content);
};

const setNamedMetaTag = (name: string, content: string) => {
  let element = document.querySelector(`meta[name='${name}']`);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute('name', name);
    document.head.appendChild(element);
  }
  element.setAttribute('content', content);
};

const setCanonical = (href: string) => {
  let element = document.querySelector("link[rel='canonical']");
  if (!element) {
    element = document.createElement('link');
    element.setAttribute('rel', 'canonical');
    document.head.appendChild(element);
  }
  element.setAttribute('href', href);
};

const setStructuredData = (data?: Record<string, unknown>) => {
  const existing = document.getElementById('server-structured-data');
  if (!data) {
    existing?.remove();
    return;
  }

  const element = existing || document.createElement('script');
  element.id = 'server-structured-data';
  element.setAttribute('type', 'application/ld+json');
  element.textContent = JSON.stringify(data);
  if (!existing) {
    document.head.appendChild(element);
  }
};

const applyMetadata = ({
  title,
  description,
  canonicalUrl,
  imageUrl = DEFAULT_IMAGE,
  type = 'website',
  structuredData,
  robots = 'index, follow',
}: {
  title: string;
  description: string;
  canonicalUrl: string;
  imageUrl?: string;
  type?: string;
  structuredData?: Record<string, unknown>;
  robots?: string;
}) => {
  document.title = title;
  // Build-time cards are large 1200x630 images; the fallback logo is a square icon.
  const isCard = imageUrl.startsWith(`${SITE_URL}/og/`);
  setNamedMetaTag('description', description);
  setNamedMetaTag('twitter:card', isCard ? 'summary_large_image' : 'summary');
  setNamedMetaTag('twitter:title', title);
  setNamedMetaTag('twitter:description', description);
  setNamedMetaTag('twitter:image', imageUrl);
  setNamedMetaTag('robots', robots);
  setMetaTag('og:title', title);
  setMetaTag('og:description', description);
  setMetaTag('og:url', canonicalUrl);
  setMetaTag('og:image', imageUrl);
  if (isCard) {
    setMetaTag('og:image:width', String(OG_IMAGE_WIDTH));
    setMetaTag('og:image:height', String(OG_IMAGE_HEIGHT));
    setMetaTag('og:image:alt', title);
    setNamedMetaTag('twitter:image:alt', title);
  } else {
    document.querySelectorAll(
      "meta[property='og:image:width'], meta[property='og:image:height'], meta[property='og:image:alt'], meta[name='twitter:image:alt']"
    ).forEach(element => element.remove());
  }
  setMetaTag('og:type', type);
  setCanonical(canonicalUrl);
  setStructuredData(structuredData);
};

/** Keep the complete prerendered head for this canonical page. On SPA
 * navigation, the route may wait for a large chunk or fail to load. Replace
 * the previous route's head with listing-only metadata, never with an
 * inventory-absent approximation or the previous route's structured evidence. */
const applyCatalogRouteBaseline = (metadata: Parameters<typeof applyMetadata>[0]) => {
  const previous = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  if (previous !== metadata.canonicalUrl) applyMetadata(metadata);
};

export const useMetaTags = () => {
  const location = useLocation();

  useEffect(() => {
    let current = true;
    const resultData = parseResultShareUrl(location.pathname, location.search);
    const serverId = getCatalogServerIdFromPath(location.pathname);
    const catalogServer = serverId ? getCatalogServerById(serverId) : undefined;
    const contentPage = getContentPage(location.pathname);
    const categorySlug = getCatalogCategorySlugFromPath(location.pathname);
    const catalogServers = categorySlug !== null ? getCatalogServers() : [];
    const category = findCatalogCategoryBySlug(getCatalogCategoryNames(catalogServers), categorySlug);
    const keywordLandingPage = getKeywordLandingPage(location.pathname);

    if (catalogServer) {
      const path = getCatalogServerPath(catalogServer.id);
      const imageUrl = ogImage(path);
      applyCatalogRouteBaseline({
        title: getCatalogServerTitle(catalogServer.name),
        description: getCatalogServerMetaDescription(catalogServer),
        canonicalUrl: `${SITE_URL}${path}`,
        imageUrl,
      });
      // Do not turn a deferred inventory into a false 'not observed' claim.
      // The direct prerendered page already has complete metadata; leave it
      // intact until the route-only evidence is loaded. On SPA navigation,
      // apply only metadata for the route that is still active.
      // Both the inventory and client setup belong to this route. Apply the
      // complete head once, rather than temporarily dropping setup JSON-LD.
      Promise.all([import('../utils/catalogUtils'), import('../utils/serverConnect')])
        .then(([{ getCatalogServerById: getFullServer }, { getServerPageSeo }]) => {
          if (!current) return;
          const fullServer = getFullServer(catalogServer.id);
          if (fullServer) applyMetadata({ ...getServerPageSeo(fullServer), imageUrl });
        }).catch(() => {});
    } else if (serverId) {
      applyMetadata({
        title: 'MCP Server Not Found | mcptest.io',
        description: 'This MCP server report is not available. Browse the catalog for tested remote MCP servers.',
        canonicalUrl: `${SITE_URL}${location.pathname}`,
        robots: 'noindex, follow',
      });
    } else if (category) {
      const path = getCatalogCategoryPath(category);
      applyCatalogRouteBaseline({
        title: `${category} MCP Servers | mcptest.io`,
        description: `Browse remote ${category} MCP server listings and compare published connection details.`,
        canonicalUrl: `${SITE_URL}${path}`,
        imageUrl: ogImage(path),
      });
      import('../utils/catalogUtils').then(({ getCatalogServers: getFullServers }) => {
        if (!current) return;
        const summary = summarizeCatalogCategory(getFullServers(), category);
        applyMetadata({
          ...getCatalogCategorySeo(summary),
          imageUrl: ogImage(summary.path),
        });
      }).catch(() => {});
    } else if (categorySlug !== null) {
      applyMetadata({
        title: 'Catalog Category Not Found | mcptest.io',
        description: 'This catalog category is not available. Browse the catalog for tested remote MCP servers.',
        canonicalUrl: `${SITE_URL}${location.pathname}`,
        robots: 'noindex, follow',
      });
    } else if (contentPage?.kind === 'article') {
      applyMetadata({
        ...getLearnArticleMetadata(contentPage.article),
        imageUrl: ogImage(contentPage.article.path),
      });
    } else if (contentPage?.kind === 'page') {
      applyMetadata({
        title: contentPage.page.metaTitle,
        description: contentPage.page.metaDescription,
        canonicalUrl: `${SITE_URL}${contentPage.page.path}`,
        imageUrl: ogImage(contentPage.page.path),
      });
    } else if (isLearnIndexPath(location.pathname)) {
      applyMetadata({
        title: `${LEARN_INDEX_METADATA.title} | mcptest.io`,
        description: LEARN_INDEX_METADATA.description,
        canonicalUrl: `${SITE_URL}${location.pathname.startsWith('/guides') ? '/guides' : '/learn'}`,
        imageUrl: ogImage('/learn'),
      });
    } else if (location.pathname.startsWith('/learn/')) {
      applyMetadata({
        title: 'Guide Not Found | mcptest.io',
        description: 'This MCP Learn guide is not available. Browse source-backed guides for using and building MCP integrations.',
        canonicalUrl: `${SITE_URL}${location.pathname}`,
        robots: 'noindex, follow',
      });
    } else if (location.pathname === BREAKING_CHANGES_TOOL_PATH) {
      applyMetadata({
        ...BREAKING_CHANGES_METADATA,
        canonicalUrl: `${SITE_URL}${BREAKING_CHANGES_TOOL_PATH}`,
        imageUrl: ogImage(BREAKING_CHANGES_TOOL_PATH),
      });
    } else if (resultData) {
      const { type, name, serverUrl } = resultData;
      const title = `MCP Test Result: ${name}`;
      const description = `Result for ${type} '${name}' from MCP server at ${serverUrl}. Click to view the full response.`;
      
      applyMetadata({
        title,
        description,
        canonicalUrl: `${SITE_URL}${location.pathname}${location.search}`,
        type: 'article',
      });

    } else if (location.pathname.startsWith('/docs/')) {
      applyMetadata({
        title: 'Documentation Not Found | mcptest.io',
        description: 'This documentation page is not available. Browse mcptest.io guides for testing and debugging remote MCP servers.',
        canonicalUrl: `${SITE_URL}${location.pathname}`,
        robots: 'noindex, follow',
      });
    } else if (location.pathname === OAUTH_CHECKER_PATH) {
      applyMetadata({ ...OAUTH_CHECKER_METADATA, canonicalUrl: `${SITE_URL}${OAUTH_CHECKER_PATH}`, imageUrl: ogImage(OAUTH_CHECKER_PATH) });
    } else if (location.pathname === MCP_TEST_SERVERS_PATH) {
      applyMetadata({ ...MCP_TEST_SERVERS_METADATA, canonicalUrl: `${SITE_URL}${MCP_TEST_SERVERS_PATH}`, imageUrl: ogImage(MCP_TEST_SERVERS_PATH) });
    } else if (location.pathname === MCP_TEST_CLIENT_PATH) {
      applyMetadata({ ...MCP_TEST_CLIENT_METADATA, canonicalUrl: `${SITE_URL}${MCP_TEST_CLIENT_PATH}`, imageUrl: ogImage(MCP_TEST_CLIENT_PATH) });
    } else if (SERVICE_PAGE_ENABLED && location.pathname === SERVICE_PAGE_PATH) {
      applyMetadata({ ...SERVICE_PAGE_METADATA, canonicalUrl: `${SITE_URL}${SERVICE_PAGE_PATH}`, imageUrl: ogImage(SERVICE_PAGE_PATH) });
    } else if (keywordLandingPage) {
      applyMetadata({
        title: keywordLandingPage.title,
        description: keywordLandingPage.description,
        canonicalUrl: `${SITE_URL}${keywordLandingPage.path}`,
        imageUrl: ogImage(keywordLandingPage.path),
        structuredData: getKeywordLandingFaqStructuredData(keywordLandingPage),
      });
    } else if (location.pathname === DISCOVERY_CHECKER_PATH) {
      applyMetadata({
        ...DISCOVERY_METADATA,
        canonicalUrl: `${SITE_URL}${DISCOVERY_CHECKER_PATH}`,
        imageUrl: ogImage(DISCOVERY_CHECKER_PATH),
      });
    } else if (isKnownAppPath(location.pathname, APP_ROUTE_OPTIONS) && getAppPageMetadata(location.pathname)) {
      applyMetadata({
        ...getAppPageMetadata(location.pathname)!,
        canonicalUrl: `${SITE_URL}${location.pathname}`,
      });
    } else if (!isKnownAppPath(location.pathname, APP_ROUTE_OPTIONS)) {
      applyMetadata({
        title: 'Page Not Found | mcptest.io',
        description: 'This page is not available. Open the playground, browse the MCP server catalog, or read the guides.',
        canonicalUrl: `${SITE_URL}${location.pathname}`,
        robots: 'noindex, follow',
      });
    } else {
      const isCatalog = location.pathname === '/catalog';
      const isHome = location.pathname === '/';
      applyMetadata({
        title: isCatalog ? CATALOG_METADATA.title : HOME_METADATA.title,
        description: isCatalog ? CATALOG_METADATA.description : HOME_METADATA.description,
        canonicalUrl: `${SITE_URL}${location.pathname === '/' ? '' : location.pathname}`,
        imageUrl: isCatalog || isHome ? ogImage(location.pathname) : undefined,
        structuredData: isHome ? getLandingFaqStructuredData() : undefined,
      });
    }

    return () => {
      current = false;
    };
  }, [location]);
};
