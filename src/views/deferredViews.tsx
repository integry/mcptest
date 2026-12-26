import React from 'react';
import { createDeferredComponent } from '../utils/deferredComponent';
import { getCatalogServerIdFromPath } from '../utils/catalogSeo';
import { getContentPage, getLearnArticleFromPath, isLearnIndexPath, loadLearnArticleBody } from '../content/learnRegistry';
import { parseResultShareUrl, parseServerUrl } from '../utils/urlUtils';
import { getPrerenderedArticle } from '../content/prerenderedArticle';
import { markdownLearnArticle } from '../components/learn/deferredMarkdownArticle';
import { OAUTH_CHECKER_PATH, DISCOVERY_CHECKER_PATH, MCP_TEST_SERVERS_PATH, MCP_TEST_CLIENT_PATH, SERVICE_PAGE_PATH, isKeywordLandingPath, isKnownAppPath } from '../utils/appRoutes';
import { BREAKING_CHANGES_TOOL_PATH } from '../utils/breakingChangesRoute';
import { APP_ROUTE_OPTIONS } from '../servicePage/buildFlag';

/*
 * Route-level code splitting. Each view below is its own chunk (plus the
 * vendor chunks only it needs: the MCP SDK and zod, Firebase, the Markdown
 * renderer, highlight.js, Bootstrap's JS). Preload the catalog and server
 * profile only on their routes; their prerendered pages keep visible content
 * until the required chunks load, including the observed capability inventory.
 */

const playground = createDeferredComponent(() => import('../components/TabContent'));
const catalog = createDeferredComponent(() => import('../components/CatalogView'));
const serverProfile = createDeferredComponent(() => import('../components/ServerProfileRoute'));
const dashboards = createDeferredComponent(() => import('../components/DashboardsView'));
const report = createDeferredComponent(() => import('../components/ReportView'));
const submit = createDeferredComponent(() => import('../components/SubmitServerView'));
const breakingChanges = createDeferredComponent(() => import('../components/BreakingChangesView'));
const oauthChecker = createDeferredComponent(() => import('../components/OAuthCheckerView'));
const discovery = createDeferredComponent(() => import('../components/DiscoveryCheckerView'));
const testServers = createDeferredComponent(() => import('../components/McpTestServersView'));
const testClient = createDeferredComponent(() => import('../components/McpTestClientView'));
const servicePage = createDeferredComponent(() => import('../components/ServicePageView'));
const keywordLanding = createDeferredComponent(() => import('../components/KeywordLandingView'));
const article = createDeferredComponent(() => import('../components/learn/LearnArticlePage'));
const oauthCallback = createDeferredComponent(() => import('../components/OAuthCallback'));
const oauthConfig = createDeferredComponent(() => import('../components/OAuthConfig'));
/**
 * A server profile's "Connect it" section carries the compatibility engine
 * and the client data; the prerendered page has its static copy, and the
 * profile route preloads it so the mount shows it at once.
 */
const serverConnect = createDeferredComponent(() => import('../components/ServerConnect'));
/** highlight.js with the languages the guides use; only fetched for pages with code blocks. */
const highlighter = () => import('../components/learn/highlighter').then(module => module.loadHighlighter());

export const TabContent = playground.Component;
export const CatalogView = catalog.Component;
export const ServerProfileRoute = serverProfile.Component;
export const DashboardsView = dashboards.Component;
export const ReportView = report.Component;
export const SubmitServerView = submit.Component;
export const BreakingChangesView = breakingChanges.Component;
export const OAuthCheckerView = oauthChecker.Component;
export const DiscoveryCheckerView = discovery.Component;
export const McpTestServersView = testServers.Component;
export const McpTestClientView = testClient.Component;
export const ServicePageView = servicePage.Component;
export const KeywordLandingView = keywordLanding.Component;
export const LearnArticlePage = article.Component;
export const OAuthCallback = oauthCallback.Component;
export const OAuthConfig = oauthConfig.Component;
export const ServerConnect = serverConnect.Component;

/** Shown while a view chunk is still arriving after client-side navigation. */
export const ViewFallback: React.FC<{ label?: string }> = ({ label = 'Loading' }) => (
  <div className="view-loading" role="status" aria-live="polite">
    <span className="spinner-border spinner-border-sm" aria-hidden="true"></span>
    <span className="ms-2">{label}…</span>
  </div>
);

export type RouteView =
  | 'playground'
  | 'dashboards'
  | 'report'
  | 'submit'
  | 'breaking-changes'
  | 'discovery'
  | 'keyword-landing'
  | 'oauth-check'
  | 'mcp-test-servers'
  | 'mcp-test-client'
  | 'service-page'
  | 'article'
  | 'oauth-callback'
  | 'catalog'
  | 'server-profile'
  | 'learn-index'
  | 'page'
  | 'not-found';

/** The view a path renders first, mirroring App's activeView derivation. */
export const getRouteView = (pathname: string, search = ''): RouteView => {
  if (pathname === '/oauth/callback') return 'oauth-callback';
  if (!isKnownAppPath(pathname, APP_ROUTE_OPTIONS)) return 'not-found';
  if (pathname === SERVICE_PAGE_PATH) return 'service-page';
  if (pathname === '/submit') return 'submit';
  if (pathname === BREAKING_CHANGES_TOOL_PATH) return 'breaking-changes';
  if (pathname === OAUTH_CHECKER_PATH) return 'oauth-check';
  if (pathname === MCP_TEST_SERVERS_PATH) return 'mcp-test-servers';
  if (pathname === MCP_TEST_CLIENT_PATH) return 'mcp-test-client';
  if (pathname === DISCOVERY_CHECKER_PATH) return 'discovery';
  if (isKeywordLandingPath(pathname)) return 'keyword-landing';
  if (pathname.startsWith('/report')) return 'report';
  if (pathname.startsWith('/space/')) return 'dashboards';
  if (getCatalogServerIdFromPath(pathname)) return 'server-profile';
  if (pathname.startsWith('/catalog')) return 'catalog';
  if (isLearnIndexPath(pathname)) return 'learn-index';
  const content = getContentPage(pathname);
  if (content?.kind === 'article') return 'article';
  if (content?.kind === 'page') return 'page';
  if (pathname.startsWith('/guides/') || pathname.startsWith('/learn/') || pathname.startsWith('/docs/')) return 'learn-index';
  if (parseServerUrl(pathname) || parseResultShareUrl(pathname, search)) return 'playground';
  return 'playground';
};

/**
 * The chunks the first render of `pathname` needs. main.tsx awaits them before
 * mounting so the mount never shows a Suspense fallback over the static HTML.
 */
export const preloadViewsForPath = (pathname: string, search = ''): Promise<void> => {
  const loads: Promise<unknown>[] = [];
  switch (getRouteView(pathname, search)) {
    case 'playground':
      loads.push(playground.preload());
      break;
    case 'dashboards':
      loads.push(dashboards.preload());
      break;
    case 'report':
      loads.push(report.preload());
      break;
    case 'submit':
      loads.push(submit.preload());
      break;
    case 'breaking-changes':
      loads.push(breakingChanges.preload());
      break;
    case 'oauth-check':
      loads.push(oauthChecker.preload());
      break;
    case 'mcp-test-servers':
      // Code blocks render highlighted on the prerendered page; keep that on mount.
      loads.push(testServers.preload(), highlighter());
      break;
    case 'mcp-test-client':
      loads.push(testClient.preload(), highlighter());
      break;
    case 'service-page':
      loads.push(servicePage.preload());
      break;
    case 'discovery':
      loads.push(discovery.preload());
      break;
    case 'keyword-landing':
      loads.push(keywordLanding.preload());
      break;
    case 'oauth-callback':
      loads.push(oauthCallback.preload());
      break;
    case 'catalog':
      loads.push(catalog.preload());
      break;
    case 'server-profile':
      loads.push(serverProfile.preload(), serverConnect.preload());
      break;
    case 'article': {
      loads.push(article.preload());
      const current = getLearnArticleFromPath(pathname);
      // A prerendered guide keeps its static body (LearnArticlePage), so it needs
      // neither its body chunk, the Markdown renderer nor highlight.js; embedded
      // components still render. Otherwise the body is its own chunk; with it
      // loaded the page mounts in one frame instead of through a loading state.
      if (current && (current.component || getPrerenderedArticle(current.slug) === null)) {
        loads.push(markdownLearnArticle.preload(), loadLearnArticleBody(current));
        if (current.hasCodeBlock) loads.push(highlighter());
      }
      break;
    }
    default:
      break;
  }
  return Promise.all(loads).then(() => undefined);
};
