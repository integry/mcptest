#!/usr/bin/env node
const { renderServerActions, renderServerNextSteps } = require('../src/utils/serverNextSteps.ts');

const { redactCapabilityAuthValues } = require('../src/utils/capabilityInventory.ts');
const { FOOTER_COLUMNS } = require('../src/content/siteLinks.ts');
const { getSiteRelativePath } = require('../src/content/siteUrl.ts');
const fs = require('fs');
const path = require('path');
const { getPreferredCatalogEndpoint } = require('../src/utils/clientSetup.ts');
const { createAuthorizationGuidance } = require('../src/utils/authorizationGuidance.ts');
const {
  CONTENT_LEVEL_LABELS,
  buildTrackNavigation,
  getArticleBodyMarkdown,
  getArticleMetaDescription,
  getArticleMetaTitle,
  getTrack,
  getTrackNeighbors,
} = require('../src/content/contentModel.ts');
const { extractHeadings, splitHeadingAnchor } = require('../src/content/outline.ts');
const { FIGURES_DIR, loadArticles } = require('./content/loadArticles.js');
const { getFigureCanvasClass, parseFigureLine, parseFigureSvg, renderFigureSvgHtml } = require('../src/content/figures.ts');
const { SEARCH_INDEX_PATH, buildSearchIndex, serializeSearchIndex } = require('../src/content/searchIndex.ts');
const {
  FEED_PATH,
  FEED_TITLE,
  FEED_URL,
  articleMarkdownPath,
  renderArticleMarkdown,
  renderLearnFeed,
  renderLlmsTxt,
} = require('./content/machineReadable.js');
const {
  LANDING_AUDIENCE_PATHS,
  LANDING_CATALOG_LINK_PREFIX,
  LANDING_CATALOG_LINK_SUFFIX,
  LANDING_COVERAGE_TITLE,
  LANDING_FAQ,
  LANDING_FAQ_TITLE,
  LANDING_HEADLINE,
  LANDING_LEDE,
  LANDING_PATHS_LABEL,
  LANDING_REPORT_COVERAGE,
  LANDING_TEST_SERVERS_LINK,
  LANDING_TEST_SERVERS_PATH,
  LANDING_STEPS,
  LANDING_STEPS_TITLE,
  LANDING_TRUST_LABEL,
  LANDING_TRUST_POINTS,
  getLandingFaqStructuredData,
  parseLandingText,
} = require('../src/content/landingCopy.ts');
const {
  LANDING_ADVANCED_LABEL,
  LANDING_ALTERNATIVES_LABEL,
  LANDING_CONNECT_LABEL,
  LANDING_FIELD_LABEL,
  LANDING_FIELD_PLACEHOLDER,
  LANDING_PREVIEW_SAMPLE,
  NEW_TAB_LABEL,
  NEW_TAB_TOOLTIP,
} = require('../src/content/landingFirstRun.ts');
const { OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH, getOgImagePath } = require('../src/utils/ogImage.ts');
const {
  DASHBOARDS_NAVIGATION,
  HEADER_COPY,
  LEGAL_NAVIGATION,
  NAVIGATION_GROUPS,
  getFooterLinkColumns,
  PLAYGROUND_NAVIGATION,
  buildLearnTrackNavigation,
  isNavigationItemActive,
  navigationDescriptionId,
  navigationTooltip,
} = require('../src/content/navigationLinks.ts');
const { createDefaultTabs } = require('../src/utils/defaultWorkspace.ts');
const { selectLandingQuickPicks } = require('../src/utils/landingQuickPicks.ts');
const { VERSION_INFO, getGithubCommitUrl } = require('../src/utils/versionInfo.ts');
const { highlightCode } = require('../src/content/codeHighlighting.ts');
const { DISCOVERY_COPY, DISCOVERY_GUIDE_PATH } = require('../src/content/discoveryCopy.ts');
const {
  APP_ROUTE_PREFIXES,
  DISCOVERY_CHECKER_PATH,
  MCP_TEST_CLIENT_PATH,
  MCP_TEST_SERVERS_PATH,
  NOT_FOUND_LINKS,
  NOT_FOUND_SUMMARY,
  NOT_FOUND_TITLE,
  SERVER_PROFILE_ALIASES,
  SERVICE_PAGE_PATH,
  getExactAppRoutes,
} = require('../src/utils/appRoutes.ts');
const { KEYWORD_LANDING_PAGES, getKeywordLandingFaqStructuredData } = require('../src/content/keywordLandingPages.ts');
const { writeOgImages } = require('./og/ogImages.js');
const { inlineCriticalCss, restoreStylesheetLinks } = require('./critical-css.js');
const { SITE_ASSISTANT_META_NAME } = require('../src/siteAssistant/config.mts');
const { downscalePng, readPngSize } = require('./raster-images.js');
const { orderByRelevance, renderCatalogFallback, renderCategoryFallback, renderServerConnect, renderToolInventory } = require('./content/catalogPages.js');
const { getServerUrl } = require('../src/utils/urlUtils.ts');
const { getServerPageMetaDescription, getServerSetupStructuredData } = require('../src/utils/serverConnect.ts');
const {
  getCatalogCategoryNames,
  getCatalogCategoryPath,
  getCatalogCategorySeo,
  getCatalogCategorySlug,
  summarizeCatalogCategories,
} = require('../src/utils/catalogCategories.ts');
const { getToolInventoryProperties, getCatalogServerTitle, getCatalogServerHeading, getCatalogAuthAnswer } = require('../src/utils/catalogSeo.ts');
const { getToolInventoryFeatureList } = require('../src/utils/toolInventory.ts');

const { CI_PATH, CI_TITLE, CI_DESCRIPTION, CI_WORKFLOW, CI_EXAMPLE_COMMENT } = require('../src/content/ciCopy.ts');
const { MCP_TEST_SERVERS_COPY, MCP_TEST_SERVERS_FAQ } = require('../src/content/mcpTestServersCopy.ts');
const { LANDING_FIXTURE, PUBLIC_FIXTURES } = require('../src/data/publicFixtures.ts');
const { MCP_TEST_CLIENT_COPY, MCP_TEST_CLIENT_FAQ } = require('../src/content/mcpTestClientCopy.ts');
const { CLIENT_CHECKLISTS } = require('../src/content/mcpTestClientChecklist.ts');
const { SERVICE_PAGE_COPY } = require('../src/content/servicePageCopy.ts');
const { resolveServicePageConfig } = require('../src/servicePage/config.mts');

const SITE_URL = 'https://mcptest.io';
const CLIENT_DIRECTORY_LABELS = {
  claude: 'Claude connector directory',
  chatgpt: 'ChatGPT app directory',
};
const projectRoot = path.join(__dirname, '..');
const distRoot = path.join(projectRoot, 'dist');
const indexPath = path.join(distRoot, 'index.html');
const catalogPath = path.join(projectRoot, 'src', 'data', 'serverCatalog.json');
const validationPath = path.join(projectRoot, 'src', 'data', 'catalogValidation.json');
const capabilitiesPath = path.join(projectRoot, 'src', 'data', 'catalogCapabilities.json');
const pageMetadataPath = path.join(projectRoot, 'src', 'data', 'pageMetadata.json');
const publicRoot = path.join(projectRoot, 'public');
const DEFAULT_LEARN_INDEX = { title: 'Learn MCP' };
const STANDALONE_CREDENTIAL = /(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{20,255}|github_pat_[A-Za-z0-9_]{20,255}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,255}|sk-(?:proj-)?[A-Za-z0-9_-]{20,255}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{35}|xox(?:b|p|a|r|s)-[A-Za-z0-9-]{20,255}|npm_[A-Za-z0-9]{20,255}|glpat-[A-Za-z0-9_-]{20,255}|hf_[A-Za-z0-9]{20,255})(?![A-Za-z0-9])/g;

function containsStandaloneCredential(value) {
  STANDALONE_CREDENTIAL.lastIndex = 0;
  return STANDALONE_CREDENTIAL.test(value);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeXml(value) {
  return escapeHtml(value).replace(/'/g, '&apos;');
}

function safeJsonForHtml(value) {
  return JSON.stringify(value)
    .replace(/&/g, '\\u0026')
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e');
}

function serverPath(serverId) {
  return `/servers/${encodeURIComponent(serverId)}/`;
}

/**
 * The one absolute URL of a page: its canonical link, og:url and sitemap
 * <loc>. The home page has no trailing slash, as in the app.
 */
function canonicalUrlFor(pathname) {
  return pathname === '/' ? SITE_URL : `${SITE_URL}${pathname}`;
}

function transportLabel(transport) {
  if (transport === 'streamable-http') return 'Streamable HTTP';
  if (transport === 'legacy-sse') return 'Legacy HTTP+SSE';
  if (transport === 'both') return 'Streamable HTTP and legacy SSE';
  return 'Not yet verified';
}

function isValidationTransport(transport) {
  return (
    transport === 'streamable-http' ||
    transport === 'legacy-sse' ||
    transport === 'both' ||
    transport === 'unknown'
  );
}

function authenticationLabel(authType) {
  if (authType === 'oauth') return 'OAuth 2.1';
  if (authType === 'bearer-token') return 'Bearer token';
  if (authType === 'api-token') return 'API token';
  if (authType === 'api-key') return 'API key';
  if (authType === 'none') return 'No authentication';
  return 'Not yet verified';
}

function protocolLabel(era, version) {
  const revision = version ? ` · ${version}` : '';
  if (era === 'stateless') return `Stateless MCP${revision}`;
  if (era === 'stateful') return `Stateful MCP${revision}`;
  if (era === 'legacy') return `Legacy SSE MCP${revision}`;
  return 'Not yet negotiated';
}

function mergeCatalogServers(seeds, validationResults, capabilitySnapshots = {}) {
  const validationByServerId = new Map(
    validationResults.map((result) => [result.serverId, result])
  );

  return seeds.map((seed) => {
    const validation = validationByServerId.get(seed.id);
    const declaredAuthType = seed.authType || (seed.requiresOAuth ? 'oauth' : 'none');
    const authType = declaredAuthType === 'api-key'
      || declaredAuthType === 'api-token'
      || declaredAuthType === 'bearer-token'
      ? declaredAuthType
      : validation?.authType || declaredAuthType;

    return {
      ...seed,
      declaredTransport: seed.transport,
      declaredAuthType,
      status: validation?.status ?? 'unknown',
      transport: isValidationTransport(validation?.transport)
        ? validation.transport
        : 'unknown',
      authType,
      requiresOAuth: authType === 'oauth',
      protocolEra: validation?.protocolEra || 'unknown',
      protocolVersion: validation?.protocolVersion,
      validatedUrl: validation?.validatedUrl,
      authorizationServers: validation?.authorizationServers,
      checkedAt: validation?.checkedAt,
      validationMessage: validation?.message,
      capabilityInventory: capabilitySnapshots[seed.id],
    };
  });
}

function formatDisplayTimestamp(value) {
  if (!value) return value;
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) return value;

  const date = new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
  }).format(timestamp);
  const time = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric', minute: '2-digit',
  }).format(timestamp);
  return `${date} at ${time}`;
}

let mergedCatalogCache = null;

/**
 * The seed catalog merged with validation results, read from disk. Server
 * pages each need it for their next-steps links, so it is parsed and merged
 * once (re-read only when either file changes) instead of once per page.
 */
function loadMergedCatalogFromDisk() {
  const stamp = [catalogPath, validationPath]
    .map(file => { const { mtimeMs, size } = fs.statSync(file); return `${mtimeMs}:${size}`; })
    .join('|');
  if (mergedCatalogCache?.stamp !== stamp) {
    mergedCatalogCache = {
      stamp,
      servers: mergeCatalogServers(
        JSON.parse(fs.readFileSync(catalogPath, 'utf8')),
        JSON.parse(fs.readFileSync(validationPath, 'utf8'))
      ),
    };
  }
  return mergedCatalogCache.servers;
}

function validationStatusLabel(server) {
  if (server.status === 'online') return 'Online when last tested';
  if (server.status === 'offline') return 'Offline when last tested';
  if (server.checkedAt) return 'Latest validation was inconclusive';
  return 'Validation pending — live status not yet verified';
}

function validationTransportNote(server) {
  if (!server.checkedAt) return 'Validation pending — no validation result has been recorded';
  if (server.transport === 'unknown') return 'Latest validation did not verify a transport';
  return 'Observed by the latest catalog validation';
}

function validationDetail(server) {
  if (server.validationMessage) return server.validationMessage;
  if (server.checkedAt) return 'The latest automated probe completed without additional validation detail.';
  return 'Validation pending — no automated probe result is stored yet.';
}

function detectedAuthenticationLabel(server) {
  if (!server.checkedAt) return 'Validation pending — not yet checked';
  return `${authenticationLabel(server.authType)} detected or retained from publisher evidence`;
}

function playgroundPath(server) {
  const endpoint = getPreferredCatalogEndpoint(server);
  return getServerUrl(endpoint.url, endpoint.transport);
}

function replaceOrInsertHead(html, pattern, replacement) {
  if (pattern.test(html)) {
    return html.replace(pattern, replacement);
  }
  return html.replace('</head>', `    ${replacement}\n  </head>`);
}

function setPropertyMeta(html, property, content) {
  const pattern = new RegExp(`<meta\\s+[^>]*property=["']${property}["'][^>]*>`, 'i');
  return replaceOrInsertHead(
    html,
    pattern,
    `<meta property="${property}" content="${escapeHtml(content)}" />`
  );
}

function setNamedMeta(html, name, content) {
  const pattern = new RegExp(`<meta\\s+[^>]*name=["']${name}["'][^>]*>`, 'i');
  return replaceOrInsertHead(
    html,
    pattern,
    `<meta name="${name}" content="${escapeHtml(content)}" />`
  );
}

/**
 * Every page rendered from the shell is indexable unless it says otherwise:
 * one explicit robots tag, present before the app mounts (content pages mount
 * on first input). render404Html replaces it with noindex.
 */
function setIndexableRobots(html) {
  return setNamedMeta(html, 'robots', 'index, follow');
}

/** Advertises the guides RSS feed in a page head. */
function setFeedLink(html) {
  return replaceOrInsertHead(
    html,
    /<link\s+[^>]*type=["']application\/rss\+xml["'][^>]*>/i,
    `<link rel="alternate" type="application/rss+xml" title="${escapeHtml(FEED_TITLE)}" href="${escapeHtml(FEED_URL)}" />`
  );
}

/** Absolute URL of the build-time Open Graph image for a page path. */
function ogImageUrl(pathname) {
  return `${SITE_URL}${getOgImagePath(pathname)}`;
}

/** Large-card social image tags for Open Graph and Twitter. */
function setSocialImage(html, imageUrl, alt) {
  html = setNamedMeta(html, 'twitter:card', 'summary_large_image');
  html = setNamedMeta(html, 'twitter:image', imageUrl);
  html = setNamedMeta(html, 'twitter:image:alt', alt);
  html = setPropertyMeta(html, 'og:image', imageUrl);
  html = setPropertyMeta(html, 'og:image:width', String(OG_IMAGE_WIDTH));
  html = setPropertyMeta(html, 'og:image:height', String(OG_IMAGE_HEIGHT));
  html = setPropertyMeta(html, 'og:image:alt', alt);
  return html;
}

function serverInitials(name) {
  const words = String(name).match(/[\p{L}\p{N}]+/gu) || [];
  const initials = words.length > 1
    ? `${words[0][0]}${words[1][0]}`
    : words[0]?.slice(0, 2) || '?';
  return initials.toLocaleUpperCase();
}

/** Matches LOGO_SIZE_PX in src/components/CatalogServerLogo.tsx. */
const LOGO_SIZE_PX = 40;

function isLocalServerLogo(logoUrl) {
  return typeof logoUrl === 'string' && logoUrl.startsWith('/server-logos/');
}

function renderServerLogo(server) {
  if (isLocalServerLogo(server.logoUrl)) {
    return `<span class="catalog-server-logo server-profile-logo" aria-hidden="true"><img src="${escapeHtml(server.logoUrl)}" alt="" width="${LOGO_SIZE_PX}" height="${LOGO_SIZE_PX}" /></span>`;
  }

  return `<span class="catalog-server-logo catalog-server-logo--fallback server-profile-logo" role="img" aria-label="${escapeHtml(server.name)} logo"><span class="catalog-server-logo-initials" aria-hidden="true">${escapeHtml(serverInitials(server.name))}</span></span>`;
}

function renderAuthorizationSetup(server) {
  const guidance = createAuthorizationGuidance(server);
  const hasDetails = Boolean(guidance.clientIdRequired || guidance.clientSecretRequired
    || guidance.settings.length || guidance.callbacks.length || guidance.steps.length
    || guidance.alternativeHeaderTemplate || guidance.registrationUrl || guidance.documentationUrl);
  return [
    `  <section class="authorization-setup authorization-setup--${escapeHtml(guidance.status)} authorization-setup--compact" aria-labelledby="authorization-setup-${escapeHtml(server.id)}-title">`,
    '    <p class="authorization-setup-kicker">Authorization setup</p>',
    `    <h2 id="authorization-setup-${escapeHtml(server.id)}-title">${escapeHtml(guidance.statusLabel)}</h2>`,
    `    <p>${escapeHtml(guidance.summary)}</p>`,
    ...(guidance.reviewedAt ? [`    <p>Publisher evidence reviewed <time datetime="${escapeHtml(guidance.reviewedAt)}">${escapeHtml(guidance.reviewedAt)}</time>.</p>`] : []),
    ...(hasDetails ? ['    <details class="server-connect-detail authorization-setup-detail"><summary>Provider setup requirements</summary>'] : []),
    ...(guidance.clientIdRequired || guidance.clientSecretRequired ? [
      '    <dl class="authorization-setup-requirements">',
      `      <div><dt>Client ID</dt><dd>${guidance.clientIdRequired ? 'Required' : 'Not required'}</dd></div>`,
      `      <div><dt>Client secret</dt><dd>${guidance.clientSecretRequired ? 'Required — never enter it in a browser' : 'Not required'}</dd></div>`,
      `      <div><dt>Browser/public client</dt><dd>${guidance.browserPublicClientSupported === true ? 'Supported' : guidance.browserPublicClientSupported === false ? 'Not supported' : 'Not verified'}</dd></div>`,
      '    </dl>',
    ] : []),
    ...(guidance.settings.length ? [
      '    <h3>Required non-secret settings</h3>',
      `    <dl>${guidance.settings.map(({ label, value, required }) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}${required ? ' (required)' : ' (optional)'}</dd></div>`).join('')}</dl>`,
    ] : []),
    ...(guidance.callbacks.length ? [
      '    <h3>Callback URIs</h3>',
      `    <ul>${guidance.callbacks.map(callback => `<li><code>${escapeHtml(callback)}</code></li>`).join('')}</ul>`,
    ] : []),
    ...(guidance.steps.length ? [
      '    <h3>Provider setup steps</h3>',
      `    <ol>${guidance.steps.map(step => `<li>${escapeHtml(step)}</li>`).join('')}</ol>`,
    ] : []),
    ...(guidance.alternativeHeaderTemplate ? [
      `    <p><strong>Safe header template:</strong> <code>${escapeHtml(guidance.alternativeHeaderTemplate)}</code>. Replace only the named placeholder in protected client configuration.</p>`,
    ] : []),
    ...(guidance.registrationUrl ? [`    <p><a href="${escapeHtml(guidance.registrationUrl)}">Open provider setup or application page</a></p>`] : []),
    ...(guidance.documentationUrl ? [`    <p><a href="${escapeHtml(guidance.documentationUrl)}">Publisher documentation</a></p>`] : []),
    ...(hasDetails ? ['    </details>'] : []),
    '  </section>',
  ].join('\n');
}

function renderServerFallback(server) {
  const {
    createCatalogBadgeSnippets,
    getBadgeTitle,
    getBadgeWidth,
    getCatalogBadgeVariant,
    getStaticBadgeUrl,
  } = require('../src/utils/badges.ts');
  const badgeVariant = getCatalogBadgeVariant(server.checkedAt ? server : undefined);
  const badgeSnippets = createCatalogBadgeSnippets(server.id);
  const badgeFormats = [
    ['markdown', 'Markdown'],
    ['html', 'HTML'],
    ['restructuredText', 'reStructuredText'],
  ];
  const homepageLink = server.homepageUrl
    ? `<a href="${escapeHtml(server.homepageUrl)}">Product documentation</a>`
    : '';
  const sourceLink = server.sourceUrl
    ? `<a href="${escapeHtml(server.sourceUrl)}">Source repository</a>`
    : '';
  const registryLink = server.registryUrl
    ? `<a href="${escapeHtml(server.registryUrl)}">Official MCP Registry record</a>`
    : '';
  const listingLink = server.listingSource?.url && server.listingSource.url !== server.homepageUrl
    && server.listingSource.kind !== 'client-directory'
    ? `<a href="${escapeHtml(server.listingSource.url)}">Official listing documentation</a>`
    : '';
  const directoryLinks = (server.directoryListings || []).map((listing) => (
    `<a href="${escapeHtml(listing.url)}">${escapeHtml(CLIENT_DIRECTORY_LABELS[listing.directory] || 'Client directory')} listing</a>`
  ));
  const references = [homepageLink, sourceLink, listingLink, ...directoryLinks, registryLink].filter(Boolean).join(' · ');
  const requiredHeaders = (server.requiredHeaders || []).map((header) => (
    `      <div><dt>Required header</dt><dd><code class="technical-string technical-string-inline">${escapeHtml(header.name)}</code>${header.description ? ` — ${escapeHtml(header.description)}` : ''}</dd></div>`
  ));
  const alternativeAuthTypes = (server.alternativeAuthTypes || []).map((authType) => (
    `      <div><dt>Alternative authentication</dt><dd>${escapeHtml(authenticationLabel(authType))}</dd></div>`
  ));
  const alternativeEndpoints = (server.alternativeEndpoints || []).map((endpoint) => (
    `      <div><dt>Alternative endpoint</dt><dd><code class="technical-string technical-string-url">${escapeHtml(endpoint.url)}</code> — ${escapeHtml(endpoint.description)}${endpoint.authType ? ` (${escapeHtml(authenticationLabel(endpoint.authType))})` : ''}</dd></div>`
  ));
  const authorizationServers = (server.authorizationServers || []).map((issuer) => (
    `      <div><dt>Authorization server</dt><dd><code class="technical-string technical-string-url">${escapeHtml(issuer)}</code></dd></div>`
  ));

  const endpoint = getPreferredCatalogEndpoint(server);
  const auth = getCatalogAuthAnswer(server);
  const browserAccess = server.browserAccess === 'direct' ? 'Direct connection verified'
    : server.browserAccess === 'proxy-required' ? 'CORS proxy required' : 'Not yet measured';
  const statusClass = server.status === 'online' ? 'server-status-online'
    : server.status === 'offline' ? 'server-status-offline' : 'server-status-unknown';

  return [
    `<article class="server-profile seo-server-fallback" data-server-id="${escapeHtml(server.id)}">`,
    `  <nav class="server-profile-breadcrumb" aria-label="Breadcrumb"><ol class="breadcrumb mb-0"><li class="breadcrumb-item server-profile-breadcrumb-parent"><a href="/catalog">Server catalog</a></li><li class="breadcrumb-item server-profile-breadcrumb-parent"><a href="${escapeHtml(getCatalogCategoryPath(server.category))}">${escapeHtml(server.category)}</a></li><li class="breadcrumb-item active server-profile-breadcrumb-current" aria-current="page">${escapeHtml(server.name)}</li></ol></nav>`,
    '  <header class="server-profile-hero">',
    `    <div class="server-profile-identity">${renderServerLogo(server)}<div>`,
    `      <h1 class="text-break">${escapeHtml(getCatalogServerHeading(server))}</h1>`,
    `      <p>${escapeHtml(server.description)}</p>`,
    '    </div></div>',
    `    <div class="server-endpoint-box"><div><span>${escapeHtml(endpoint.provenanceLabel)}</span><code id="server-profile-endpoint" class="technical-string technical-string-url">${escapeHtml(endpoint.url)}</code></div><button type="button" class="btn btn-sm btn-ghost server-endpoint-copy" aria-label="Copy ${escapeHtml(server.name)} MCP endpoint" data-copy-from="server-profile-endpoint" data-copy-label="Copy"><i class="bi bi-copy" aria-hidden="true"></i><span>Copy</span></button></div>`,
    `    <dl class="server-profile-facts" aria-label="Connection summary"><div><dt>Transport</dt><dd>${escapeHtml(transportLabel(endpoint.transport || 'unknown'))}</dd></div><div><dt>Authentication</dt><dd>${escapeHtml(auth.label)}</dd></div><div><dt>Browser access</dt><dd>${escapeHtml(browserAccess)}</dd></div></dl>`,
    renderServerActions(server),
    '  </header>',
    ...(server.authType === 'none' ? [] : [renderAuthorizationSetup(server)]),
    renderServerConnect(server),
    renderToolInventory(server),
    `  <details class="server-profile-disclosure" id="server-validation"><summary><span>Connection &amp; validation details</span><span class="${statusClass}"><span class="server-status-dot" aria-hidden="true"></span>${escapeHtml(validationStatusLabel(server))}</span></summary><div class="server-profile-disclosure-body">`,
    `    <p>Last checked: ${escapeHtml(server.checkedAt ? formatDisplayTimestamp(server.checkedAt) : 'Awaiting a recorded validation run')}</p>`,
    `    <p class="text-break">${escapeHtml(validationDetail(server))}</p>`,
    `    <p><a class="btn btn-outline-primary btn-sm" href="${escapeHtml(playgroundPath(server))}">Run a compatibility test</a></p>`,
    `    <div aria-labelledby="server-auth-title"><h2 id="server-auth-title" class="h6">How do I authenticate?</h2><p>${escapeHtml(auth.detail)} <a href="${escapeHtml(auth.guide)}">Authentication and connection guide</a></p></div>`,
    '    <dl class="server-spec-list server-connection-specs">',
    `      <div><dt>Remote endpoint</dt><dd><code class="technical-string technical-string-url">${escapeHtml(server.url)}</code></dd></div>`,
    ...(server.validatedUrl && server.validatedUrl !== server.url
      ? [`      <div><dt>Live-validated endpoint</dt><dd><code class="technical-string technical-string-url">${escapeHtml(server.validatedUrl)}</code></dd></div>`]
      : []),
    ...(server.browserUrl && server.browserUrl !== server.validatedUrl
      ? [`      <div><dt>Browser-verified endpoint</dt><dd><code class="technical-string technical-string-url">${escapeHtml(server.browserUrl)}</code></dd></div>`]
      : []),
    `      <div><dt><a href="/learn/mcp-cors-headers-for-browser-clients">Browser access</a></dt><dd>${escapeHtml(server.browserAccess === 'direct' ? 'Direct browser connection verified' : server.browserAccess === 'proxy-required' ? 'Authenticated proxy required' : 'Not yet measured')}</dd></div>`,
    `      <div><dt>Declared MCP transport</dt><dd>${escapeHtml(transportLabel(server.declaredTransport))}</dd></div>`,
    `      <div><dt>Live-validated MCP transport</dt><dd>${escapeHtml(transportLabel(server.transport))} — ${escapeHtml(validationTransportNote(server))}</dd></div>`,
    `      <div><dt>Declared authentication</dt><dd>${escapeHtml(authenticationLabel(server.declaredAuthType))}</dd></div>`,
    `      <div><dt>Detected authentication</dt><dd>${server.authType === 'oauth' ? `<a href="/learn/oauth-for-mcp-explained">${escapeHtml(detectedAuthenticationLabel(server))}</a>` : escapeHtml(detectedAuthenticationLabel(server))}</dd></div>`,
    ...alternativeAuthTypes,
    ...alternativeEndpoints,
    `      <div><dt>Protocol lifecycle</dt><dd><a href="/docs/remote-vs-local">${escapeHtml(protocolLabel(server.protocolEra, server.protocolVersion))}</a></dd></div>`,
    '    </dl>',
    '  </div></details>',
    '  <details class="server-profile-disclosure"><summary>Sources and provider notes</summary><div class="server-profile-disclosure-body">',
    ...(references ? [`    <p>${references}</p>`] : []),
    ...(requiredHeaders.length || authorizationServers.length ? [
      '    <dl class="server-spec-list mb-3">', ...requiredHeaders, ...authorizationServers, '    </dl>',
    ] : []),
    ...(server.caveats?.length ? [
      '    <h3 class="h6">Provider guidance</h3>',
      `    <ul>${server.caveats.map(caveat => `<li>${escapeHtml(caveat)}</li>`).join('')}</ul>`,
    ] : []),
    `    <p><a href="${escapeHtml(getCatalogCategoryPath(server.category))}">More ${escapeHtml(server.category)} MCP servers</a> · <a href="/catalog">Browse all MCP servers</a> · <a href="/docs/testing-guide">MCP testing guide</a></p>`,
    '  </div></details>',
    '  <details class="server-profile-disclosure"><summary>Share and embed</summary><div class="server-profile-disclosure-body">',
    '    <section class="badge-embed" aria-labelledby="server-badge-embed-title">',
    '      <div class="badge-embed-heading">',
    '        <h2 id="server-badge-embed-title">Share and embed</h2>',
    `        <p>Maintain ${escapeHtml(server.name)}? Embed this badge in your README. It follows the latest catalog validation result and links to this server profile.</p>`,
    '      </div>',
    `      <a class="badge-embed-preview" href="${escapeHtml(serverPath(server.id))}"><img src="${escapeHtml(getStaticBadgeUrl(badgeVariant, ''))}" alt="${escapeHtml(getBadgeTitle(badgeVariant))}" width="${getBadgeWidth(badgeVariant)}" height="20"></a>`,
    '      <div class="badge-embed-snippets">',
    ...badgeFormats.map(([key, label]) => (
      `        <div class="badge-embed-snippet"><div class="badge-embed-snippet-header"><label for="server-badge-embed-title-${key}">${label}</label></div><textarea id="server-badge-embed-title-${key}" class="form-control badge-embed-code" readonly spellcheck="false" rows="${key === 'restructuredText' ? 3 : 2}">${escapeHtml(badgeSnippets[key])}</textarea></div>`
    )),
    '      </div>',
    '    </section>',
    '  </div></details>',
    renderServerNextSteps(server, loadMergedCatalogFromDisk()),
    '</article>',
  ].join('\n');
}

/**
 * `options.shell` (the shell options of renderAppShell) renders the profile
 * inside the app shell as a page that mounts on first input; without it the
 * page holds the profile alone.
 */
function renderServerHtml(indexHtml, server, options = {}) {
  server = server.declaredTransport
    ? {
        ...server,
        declaredAuthType:
          server.declaredAuthType || server.authType || (server.requiresOAuth ? 'oauth' : 'none'),
        authType: server.authType || (server.requiresOAuth ? 'oauth' : 'none'),
        protocolEra: server.protocolEra || 'unknown',
      }
    : mergeCatalogServers([server], [])[0];

  const canonicalUrl = canonicalUrlFor(serverPath(server.id));
  const title = getCatalogServerTitle(server.name);
  const description = getServerPageMetaDescription(server);
  const imageUrl = ogImageUrl(serverPath(server.id));
  const setup = getServerSetupStructuredData(server, canonicalUrl);
  const structuredData = {
    '@context': 'https://schema.org',
    // SoftwareApplication carries applicationCategory and featureList.
    '@type': ['WebAPI', 'SoftwareApplication'],
    name: `${server.name} MCP Server`,
    description: server.description,
    url: canonicalUrl,
    endpointUrl: server.url,
    applicationCategory: server.category,
    keywords: server.tags.join(', '),
    documentation: server.homepageUrl || canonicalUrl,
    installUrl: setup.installUrl,
    softwareRequirements: setup.softwareRequirements,
    ...(server.capabilityInventory?.tools.items.length || server.capabilityInventory?.prompts.items.length
      ? { featureList: getToolInventoryFeatureList(server.capabilityInventory) }
      : {}),
    additionalProperty: [
      { '@type': 'PropertyValue', name: 'Declared MCP transport', value: transportLabel(server.declaredTransport) },
      { '@type': 'PropertyValue', name: 'Live-validated MCP transport', value: transportLabel(server.transport) },
      { '@type': 'PropertyValue', name: 'Declared authentication', value: authenticationLabel(server.declaredAuthType) },
      { '@type': 'PropertyValue', name: 'Detected authentication', value: detectedAuthenticationLabel(server) },
      ...(server.alternativeAuthTypes || []).map(authType => ({
        '@type': 'PropertyValue', name: 'Alternative authentication', value: authenticationLabel(authType),
      })),
      ...(server.alternativeEndpoints || []).map(endpoint => ({
        '@type': 'PropertyValue', name: 'Alternative endpoint', value: endpoint.url,
      })),
      { '@type': 'PropertyValue', name: 'MCP protocol lifecycle', value: protocolLabel(server.protocolEra, server.protocolVersion) },
      { '@type': 'PropertyValue', name: 'Validation status', value: validationStatusLabel(server) },
      { '@type': 'PropertyValue', name: 'Validation checked at', value: server.checkedAt || 'Not yet validated' },
      { '@type': 'PropertyValue', name: 'Validation detail', value: validationDetail(server) },
      ...getToolInventoryProperties(server),
      ...setup.additionalProperty,
    ],
  };

  let html = indexHtml.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  html = setNamedMeta(html, 'description', description);
  html = setNamedMeta(html, 'twitter:title', title);
  html = setNamedMeta(html, 'twitter:description', description);
  html = setPropertyMeta(html, 'og:title', title);
  html = setPropertyMeta(html, 'og:description', description);
  html = setPropertyMeta(html, 'og:url', canonicalUrl);
  html = setPropertyMeta(html, 'og:type', 'website');
  html = setSocialImage(html, imageUrl, title);
  html = replaceOrInsertHead(
    html,
    /<link\s+[^>]*rel=["']canonical["'][^>]*>/i,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`
  );

  const safeJson = safeJsonForHtml(structuredData);
  html = html.replace(
    '</head>',
    `    <script id="server-structured-data" type="application/ld+json">${safeJson}</script>\n  </head>`
  );
  const profile = renderServerFallback(server);
  const body = options.shell
    ? renderContentShell(profile, {
      view: 'server-profile',
      pathname: serverPath(server.id),
      // App.tsx's page view title for a catalog server.
      pageViewTitle: `${server.name} MCP Server Report`,
      shell: options.shell,
    })
    : profile;
  html = html.replace(
    '<div id="root"></div>',
    `<div id="root">\n${body}\n    </div>`
  );

  return html;
}

/**
 * Head metadata (and optional static body) for a prerendered page. Every page
 * gets its build-time Open Graph image; `options.feed` adds the guides RSS
 * link.
 */
function renderStaticPageHtml(indexHtml, pathname, metadata, options = {}) {
  const canonicalUrl = canonicalUrlFor(pathname);
  let html = indexHtml.replace(
    /<title>[^<]*<\/title>/i,
    `<title>${escapeHtml(metadata.title)}</title>`
  );
  html = setNamedMeta(html, 'description', metadata.description);
  html = setNamedMeta(html, 'twitter:title', metadata.title);
  html = setNamedMeta(html, 'twitter:description', metadata.description);
  html = setPropertyMeta(html, 'og:title', metadata.title);
  html = setPropertyMeta(html, 'og:description', metadata.description);
  html = setPropertyMeta(html, 'og:url', canonicalUrl);
  html = setPropertyMeta(html, 'og:type', options.type || 'website');
  html = setSocialImage(html, ogImageUrl(pathname), metadata.title);
  if (options.feed) html = setFeedLink(html);
  html = replaceOrInsertHead(
    html,
    /<link\s+[^>]*rel=["']canonical["'][^>]*>/i,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`
  );
  if (options.structuredData) {
    const safeJson = safeJsonForHtml(options.structuredData);
    html = html.replace(
      '</head>',
      `    <script id="server-structured-data" type="application/ld+json">${safeJson}</script>\n  </head>`
    );
  }
  if (options.fallbackHtml) {
    html = html.replace(
      '<div id="root"></div>',
      `<div id="root">\n${options.fallbackHtml}\n    </div>`
    );
  }
  return html;
}

function renderInlineMarkdown(value) {
  return escapeHtml(value)
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label, href) => (
      `<a href="${escapeHtml(href)}">${label}</a>`
    ))
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

const FENCE_PATTERN = /^(`{3,}|~{3,})(.*)$/;

/**
 * Parses a CommonMark fenced-code opener: three or more backticks or tildes
 * followed by an optional info string. A backtick info string may not contain
 * backticks, so a line such as ``` ``code`` ``` stays inline.
 */
function openingFence(line) {
  const match = line.match(FENCE_PATTERN);
  if (!match) return null;
  const marker = match[1];
  const info = match[2].trim();
  if (marker[0] === '`' && info.includes('`')) return null;
  return { marker, info };
}

/** A closing fence repeats the opener's character at least as many times, with nothing else on the line. */
function closesFence(line, fence) {
  const match = line.match(/^(`{3,}|~{3,})\s*$/);
  return Boolean(match) && match[1][0] === fence.marker[0] && match[1].length >= fence.marker.length;
}

/**
 * CommonMark HTML block (type 2): a line starting with `<!--` opens a block
 * that runs through the first line containing `-->`, or to the end of the
 * document when never closed. The browser renders no HTML, so the fallback
 * emits nothing for it; its interior lines are never headings.
 */
function opensHtmlComment(line) {
  return /^ {0,3}<!--/.test(line);
}

function isTableSeparator(line) {
  const cells = line.trim().replace(/^\||\|$/g, '').split('|');
  return cells.length > 1 && cells.every(cell => /^\s*:?-{3,}:?\s*$/.test(cell));
}

/**
 * Heading ids come from the parsed Markdown tree (`extractHeadings`), keyed
 * by source line, so the fallback HTML carries exactly the ids the browser
 * outline links to. `context` carries that map through blockquote recursion
 * together with the line offset of the nested slice.
 */
function renderMarkdown(markdown, context = undefined) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const html = [];
  const { headingIdsByLine, lineOffset } = context || {
    headingIdsByLine: new Map(extractHeadings(markdown).map(heading => [heading.line, heading.id])),
    lineOffset: 0,
  };
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = openingFence(line);
    if (fence) {
      const language = fence.info.split(/\s+/)[0];
      const code = [];
      index += 1;
      while (index < lines.length && !closesFence(lines[index], fence)) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      // Highlighted at build time with the same highlight.js languages the
      // browser registers, so a guide paints its code colored before any
      // script runs; unknown languages stay plain, exactly as in the browser.
      const highlighted = highlightCode(code.join('\n'), language || undefined);
      html.push(highlighted !== null
        ? `<pre tabindex="0"><code class="hljs language-${escapeHtml(language)}">${highlighted}</code></pre>`
        : `<pre tabindex="0"><code${language ? ` class="language-${escapeHtml(language)}"` : ''}>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }

    if (opensHtmlComment(line)) {
      while (index < lines.length && !lines[index].includes('-->')) {
        index += 1;
      }
      index += 1;
      continue;
    }

    const figure = parseFigureLine(line);
    if (figure) {
      // Same markup as ArticleFigure, from the same parsed SVG.
      const svg = parseFigureSvg(fs.readFileSync(path.join(FIGURES_DIR, figure.slug, `${figure.name}.svg`), 'utf8'));
      html.push([
        '<figure class="reading-figure">',
        `<div class="${getFigureCanvasClass(svg.width)}" tabindex="0" role="group" aria-label="Diagram canvas">${renderFigureSvgHtml(svg, figure.alt)}</div>`,
        figure.caption ? `<figcaption>${escapeHtml(figure.caption)}</figcaption>` : '',
        '</figure>',
      ].join(''));
      index += 1;
      continue;
    }

    const heading = line.match(/^(#{2,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const { text } = splitHeadingAnchor(heading[2]);
      const id = headingIdsByLine.get(lineOffset + index);
      if (id === undefined) {
        throw new Error(
          `Prerenderer treated line ${lineOffset + index + 1} as a heading but the Markdown parser did not: ${line}`
        );
      }
      html.push(`<h${level} id="${escapeHtml(id)}">${renderInlineMarkdown(text)}</h${level}>`);
      index += 1;
      continue;
    }

    if (line.startsWith('>')) {
      const quoted = [];
      const quoteStart = index;
      while (index < lines.length && lines[index].startsWith('>')) {
        quoted.push(lines[index].replace(/^>\s?/, ''));
        index += 1;
      }
      html.push(`<blockquote>${renderMarkdown(quoted.join('\n'), { headingIdsByLine, lineOffset: lineOffset + quoteStart })}</blockquote>`);
      continue;
    }

    if (
      line.includes('|') &&
      index + 1 < lines.length &&
      isTableSeparator(lines[index + 1])
    ) {
      const headerCells = line.trim().replace(/^\||\|$/g, '').split('|');
      const rows = [];
      index += 2;
      while (index < lines.length && lines[index].includes('|') && lines[index].trim()) {
        rows.push(lines[index].trim().replace(/^\||\|$/g, '').split('|'));
        index += 1;
      }
      html.push([
        '<div class="reading-table"><table><thead><tr>',
        ...headerCells.map(cell => `<th>${renderInlineMarkdown(cell.trim())}</th>`),
        '</tr></thead><tbody>',
        ...rows.map(cells => `<tr>${cells.map(cell => `<td>${renderInlineMarkdown(cell.trim())}</td>`).join('')}</tr>`),
        '</tbody></table></div>',
      ].join(''));
      continue;
    }

    const listMatch = line.match(/^\s*(?:([-*])|(\d+)\.)\s+(.+)$/);
    if (listMatch) {
      const ordered = Boolean(listMatch[2]);
      const tag = ordered ? 'ol' : 'ul';
      const items = [];
      while (index < lines.length) {
        const item = lines[index].match(/^\s*(?:([-*])|(\d+)\.)\s+(.+)$/);
        if (!item || Boolean(item[2]) !== ordered) break;
        items.push(item[3]);
        index += 1;
      }
      html.push(`<${tag}>${items.map(item => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</${tag}>`);
      continue;
    }

    const paragraph = [line.trim()];
    index += 1;
    while (
      index < lines.length &&
      lines[index].trim() &&
      !openingFence(lines[index]) &&
      !opensHtmlComment(lines[index]) &&
      !/^(#{2,6})\s+/.test(lines[index]) &&
      !lines[index].startsWith('>') &&
      !/^\s*(?:[-*]|\d+\.)\s+/.test(lines[index]) &&
      !(lines[index].includes('|') && index + 1 < lines.length && isTableSeparator(lines[index + 1]))
    ) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    html.push(`<p>${renderInlineMarkdown(paragraph.join(' '))}</p>`);
  }

  return html.join('\n');
}

function getRelatedLearnArticles(article, articles) {
  const bySlug = new Map(articles.map(item => [item.slug, item]));
  return article.relatedSlugs.map(slug => bySlug.get(slug)).filter(Boolean);
}

function renderLearnIndexFallback(learnIndex, articles) {
  const tracks = buildTrackNavigation(articles);
  return [
    '<main class="reading-shell reading-shell-index seo-learn-fallback">',
    '  <div class="reading-article learn-index">',
    '    <header class="reading-header">',
    `      <h1>${escapeHtml(learnIndex.title)}</h1>`,
    `      <p class="reading-summary">${escapeHtml(learnIndex.summary)}</p>`,
    '    </header>',
    ...tracks.map(track => [
      `    <section class="learn-track" id="track-${escapeHtml(track.id)}">`,
      `      <h2>${escapeHtml(track.label)}</h2>`,
      `      <p class="learn-track-description">${escapeHtml(track.description)}</p>`,
      '      <ol class="learn-track-list">',
      ...track.items.map(item => [
        '        <li class="learn-track-item">',
        `          <a class="learn-track-item-title" href="${escapeHtml(item.path)}">${escapeHtml(item.title)}</a>`,
        `          <p class="learn-track-item-summary">${escapeHtml(item.summary)}</p>`,
        `          <p class="learn-track-item-meta">${item.readingTimeMinutes} min read · ${escapeHtml(CONTENT_LEVEL_LABELS[item.level])}</p>`,
        '        </li>',
      ].join('\n')),
      '      </ol>',
      '    </section>',
    ].join('\n')),
    '  </div>',
    '</main>',
  ].join('\n');
}

function renderLearnArticleFallback(article, articles) {
  const related = getRelatedLearnArticles(article, articles);
  const { previous, next } = getTrackNeighbors(article, articles);
  const pager = [];
  if (previous) pager.push(`        <a class="reading-pager-link reading-pager-previous" rel="prev" href="${escapeHtml(previous.path)}">Previous: ${escapeHtml(previous.title)}</a>`);
  if (next) pager.push(`        <a class="reading-pager-link reading-pager-next" rel="next" href="${escapeHtml(next.path)}">Next: ${escapeHtml(next.title)}</a>`);
  // Mirror LearnArticlePage: a shell wrapping one article. The fallback emits
  // no outline column, so the shell stays single-column at every width.
  return [
    '<div class="reading-shell reading-shell-single seo-learn-fallback">',
    `  <article class="reading-article" data-article-slug="${escapeHtml(article.slug)}">`,
    `    <nav class="reading-breadcrumb" aria-label="Breadcrumb"><a href="/learn">Learn</a><span>/</span><span aria-current="page">${escapeHtml(article.title)}</span></nav>`,
    '    <header class="reading-header">',
    `      <h1>${escapeHtml(article.title)}</h1>`,
    `      <p class="reading-summary">${escapeHtml(article.summary)}</p>`,
    `      <p class="reading-meta">${escapeHtml(CONTENT_LEVEL_LABELS[article.level])} · ${article.readingTimeMinutes} min read · Last reviewed <time datetime="${escapeHtml(article.lastReviewed)}">${escapeHtml(article.lastReviewed)}</time></p>`,
    '    </header>',
    `    <div class="reading-prose">${renderMarkdown(getArticleBodyMarkdown(article))}</div>`,
    '    <footer class="reading-footer">',
    ...(pager.length ? ['      <nav class="reading-pager" aria-label="Track navigation">', ...pager, '      </nav>'] : []),
    '      <section class="reading-related"><h2>Related guides</h2><ul>',
    ...related.map(item => `        <li><a href="${escapeHtml(item.path)}">${escapeHtml(item.title)}</a></li>`),
    '      </ul></section>',
    '      <section class="reading-sources"><h2>Sources</h2><ul>',
    ...article.sourceLinks.map(source => {
      const sitePath = getSiteRelativePath(source.url);
      return sitePath
        ? `        <li><a href="${escapeHtml(sitePath)}">${escapeHtml(source.title)}</a></li>`
        : `        <li><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.title)}<span class="visually-hidden"> (opens in a new tab)</span></a></li>`;
    }),
    '      </ul></section>',
    '    </footer>',
    '  </article>',
    '</div>',
  ].join('\n');
}

function getLearnArticleStructuredData(article, learnIndex) {
  const canonicalUrl = canonicalUrlFor(article.path);
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.summary,
    mainEntityOfPage: canonicalUrl,
    url: canonicalUrl,
    dateModified: article.lastReviewed,
    articleSection: article.category,
    author: { '@type': 'Organization', name: 'mcptest.io', url: SITE_URL },
    publisher: {
      '@type': 'Organization',
      name: 'mcptest.io',
      url: SITE_URL,
      logo: { '@type': 'ImageObject', url: `${SITE_URL}/logo.png` },
    },
    image: ogImageUrl(article.path),
    citation: article.sourceLinks.map(({ url }) => url),
    isPartOf: { '@type': 'CollectionPage', name: learnIndex.title, url: `${SITE_URL}/learn` },
  };
}

/** The page view title App.tsx logs for an article (getLearnPageViewTitle, or the docs route). */
function articlePageViewTitle(article) {
  return article.path.startsWith('/docs/')
    ? `Docs: ${article.path.replace('/docs/', '').replace(/-/g, ' ')}`
    : `Learn: ${article.title}`;
}

/**
 * `options.pageHtml` is the article as LearnArticlePage renders it
 * (src/prerender/contentPages.tsx); without it a static rendering stands in.
 * `options.shell` puts the page in the app shell, mounted on first input.
 */
function renderLearnArticleHtml(indexHtml, article, articles, learnIndex = DEFAULT_LEARN_INDEX, options = {}) {
  const page = options.pageHtml || renderLearnArticleFallback(article, articles);
  return renderStaticPageHtml(indexHtml, article.path, {
    title: getArticleMetaTitle(article),
    description: getArticleMetaDescription(article),
  }, {
    type: 'article',
    feed: true,
    structuredData: getLearnArticleStructuredData(article, learnIndex),
    fallbackHtml: options.shell
      ? renderContentShell(page, {
        view: article.path.startsWith('/docs/') ? 'docs' : 'learn',
        pathname: article.path,
        pageViewTitle: articlePageViewTitle(article),
        guide: { slug: article.slug, track: article.track },
        shell: options.shell,
      })
      : page,
  });
}

/** As renderLearnArticleHtml: `options.pageHtml` is LearnIndex's markup, `options.shell` the app shell. */
function renderLearnIndexHtml(indexHtml, learnIndex, articles, options = {}) {
  const page = options.pageHtml || renderLearnIndexFallback(learnIndex, articles);
  return renderStaticPageHtml(indexHtml, options.pathname || '/learn', {
    title: `${learnIndex.title} | mcptest.io`,
    description: learnIndex.description,
  }, {
    feed: true,
    fallbackHtml: options.shell
      ? renderContentShell(page, { view: 'learn', pathname: options.pathname || '/learn', pageViewTitle: 'Learn MCP', shell: options.shell })
      : page,
  });
}

const SHELL_FALLBACK_END = '<!-- /seo-shell-fallback -->';
const SHELL_FALLBACK_PATTERN = /<div id="root">\s*<div class="[^"]*\bseo-shell-fallback\b[\s\S]*?<!-- \/seo-shell-fallback -->\s*<\/div>/;
const STRUCTURED_DATA_PATTERN = /[ \t]*<script id="server-structured-data" type="application\/ld\+json">[\s\S]*?<\/script>\n?/g;
const LANDING_FALLBACK_PATTERN = /<div id="root">\s*<section class="landing seo-landing-fallback"[\s\S]*?<\/section>\s*<\/div>/;

function renderQuickPicks(quickPicks) {
  // Each preset is a single one-click starter, including the echo fixture.
  return [
    '    <div class="landing-quick-picks">',
    `      <span class="landing-quick-picks-label" id="landing-quick-picks-label">${escapeHtml(LANDING_ALTERNATIVES_LABEL)}</span>`,
    '      <ul aria-labelledby="landing-quick-picks-label">',
    // LandingHero offers mcptest's own echo fixture first, then the catalog picks.
    [
      `        <li><button type="button" class="landing-quick-pick" data-server-id="${escapeHtml(LANDING_FIXTURE.id)}" title="${escapeHtml(LANDING_FIXTURE.url)}">`,
      `<span class="catalog-server-logo landing-quick-pick-logo" aria-hidden="true" data-catalog-server-logo="true"><img src="${escapeHtml(LANDING_FIXTURE.logoUrl)}" alt="" width="${LOGO_SIZE_PX}" height="${LOGO_SIZE_PX}" loading="lazy" decoding="async"></span>`,
      `${escapeHtml(LANDING_FIXTURE.name)}</button></li>`,
    ].join(''),
    ...quickPicks.map(server => [
      `        <li><button type="button" class="landing-quick-pick" data-server-id="${escapeHtml(server.id)}" title="${escapeHtml(getPreferredCatalogEndpoint(server).url)}">`,
      `<span class="catalog-server-logo landing-quick-pick-logo" aria-hidden="true" data-catalog-server-logo="true"><img src="${escapeHtml(server.logoUrl)}" alt="" width="${LOGO_SIZE_PX}" height="${LOGO_SIZE_PX}" loading="lazy" decoding="async"></span>`,
      `${escapeHtml(server.name)}</button></li>`,
    ].join('')),
    '      </ul>',
    '    </div>',
  ];
}

/** Static copy of src/components/LandingPreview.tsx, from the same sample object. */
function renderLandingPreview(sample = LANDING_PREVIEW_SAMPLE) {
  return [
    '  <figure class="landing-preview" aria-labelledby="landing-preview-caption">',
    `    <figcaption id="landing-preview-caption" class="landing-preview-caption"><span class="landing-preview-tag">${escapeHtml(sample.caption)}</span><span class="landing-preview-title">${escapeHtml(sample.title)}</span></figcaption>`,
    '    <div class="landing-preview-server">',
    `      <p class="landing-preview-endpoint">${escapeHtml(sample.endpoint)}</p>`,
    `      <p class="landing-preview-name">${escapeHtml(sample.serverName)} <span class="landing-preview-version">v${escapeHtml(sample.serverVersion)}</span></p>`,
    '      <ul class="landing-preview-checks" aria-label="Checks">',
    ...sample.checks.map(check => `        <li><span class="badge bg-${escapeHtml(check.status)}">${escapeHtml(check.label)}</span></li>`),
    '      </ul>',
    '    </div>',
    '    <div class="landing-preview-section">',
    `      <p class="landing-preview-heading">Capabilities · ${escapeHtml(sample.counts)}</p>`,
    '      <ul class="landing-preview-tools">',
    ...sample.tools.map(tool => `        <li><span class="landing-preview-tool">${escapeHtml(tool.name)}</span><span class="landing-preview-tool-description">${escapeHtml(tool.description)}</span></li>`),
    '      </ul>',
    '    </div>',
    ...sample.exchange.map(message => `<div class="landing-preview-section landing-preview-message"><p class="landing-preview-heading">${message.direction === 'request' ? 'Request' : 'Response'}</p><p class="landing-preview-direction">${escapeHtml(message.label)}</p><code class="landing-preview-json">${escapeHtml(message.body)}</code></div>`),
    '  </figure>',
  ].join('\n');
}

/** LandingHero's LandingText: `[label](href)` links as anchors, external ones opening in a new tab. */
function renderLandingText(value) {
  return parseLandingText(value).map(part => {
    if (!part.href) return escapeHtml(part.text);
    const external = part.href.startsWith('/') ? '' : ' target="_blank" rel="noopener noreferrer"';
    return `<a href="${escapeHtml(part.href)}"${external}>${escapeHtml(part.text)}</a>`;
  }).join('');
}

/**
 * Static copy of LandingHero: the same strings from src/content/landingCopy.ts
 * and src/content/landingFirstRun.ts in the component's own elements and
 * classes, including the connect form, quick picks and example result as
 * inert markup, so the page looks the same before React mounts and replaces
 * the root.
 */
function renderLandingFallback(catalogCount, quickPicks = [], { advancedToggle = false } = {}) {
  return [
    '<section class="landing seo-landing-fallback" aria-labelledby="landing-title">',
    '  <div class="landing-hero">',
    '  <div class="landing-intro">',
    `    <h1 id="landing-title" class="landing-title">${escapeHtml(LANDING_HEADLINE)}</h1>`,
    `    <p class="landing-lede">${escapeHtml(LANDING_LEDE)}</p>`,
    '    <div class="landing-form">',
    `      <label for="serverUrl" class="landing-field-label">${escapeHtml(LANDING_FIELD_LABEL)}</label>`,
    '      <div class="landing-connect">',
    `        <input id="serverUrl" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" class="form-control landing-connect-input" placeholder="${escapeHtml(LANDING_FIELD_PLACEHOLDER)}" value="">`,
    `        <button id="connectBtn" type="button" class="btn btn-primary landing-connect-button">${escapeHtml(LANDING_CONNECT_LABEL)}</button>`,
    '      </div>',
    '    </div>',
    // TabContent passes the connection panel as LandingHero's advancedOptions.
    ...(advancedToggle
      ? [`    <button type="button" class="landing-advanced-toggle" aria-expanded="false"><i class="bi bi-gear" aria-hidden="true"></i>${escapeHtml(LANDING_ADVANCED_LABEL)}<span class="landing-advanced-hint">⌄</span></button>`]
      : []),
    ...renderQuickPicks(quickPicks),
    '    <div class="landing-quick-picks landing-recent" data-prerendered-recent>',
    '      <span class="landing-quick-picks-label" id="landing-recent-label">Recent</span><ul aria-labelledby="landing-recent-label"></ul>',
    '    </div>',
    '    <template data-recent-chip><li class="landing-recent-item"><button type="button" class="landing-quick-pick landing-recent-connect"><i class="bi bi-clock-history landing-recent-icon" aria-hidden="true"></i><span class="landing-recent-host"></span></button><button type="button" class="landing-recent-remove"><i class="bi bi-x-lg" aria-hidden="true"></i></button></li></template>', 
    `    <ul class="landing-trust" aria-label="${escapeHtml(LANDING_TRUST_LABEL)}">`,
    ...LANDING_TRUST_POINTS.map(point => `      <li>${escapeHtml(point)}</li>`),
    '    </ul>',
    '    <div class="landing-shortcuts">',
    `      <a href="/catalog"><i class="bi bi-grid" aria-hidden="true"></i> Browse catalog (${catalogCount})</a>`,
    '      <a href="/guides"><i class="bi bi-book" aria-hidden="true"></i> Read guides</a>',
    '    </div>',
    '  </div>',
    renderLandingPreview(),
    '  </div>',
    '  <section class="landing-steps" aria-labelledby="landing-steps-title">',
    `    <h2 id="landing-steps-title" class="landing-section-title">${escapeHtml(LANDING_STEPS_TITLE)}</h2>`,
    '    <ol>',
    ...LANDING_STEPS.map(step => (
      `      <li><h3 class="landing-step-title">${escapeHtml(step.title)}</h3><p class="landing-step-description">${renderLandingText(step.description)}</p></li>`
    )),
    '    </ol>',
    '  </section>',
    `  <nav class="landing-paths" aria-label="${escapeHtml(LANDING_PATHS_LABEL)}">`,
    `    <h2 class="landing-section-title">${escapeHtml(LANDING_PATHS_LABEL)}</h2>`,
    '    <ul>',
    ...LANDING_AUDIENCE_PATHS.map(item => [
      `      <li><a href="${escapeHtml(item.to)}" class="landing-path">`,
      `<span class="landing-path-title">${escapeHtml(item.title)}</span>`,
      `<span class="landing-path-description">${escapeHtml(item.description)}</span>`,
      '<span class="landing-path-arrow" aria-hidden="true">&rarr;</span></a></li>',
    ].join('')),
    '    </ul>',
    '  </nav>',
    '  <div class="landing-coverage">',
    `    <h2 class="landing-coverage-title">${escapeHtml(LANDING_COVERAGE_TITLE)}</h2>`,
    '    <ul>',
    ...LANDING_REPORT_COVERAGE.map(item => (
      `      <li><i class="bi bi-check2" aria-hidden="true"></i>${escapeHtml(item)}</li>`
    )),
    '    </ul>',
    '  </div>',
    '  <p class="landing-catalog">',
    `    <a href="/catalog">${escapeHtml(LANDING_CATALOG_LINK_PREFIX)} ${catalogCount} ${escapeHtml(LANDING_CATALOG_LINK_SUFFIX)} <span aria-hidden="true">&rarr;</span></a>`,
    '  </p>',
    '  <p class="landing-catalog landing-test-servers">',
    `    <a href="${escapeHtml(LANDING_TEST_SERVERS_PATH)}">${escapeHtml(LANDING_TEST_SERVERS_LINK)} <span aria-hidden="true">&rarr;</span></a>`,
    '  </p>',
    '  <section class="landing-faq" aria-labelledby="landing-faq-title">',
    `    <h2 id="landing-faq-title" class="landing-section-title">${escapeHtml(LANDING_FAQ_TITLE)}</h2>`,
    ...LANDING_FAQ.map(item => (
      `    <div class="landing-faq-item"><h3 class="landing-faq-question">${escapeHtml(item.question)}</h3><p class="landing-faq-answer">${renderLandingText(item.answer)}</p></div>`
    )),
    '  </section>',
    '</section>',
  ].join('\n');
}

/**
 * Header as src/components/Header.tsx renders it while auth is loading. The
 * theme toggle carries both icons; the inline style shows the one matching
 * the data-theme that public/theme-init.js set before this paints.
 */
function renderHeaderFallback({ authEnabled }) {
  return [
    '<header class="app-header">',
    '  <div class="app-header-brand">',
    '    <button type="button" class="mobile-menu-toggle d-md-none position-relative" aria-label="Toggle navigation menu" aria-expanded="false" aria-controls="mobile-sidebar"><span class="hamburger"></span></button>',
    '    <a href="/" class="app-logo" aria-label="mcptest.io home"><img src="/logo-96.png" alt="MCP Logo" width="40" height="40"></a>',
    '    <a href="/" class="app-brand-copy">',
    '      <span class="app-brand-title">mcptest.io</span>',
    `      <p class="app-brand-subtitle d-none d-md-block">${escapeHtml(HEADER_COPY.descriptor)}</p>`,
    '    </a>',
    '  </div>',
    '  <div class="app-header-actions d-none d-md-flex">',
    '    <button type="button" class="btn btn-outline-secondary app-theme-toggle" aria-label="Toggle color theme">'
      + '<i class="theme-toggle-icon bi bi-moon-stars-fill" aria-hidden="true"></i><i class="theme-toggle-icon bi bi-sun-fill" aria-hidden="true"></i></button>',
    // Header.tsx holds the sign-in control's space while auth resolves.
    ...(authEnabled
      ? [`    <div class="app-auth app-auth-placeholder" aria-busy="true"><button type="button" class="btn btn-sm app-signin-btn" tabindex="-1" disabled><i class="bi bi-google" aria-hidden="true"></i>${escapeHtml(HEADER_COPY.signIn)}</button></div>`]
      : []),
    '  </div>',
    '</header>',
  ].join('\n');
}

/** Desktop app/hub navigation, matching SideNav before hydration. */
function renderSideNavFallback({ view = 'playground' }) {
  const idSuffix = 'desktop';
  const sidenavLink = (item, className, extra = '') => (
    `<a href="${escapeHtml(item.path)}" class="${className}"${extra}><i class="bi ${escapeHtml(item.icon)} sidenav-icon" aria-hidden="true"></i><span class="sidenav-label">${escapeHtml(item.label)}</span></a>`
  );
  // SideNav's renderLink: the description is a sibling of the link, named by aria-describedby.
  const groupLink = (item, extraItemClass = '') => {
    const active = isNavigationItemActive(item, view);
    const descriptionId = navigationDescriptionId(item, idSuffix);
    const title = navigationTooltip(item, false);
    const className = `nav-link sidenav-link${item === PLAYGROUND_NAVIGATION ? ' sidenav-link--primary' : ''}${active ? ' active' : ''}`;
    const extra = `${active ? ' aria-current="page"' : ''}${item.description ? ` aria-describedby="${escapeHtml(descriptionId)}"` : ''}${title ? ` title="${escapeHtml(title)}"` : ''}`;
    return [
      `      <li class="nav-item${extraItemClass ? ` ${extraItemClass}` : ''}">${sidenavLink(item, className, extra)}`,
      item.description ? `<span id="${escapeHtml(descriptionId)}" class="visually-hidden">${escapeHtml(item.description)}</span>` : '',
      '</li>',
    ].join('');
  };
  return [
    `<nav id="app-sidenav-${idSuffix}" class="app-sidenav d-flex flex-column flex-grow-1" aria-label="Main">`,
    ...NAVIGATION_GROUPS.flatMap(group => [
      `  <section class="sidenav-group sidenav-group--${group.id}" aria-labelledby="sidenav-${group.id}-heading-${idSuffix}">`,
      `    <h2 id="sidenav-${group.id}-heading-${idSuffix}" class="${group.labelHidden ? 'visually-hidden' : 'sidenav-section-label'}">${escapeHtml(group.label)}</h2>`,
      '    <ul class="sidenav-list">',
      ...group.items.map(item => groupLink(item, item === DASHBOARDS_NAVIGATION ? 'sidenav-dashboards' : '')),
      '    </ul>',
      '  </section>',
    ]),
    '<section class="sidenav-group" aria-labelledby="sidenav-learn-heading-desktop"><h2 id="sidenav-learn-heading-desktop" class="sidenav-section-label">Learn</h2><a href="/guides" class="nav-link sidenav-link" title="Guides"><i class="bi bi-book sidenav-icon" aria-hidden="true"></i><span class="sidenav-label">Guides</span></a></section>',
    '</nav>',
  ].join('\n');
}

/**
 * App.tsx's frame around a view, as it renders for a first-time visitor:
 * header, desktop sidebar and the main panel holding `content` (the active
 * view's panel content). The mobile drawer is omitted; it is off-screen until
 * opened. `attributes` go on the shell element (src/staticPage reads them).
 */
function renderSiteFooter({ servicePage = false } = {}) {
  const columns = [
    ...FOOTER_COLUMNS.map(column => ({ title: column.title, links: column.links.map(([label, href]) => ({ label, href })) })),
    ...getFooterLinkColumns({ servicePage }),
  ];
  const linkColumns = columns.map(column => `<section><h2>${escapeHtml(column.title)}</h2><ul>${column.links.map(link => `<li><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></li>`).join('')}</ul></section>`).join('');
  return `<footer class="site-footer" aria-label="Site resources"><div class="site-link-columns">${linkColumns}</div><div class="site-footer-meta"><nav aria-label="Project and legal links">${LEGAL_NAVIGATION.map(link => `<a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>`).join('')}</nav><small>© ${new Date().getFullYear()} Unchained Development OÜ</small></div></footer>`;
}

function renderAppShell({
  content,
  view = 'playground',
  pathname = '/',
  panelStyle = 'min-height: 100%;',
  attributes = {},
  learnTracks = [],
  authEnabled = false,
  servicePage = false,
  versionInfo = VERSION_INFO,
  year = new Date().getFullYear(),
}) {
  const attributeHtml = Object.entries(attributes)
    .filter(([, value]) => value !== undefined && value !== null && value !== false)
    .map(([name, value]) => (value === true ? ` ${name}` : ` ${name}="${escapeHtml(value)}"`))
    .join('');
  return [
    `<div class="app-shell container-fluid p-0 seo-shell-fallback${pathname === '/' ? ' app-shell--home' : ''}"${attributeHtml}>`,
    '<style>',
    ":root[data-theme='dark'] .seo-shell-fallback .theme-toggle-icon.bi-moon-stars-fill,",
    ":root:not([data-theme='dark']) .seo-shell-fallback .theme-toggle-icon.bi-sun-fill { display: none; }",
    '</style>',
    renderHeaderFallback({ authEnabled }),
    '<main class="app-workspace flex-grow-1 d-flex overflow-hidden" role="main">',
    '<div class="desktop-sidebar col-auto p-2 d-flex flex-column">',
    renderSideNavFallback({ learnTracks, versionInfo, year, view, pathname }),
    '</div>',
    '<div class="main-content col p-3 position-relative" tabindex="-1">',
    panelStyle ? `<div class="view-panel" style="${escapeHtml(panelStyle)}">` : '<div class="view-panel">',
    content,
    '</div>',
    ['playground', 'catalog', 'server-profile', 'docs', 'learn', 'keyword-landing', 'mcp-test-servers', 'mcp-test-client', 'service-page', 'oauth-check', 'discovery', 'breaking-changes'].includes(view) ? renderSiteFooter({ servicePage }) : '',
    '</div>',
    '</main>',
    '</div>',
    SHELL_FALLBACK_END,
  ].join('\n');
}

// Match the disconnected workspace's layout using the same classes and
// onboarding layout. theme-init fills saved tabs and endpoints before paint.
function renderReturningWorkspace() {
  return [
    '<div class="seo-returning-workspace">',
    '<div class="card connection-console">',
    '<div class="card-header d-flex justify-content-between align-items-center"><div class="connection-heading"><div class="connection-title-row"><h2 class="mb-0 returning-heading-skeleton" aria-hidden="true">Connect a remote endpoint</h2><span class="badge bg-secondary returning-status-skeleton" aria-hidden="true">Disconnected</span></div></div></div>',
    '<div class="card-body"><div class="mb-3"><label class="form-label">MCP endpoint URL</label><div class="input-group"><input id="returning-server-url" aria-label="Saved endpoint URL" class="form-control" placeholder="https://mcp.context7.com/mcp" readonly><button class="btn btn-primary" disabled>Connect</button></div><details class="connection-advanced"><summary><i class="bi bi-gear me-2" aria-hidden="true"></i>Advanced options<span class="connection-route-hint">Checking connection preferences…</span></summary></details></div></div>',
    '</div>',
    '<div class="playground-layout flex-grow-1 playground-idle"><div class="w-100 idle-onboarding-layout">',
    '<div class="row g-3"><div class="col-12" data-workspace-recent><div class="card mb-3 recent-servers-panel"><div class="card-header"><h6 class="mb-0">Recent Connections</h6></div><ul class="list-group list-group-flush"></ul></div></div><div class="col-12" data-workspace-suggested>',
    '<div class="card mb-3 suggested-servers-panel"><div class="card-header"><div><h2 class="mb-0">Suggested servers</h2></div></div><div class="card-body p-3"><small class="text-muted d-block mb-3">Choose a public server to connect without signing in.</small><ul class="suggested-server-grid">',
    `<li class="suggested-server-row" data-server-id="${escapeHtml(LANDING_FIXTURE.id)}"><button type="button" class="suggested-server-action" disabled><span class="catalog-server-logo suggested-server-logo"><img src="${escapeHtml(LANDING_FIXTURE.logoUrl)}" alt="" width="40" height="40"></span><div class="suggested-server-copy"><div class="suggested-server-title-row"><strong>${escapeHtml(LANDING_FIXTURE.name)}</strong><span class="suggested-example-label">Try first</span><span aria-hidden="true">→</span></div><p>${escapeHtml(LANDING_FIXTURE.description)}</p><small>${escapeHtml(LANDING_FIXTURE.url)}</small></div></button></li>`,
    ...mergeCatalogServers(
      JSON.parse(fs.readFileSync(catalogPath, 'utf8')),
      JSON.parse(fs.readFileSync(validationPath, 'utf8'))
    ).filter(server =>
      server.tags.includes('suggested') && server.status !== 'offline' && server.authType === 'none'
      && server.browserAccess === 'direct' && server.browserUrl
    ).slice(0, 4).map(server => {
      const endpoint = getPreferredCatalogEndpoint(server).url;
      return `<li class="suggested-server-row"><button type="button" class="suggested-server-action"><span class="catalog-server-logo suggested-server-logo"><img src="${escapeHtml(server.logoUrl)}" alt="" width="40" height="40"></span><div class="suggested-server-copy"><div class="suggested-server-title-row"><strong>${escapeHtml(server.name)}</strong><span aria-hidden="true">↗</span></div><p>${escapeHtml(server.description)}</p><small title="${escapeHtml(endpoint)}">${escapeHtml(endpoint)}</small></div></button></li>`;
    }),
    '</ul></div><div class="card-footer text-center p-2"><a href="/catalog" class="btn btn-sm btn-link p-0" style="text-decoration:none">Browse the full server catalog &rarr;</a></div></div>',
    '</div></div>',
    '<section class="awaiting-connection-panel"><div class="awaiting-connection-empty"><span class="awaiting-connection-icon" aria-hidden="true"><i class="bi bi-terminal"></i></span><div><h2>Awaiting connection</h2><p>Connect a server and its capabilities, requests, and output will appear here.</p><ul class="workspace-areas" aria-label="Workspace sections"><li>Server capabilities</li><li>Inspector</li><li>Connection logs</li></ul></div></div></section>',
    '</div></div></div>',
  ].join('\n');
}

/**
 * The full first frame of the home page: header, sidebar, playground tab
 * strip and landing, in the elements and classes App.tsx renders for a
 * first-time visitor. React replaces it in one commit when it mounts.
 */
function renderShellFallback({
  catalogCount,
  quickPicks = [],
  ...shellOptions
}) {
  const [tab] = createDefaultTabs();
  return renderAppShell({ ...shellOptions, attributes: {
    'data-deferred-mount': true,
    'data-page-view-title': 'Playground',
  }, content: [
    '<div class="d-flex flex-column">',
    // Shown only for a returning workspace (LandingHero.css); a first visit has no tab strip.
    '<div class="playground-tabs-wrapper" data-returning-tabs>',
    '<div class="playground-tab-strip">',
    '<div class="nav nav-tabs playground-tabs" role="tablist">',
    '<div class="nav-item position-relative" role="presentation">'
      + `<button type="button" class="nav-link active active-tab-override" role="tab" aria-selected="true" title="${escapeHtml(tab.title)}">`
      + '<span class="me-2 playground-tab-status" style="width: 8px; height: 8px; border-radius: 50%; background-color: #6c757d; display: inline-block;"></span>'
      + `<span class="playground-tab-label">${escapeHtml(tab.title)}</span></button></div>`,
    '</div>',
    `<button type="button" class="nav-link playground-tab-new" aria-label="${escapeHtml(NEW_TAB_LABEL)}" title="${escapeHtml(NEW_TAB_TOOLTIP)}"><span aria-hidden="true">+</span> New</button>`,
    '</div>',
    '</div>',
    '<div class="flex-grow-1 position-relative">',
    '<div class="tab-content-panel" style="height: 100%; position: static; top: 0; left: 0; right: 0; bottom: 0; display: flex; flex-direction: column;">',
    renderLandingFallback(catalogCount, quickPicks, { advancedToggle: true }),
    renderReturningWorkspace(),
    '</div>',
    '</div>',
    '</div>',
  ].join('\n') });
}

/**
 * A prerendered content page in the app shell. These pages are complete
 * without React, so src/main.tsx mounts the app on the first input rather
 * than at load (issue #405); the attributes carry what the static page
 * reports to analytics in the meantime.
 */
function renderContentShell(content, { view, pathname, pageViewTitle, guide, shell }) {
  return renderAppShell({
    ...shell,
    content,
    view,
    pathname,
    // App.tsx: content views fill at least the panel; the server profile panel is the panel.
    panelStyle: 'min-height: 100%;',
    attributes: {
      'data-deferred-mount': true,
      'data-page-view-title': pageViewTitle,
      'data-guide-slug': guide?.slug,
      'data-guide-track': guide?.track,
    },
  });
}

/**
 * dist/index.html is both the home page and the shell every other page is
 * rendered from. Running the generator twice must not copy the home page's
 * fallback into other pages, so a previous run's fallback is removed first.
 */
function stripLandingFallback(indexHtml) {
  const html = restoreStylesheetLinks(indexHtml)
    .replace(APP_PRELOAD_PATTERN, '')
    .replace(SHELL_FALLBACK_PATTERN, '<div id="root"></div>')
    .replace(LANDING_FALLBACK_PATTERN, '<div id="root"></div>')
    // The home page's FAQPage JSON-LD belongs to the home page only.
    .replace(STRUCTURED_DATA_PATTERN, '');
  if (!html.includes('<div id="root"></div>')) {
    throw new Error('dist/index.html has no empty <div id="root"></div>; rebuild with Vite before generating SEO pages.');
  }
  return html;
}

function renderHomeHtml(indexHtml, homeMetadata, catalogCount, shellOptions = {}) {
  return renderStaticPageHtml(indexHtml, '/', homeMetadata, {
    structuredData: getLandingFaqStructuredData(),
    fallbackHtml: renderShellFallback({ catalogCount, ...shellOptions }),
  });
}

/**
 * Fonts the first frame paints with: Inter's latin subset for the text, and
 * the icon font, which is `font-display: block` and moves the sidebar labels
 * when it arrives.
 */
const FIRST_FRAME_FONTS = [
  { label: 'Inter latin', pattern: /^\/assets\/inter-latin-wght-normal-[\w-]+\.woff2(?:\?[\w=&-]*)?$/ },
  { label: 'Bootstrap Icons', pattern: /^\/assets\/bootstrap-icons-[\w-]+\.woff2(?:\?[\w=&-]*)?$/ },
];
const FONT_PRELOAD_PATTERN = /<link rel="preload" href="[^"]*" as="font"[^>]*>\n\s*/g;

/**
 * Font URLs exactly as the production stylesheets request them (hash and
 * query included), so the preload and the @font-face fetch share one request.
 */
function findFirstFrameFontAssets(assetsDirectory) {
  const stylesheets = fs.existsSync(assetsDirectory)
    ? fs.readdirSync(assetsDirectory).filter(name => name.endsWith('.css'))
    : [];
  const urls = new Set(stylesheets.flatMap(name => Array.from(
    fs.readFileSync(path.join(assetsDirectory, name), 'utf8').matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g),
    match => match[1]
  )));
  return FIRST_FRAME_FONTS.map(({ label, pattern }) => {
    const matches = [...urls].filter(url => pattern.test(url));
    if (matches.length !== 1) {
      throw new Error(`Expected one ${label} woff2 referenced from ${assetsDirectory}/*.css, found ${matches.length ? matches.join(', ') : 'none'}.`);
    }
    return matches[0];
  });
}

/**
 * Preloads the first frame's fonts so text paints in Inter rather than
 * swapping in after a fallback-font frame. Placed before the scripts and
 * stylesheets so the requests start as soon as the head is parsed;
 * idempotent across reruns.
 */
function addFontPreloads(indexHtml, fontHrefs) {
  const html = indexHtml.replace(FONT_PRELOAD_PATTERN, '');
  const tags = fontHrefs.map(href => (
    `<link rel="preload" href="${escapeHtml(href)}" as="font" type="font/woff2" crossorigin />\n    `
  )).join('');
  const anchor = html.search(/<script type="module"|<link rel="stylesheet"/);
  if (anchor === -1) return html.replace('</head>', `    ${tags}</head>`);
  return `${html.slice(0, anchor)}${tags}${html.slice(anchor)}`;
}

/** The module src/main.tsx imports to mount the app. */
const APP_MODULE = 'src/bootstrapApp.tsx';
const APP_CHUNK_NAME = 'bootstrapApp';
const APP_PRELOAD_PATTERN = /<link rel="modulepreload" crossorigin href="[^"]*" data-app-preload>\n\s*/g;

/** Chunk files reachable from a manifest entry through static imports (scripts/bundle/route-graph.mjs). */
function staticImportClosure(manifest, key) {
  const byFile = new Map(Object.values(manifest).map(chunk => [chunk.file, chunk]));
  const seen = new Set();
  const queue = [manifest[key]];
  while (queue.length) {
    const chunk = queue.shift();
    if (!chunk || seen.has(chunk.file)) continue;
    seen.add(chunk.file);
    for (const name of chunk.imports || []) queue.push(manifest[name] || byFile.get(name));
  }
  return [...seen];
}

/**
 * The app chunk and what it imports statically, minus what the entry already
 * loads: the modules every page that mounts at load fetches right after the
 * entry. Preloading them saves that round trip.
 */
function findAppPreloadHrefs(manifest) {
  // Rollup keys a dynamic entry that shares modules by its chunk, not its source path.
  const appKey = (manifest['index.html']?.dynamicImports || [])
    .find(key => manifest[key]?.src === APP_MODULE || manifest[key]?.name === APP_CHUNK_NAME);
  if (!appKey) throw new Error(`${APP_MODULE} is not a dynamic import of the entry in the build manifest.`);
  const entry = new Set(staticImportClosure(manifest, 'index.html'));
  return staticImportClosure(manifest, appKey).filter(file => !entry.has(file)).map(file => `/${file}`);
}

/**
 * Adds the app preloads after the entry script, except on pages that mount
 * on first input (those must not spend a slow connection on the app).
 * Idempotent across reruns.
 */
function addAppPreloads(html, hrefs) {
  const clean = html.replace(APP_PRELOAD_PATTERN, '');
  if (clean.includes(' data-deferred-mount') || !hrefs.length) return clean;
  const script = clean.indexOf('<script type="module"');
  if (script === -1) return clean;
  const anchor = clean.indexOf('</script>', script) + '</script>'.length;
  const tags = hrefs.map(href => `\n    <link rel="modulepreload" crossorigin href="${escapeHtml(href)}" data-app-preload>`).join('');
  return `${clean.slice(0, anchor)}${tags}${clean.slice(anchor)}`;
}

/**
 * State scripts set before the full stylesheet has surely applied: classes on
 * <body> or the sidebar (src/staticPage), and theme/returning-visitor attributes
 * on <html> (public/theme-init.js), outside the page body the CSS is matched against.
 */
const RUNTIME_STATE_CLASSES = ['menu-open', 'sidenav-collapsed', 'app-sidenav--collapsed'];
const RUNTIME_STATE_ATTRIBUTES = ['data-theme', 'data-returning-visitor', 'data-scrolled'];

function listHtmlFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return listHtmlFiles(entryPath);
    return entry.name.endsWith('.html') ? [entryPath] : [];
  });
}

/**
 * Last pass over every app page in dist/: inline its critical CSS and load
 * the stylesheet without blocking (scripts/critical-css.js), and preload the
 * app where it mounts at load.
 */
function finalizeHtmlPages() {
  const manifest = JSON.parse(fs.readFileSync(path.join(distRoot, '.vite', 'manifest.json'), 'utf8'));
  const appPreloads = findAppPreloadHrefs(manifest);
  const catalogSearch = manifest['src/staticPage/catalogSearch.ts'].file;
  const stylesheets = new Map();
  const readStylesheet = (href) => {
    const file = href.split(/[?#]/)[0].replace(/^\//, '');
    if (!stylesheets.has(file)) stylesheets.set(file, fs.readFileSync(path.join(distRoot, file), 'utf8'));
    return stylesheets.get(file);
  };
  let pages = 0;
  for (const file of listHtmlFiles(distRoot)) {
    const html = fs.readFileSync(file, 'utf8');
    if (!html.includes('<div id="root"')) continue;
    const isCatalog = file === path.join(distRoot, 'catalog.html');
    const hasAssistant = html.includes(`name="${SITE_ASSISTANT_META_NAME}"`);
    const withSearchPreload = isCatalog
      ? html.replace(/\s*<link[^>]* data-catalog-search-preload>/g, '')
        .replace('</head>', `  <link rel="modulepreload" crossorigin href="/${escapeHtml(catalogSearch)}" data-catalog-search-preload>\n</head>`)
      : html;
    const next = inlineCriticalCss(addAppPreloads(withSearchPreload, appPreloads), readStylesheet, {
      // The idle launcher can render before the full stylesheet applies.
      extraClasses: hasAssistant
        ? [...RUNTIME_STATE_CLASSES, 'site-assistant-launcher', 'site-assistant-launcher-icon']
        : RUNTIME_STATE_CLASSES,
      extraAttributes: hasAssistant ? [...RUNTIME_STATE_ATTRIBUTES, 'hidden', 'data-state'] : RUNTIME_STATE_ATTRIBUTES,
      // The inline rules cover the catalog fallback. Applying the full CSS
      // before mount makes the browser restyle hundreds of static rows.
      deferStylesheetUntilMount: isCatalog,
    });
    if (next !== html) fs.writeFileSync(file, next, 'utf8');
    pages += 1;
  }
  return pages;
}

/** Twice LOGO_SIZE_PX and a bit: sharp on high-density screens. */
const SERVED_LOGO_PX = 96;

/**
 * Catalog logos are 128-512px PNG or SVG sources (validate-catalog-assets.js)
 * shown at 40px or less; the built site serves the PNGs at SERVED_LOGO_PX.
 */
function writeServedLogos() {
  const directory = path.join(distRoot, 'server-logos');
  if (!fs.existsSync(directory)) return 0;
  let resized = 0;
  for (const name of fs.readdirSync(directory).filter(file => file.endsWith('.png'))) {
    const file = path.join(directory, name);
    const smaller = downscalePng(fs.readFileSync(file), SERVED_LOGO_PX);
    if (smaller) {
      fs.writeFileSync(file, smaller);
      resized += 1;
    }
  }
  return resized;
}

/** Reads a VITE_ build flag the way Vite does: process env first, then .env files. */
function readBuildEnv(name, mode = 'production') {
  if (process.env[name] !== undefined) return process.env[name];
  for (const file of [`.env.${mode}.local`, '.env.local', `.env.${mode}`, '.env']) {
    const envPath = path.join(projectRoot, file);
    if (!fs.existsSync(envPath)) continue;
    const match = fs.readFileSync(envPath, 'utf8').match(new RegExp(`^\\s*${name}\\s*=\\s*["']?([^"'\\r\\n#]*)`, 'm'));
    if (match) return match[1].trim();
  }
  return undefined;
}

/** The service page config from the build env, read like Vite reads it. */
function readServicePageConfig(mode = 'production') {
  return resolveServicePageConfig({
    VITE_SERVICE_PAGE_ENABLED: readBuildEnv('VITE_SERVICE_PAGE_ENABLED', mode),
    VITE_SERVICE_API: readBuildEnv('VITE_SERVICE_API', mode),
    VITE_SOLV_ENDPOINT: readBuildEnv('VITE_SOLV_ENDPOINT', mode),
    VITE_SOLV_QUOTE_ASSISTANT_KEY: readBuildEnv('VITE_SOLV_QUOTE_ASSISTANT_KEY', mode),
  });
}

function renderCatalogHtml(indexHtml, catalogMetadata, { servers = [], shell = {} } = {}) {
  return renderStaticPageHtml(indexHtml, '/catalog', catalogMetadata, {
    structuredData: {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      numberOfItems: servers.length,
      itemListElement: orderByRelevance(servers).map((server, index) => ({
        '@type': 'ListItem', position: index + 1, name: server.name,
        url: canonicalUrlFor(serverPath(server.id)),
      })),
    },
    fallbackHtml: renderContentShell(renderCatalogFallback({
      servers, summaries: summarizeCatalogCategories(servers),
    }), { view: 'catalog', pathname: '/catalog', pageViewTitle: catalogMetadata.title, shell }),
  });
}

/**
 * The discovery checker's first screen as DiscoveryCheckerView renders it
 * with no domain entered (copy from src/content/discoveryCopy.ts). The form is
 * inert until the app mounts, which it does at load: this is an app route.
 */
function renderDiscoveryFallback({ proxyConfigured = false } = {}) {
  return [
    '<div class="discovery-checker">',
    '<header class="discovery-header">',
    `<h1>${escapeHtml(DISCOVERY_COPY.heading)}</h1>`,
    `<p>${escapeHtml(DISCOVERY_COPY.lede)}</p>`,
    '</header>',
    '<form class="discovery-form" novalidate="">',
    `<label for="discovery-domain" class="form-label">${escapeHtml(DISCOVERY_COPY.inputLabel)}</label>`,
    '<div class="discovery-form-row">',
    `<input id="discovery-domain" type="text" inputmode="url" autocomplete="url" spellcheck="false" class="form-control" placeholder="${escapeHtml(DISCOVERY_COPY.placeholder)}" maxlength="253" aria-invalid="false" aria-describedby="discovery-domain-hint" value="">`,
    `<button type="submit" class="btn btn-primary" disabled="">${escapeHtml(DISCOVERY_COPY.submit)}</button>`,
    '</div>',
    `<p id="discovery-domain-hint" class="discovery-hint">${escapeHtml(DISCOVERY_COPY.hint)}${proxyConfigured ? '' : escapeHtml(DISCOVERY_COPY.noProxyHint)}</p>`,
    '</form>',
    `<p class="discovery-hint discovery-guide-link">${escapeHtml(DISCOVERY_COPY.guidePrompt)}<a href="${escapeHtml(DISCOVERY_GUIDE_PATH)}">${escapeHtml(DISCOVERY_COPY.guideLink)}</a>.</p>`,
    '</div>',
  ].join('\n');
}

/** Prerendered /tools/discovery: metadata, WebApplication JSON-LD and the app shell around the empty form. */
function renderDiscoveryHtml(indexHtml, discoveryMetadata, { shell = {}, proxyConfigured = false } = {}) {
  return renderStaticPageHtml(indexHtml, DISCOVERY_CHECKER_PATH, discoveryMetadata, {
    structuredData: {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: DISCOVERY_COPY.heading,
      url: canonicalUrlFor(DISCOVERY_CHECKER_PATH),
      description: discoveryMetadata.description,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Any',
      browserRequirements: 'Requires JavaScript.',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    },
    fallbackHtml: renderAppShell({
      ...shell,
      content: renderDiscoveryFallback({ proxyConfigured }),
      view: 'discovery',
      pathname: DISCOVERY_CHECKER_PATH,
      panelStyle: '',
    }),
  });
}

/** tools/discovery.html, served for /tools/discovery without a trailing slash, like catalog.html. */
function writeDiscoveryPage(indexHtml, discoveryMetadata, options) {
  fs.mkdirSync(path.join(distRoot, 'tools'), { recursive: true });
  fs.writeFileSync(`${distPathFor(DISCOVERY_CHECKER_PATH)}.html`, renderDiscoveryHtml(indexHtml, discoveryMetadata, options), 'utf8');
}

/**
 * A keyword landing page (src/content/keywordLandingPages.ts): its metadata,
 * the FAQPage JSON-LD of its visible FAQ, and the app shell around
 * KeywordLandingView as src/prerender/contentPages.tsx renders it. This is an
 * app route, like the discovery checker: the app mounts over it at load.
 */
function renderKeywordLandingHtml(indexHtml, page, { shell = {}, pageHtml }) {
  if (!pageHtml) throw new Error(`The app has no keyword landing page at ${page.path}.`);
  return renderStaticPageHtml(indexHtml, page.path, { title: page.title, description: page.description }, {
    structuredData: getKeywordLandingFaqStructuredData(page),
    fallbackHtml: renderAppShell({
      ...shell,
      content: pageHtml,
      view: 'keyword-landing',
      pathname: page.path,
      panelStyle: '',
    }),
  });
}

/** `<slug>/index.html` for each keyword landing page, as the issue's routes are directory pages like /docs/<slug>. */
function writeKeywordLandingPages(indexHtml, { shell, prerender }) {
  for (const page of KEYWORD_LANDING_PAGES) {
    const outputDirectory = distPathFor(page.path);
    fs.mkdirSync(outputDirectory, { recursive: true });
    fs.writeFileSync(
      path.join(outputDirectory, 'index.html'),
      renderKeywordLandingHtml(indexHtml, page, { shell, pageHtml: prerender.renderKeywordLandingPage(page.path) }),
      'utf8'
    );
  }
}

/** Prerendered `/catalog/<slug>`: metadata, CollectionPage JSON-LD and the static category body. */
function renderCategoryHtml(indexHtml, summary, { summaries, servers, articles, shell = {} }) {
  const seo = getCatalogCategorySeo(summary);
  return renderStaticPageHtml(indexHtml, summary.path, seo, {
    structuredData: seo.structuredData,
    fallbackHtml: renderContentShell(renderCategoryFallback({ summary, summaries, servers, articles }), {
      view: 'catalog', pathname: summary.path, pageViewTitle: 'Server Catalog', shell,
    }),
  });
}

/** Title without the trailing `| mcptest.io` suffix, for image cards. */
function stripSiteSuffix(title) {
  return title.replace(/\s*\|\s*mcptest\.io$/i, '');
}

/** One Open Graph card per prerendered page. */
function buildOgCards({ servers, articles, pageMetadata, servicePage = false }) {
  const categoryCards = summarizeCatalogCategories(servers).map(summary => ({
    pagePath: summary.path,
    eyebrow: 'Server catalog',
    title: `${summary.category} MCP servers`,
    summary: getCatalogCategorySeo(summary).description,
  }));
  const cards = [
    { pagePath: '/', title: LANDING_HEADLINE, summary: LANDING_LEDE },
    ...KEYWORD_LANDING_PAGES.map(page => ({
      pagePath: page.path,
      eyebrow: page.eyebrow,
      title: page.h1,
      summary: page.description,
    })),
    {
      pagePath: '/catalog',
      eyebrow: 'Server catalog',
      title: stripSiteSuffix(pageMetadata.catalog.title),
      summary: `${servers.length} public remote MCP servers. ${pageMetadata.catalog.description}`,
    },
    ...categoryCards,
    {
      pagePath: DISCOVERY_CHECKER_PATH,
      eyebrow: 'Free tool',
      title: DISCOVERY_COPY.heading,
      summary: DISCOVERY_COPY.cardSummary,
    },
    { pagePath: CI_PATH, eyebrow: 'GitHub Actions', title: CI_TITLE, summary: CI_DESCRIPTION },
    { pagePath: MCP_TEST_SERVERS_PATH, eyebrow: 'Free test servers', title: MCP_TEST_SERVERS_COPY.heading, summary: pageMetadata.mcpTestServers.description },
    { pagePath: MCP_TEST_CLIENT_PATH, eyebrow: 'Client checklist', title: MCP_TEST_CLIENT_COPY.heading, summary: pageMetadata.mcpTestClient.description },
    ...(servicePage ? [{ pagePath: SERVICE_PAGE_PATH, eyebrow: 'Service', title: SERVICE_PAGE_COPY.heading, summary: pageMetadata.serviceDevelopment.description }] : []),
    { pagePath: '/learn', eyebrow: 'Guides', title: pageMetadata.learn.title, summary: pageMetadata.learn.description },
    { pagePath: '/guides', eyebrow: 'Guides', title: pageMetadata.learn.title, summary: pageMetadata.learn.description },
    ...Object.entries(pageMetadata.tools || {}).map(([slug, metadata]) => ({
      pagePath: `/tools/${slug}`,
      eyebrow: 'Free tool',
      title: stripSiteSuffix(metadata.title),
      summary: metadata.description,
    })),
    ...Object.entries(pageMetadata.docs).map(([slug, metadata]) => ({
      pagePath: `/docs/${slug}`,
      title: stripSiteSuffix(metadata.title),
      summary: metadata.description,
    })),
    ...articles.map(article => ({
      pagePath: article.path,
      eyebrow: `Guide · ${getTrack(article.track)?.label || article.category}`,
      title: article.title,
      summary: article.summary,
    })),
    ...servers.map(server => ({
      pagePath: serverPath(server.id),
      eyebrow: `MCP server · ${server.category}`,
      title: server.name,
      summary: server.description,
      ...(isLocalServerLogo(server.logoUrl)
        ? { logoFile: path.join(publicRoot, ...server.logoUrl.split('/').filter(Boolean)) }
        : { initials: serverInitials(server.name) }),
    })),
  ];
  for (const card of cards) {
    if (card.logoFile && !card.logoFile.startsWith(publicRoot + path.sep)) {
      throw new Error(`Server logo resolves outside public/: ${card.logoFile}`);
    }
  }
  return cards;
}

function writeServerPages(indexHtml, servers, shell) {
  for (const server of servers) {
    const outputDirectory = path.join(distRoot, 'servers', server.id);
    fs.mkdirSync(outputDirectory, { recursive: true });
    fs.writeFileSync(
      path.join(outputDirectory, 'index.html'),
      renderServerHtml(indexHtml, server, { shell }),
      'utf8'
    );
  }
}

function writeServerProfileAliases(servers) {
  const profilePaths = new Set(servers.map(server => serverPath(server.id)));
  for (const [alias, target] of SERVER_PROFILE_ALIASES) {
    if (profilePaths.has(alias) || !profilePaths.has(target)) {
      throw new Error(`Invalid server profile alias: ${alias} -> ${target}`);
    }
    const directory = distPathFor(alias);
    fs.mkdirSync(directory, { recursive: true });
    fs.copyFileSync(path.join(distPathFor(target), 'index.html'), path.join(directory, 'index.html'));
  }
}

/** `/catalog/<slug>` as catalog/<slug>.html, served without a trailing slash like catalog.html. */
function writeCategoryPages(indexHtml, servers, articles, shell) {
  const summaries = summarizeCatalogCategories(servers);
  fs.mkdirSync(path.join(distRoot, 'catalog'), { recursive: true });
  for (const summary of summaries) {
    fs.writeFileSync(
      `${distPathFor(summary.path)}.html`,
      renderCategoryHtml(indexHtml, summary, { summaries, servers, articles, shell }),
      'utf8'
    );
  }
  return summaries.length;
}

/** Documentation pages keep their metadata in pageMetadata.json. */
function writeStaticPages(indexHtml, docsMetadata, { shell, prerender }) {
  for (const [slug, metadata] of Object.entries(docsMetadata)) {
    const pathname = `/docs/${slug}`;
    const outputDirectory = path.join(distRoot, 'docs', slug);
    const fallbackHtml = slug === 'privacy-policy'
      ? renderContentShell(prerender.renderPrivacyPolicyPage(), { view: 'docs', pathname, pageViewTitle: 'Docs: privacy policy', shell })
      : undefined;
    fs.mkdirSync(outputDirectory, { recursive: true });
    fs.writeFileSync(
      path.join(outputDirectory, 'index.html'),
      renderStaticPageHtml(indexHtml, pathname, metadata, { fallbackHtml }),
      'utf8'
    );
  }
}

function distPathFor(pathname) {
  const resolved = path.join(distRoot, ...pathname.split('/').filter(Boolean));
  if (!resolved.startsWith(distRoot + path.sep)) {
    throw new Error(`Refusing to write outside dist: ${pathname}`);
  }
  return resolved;
}

/**
 * Prerendered HTML plus raw Markdown for every article, at its canonical path.
 * `prerender` is src/prerender/contentPages.tsx: the pages are rendered with
 * the app's own components, inside the app shell.
 */
function writeArticlePages(indexHtml, learnIndex, articles, { shell, prerender }) {
  const learnDirectory = path.join(distRoot, 'learn');
  fs.mkdirSync(learnDirectory, { recursive: true });
  fs.writeFileSync(
    path.join(learnDirectory, 'index.html'),
    renderLearnIndexHtml(indexHtml, learnIndex, articles, { shell, pageHtml: prerender.renderLearnIndexPage() }),
    'utf8'
  );

  fs.writeFileSync(distPathFor('/guides') + '.html', renderLearnIndexHtml(indexHtml, learnIndex, articles, { shell, pageHtml: prerender.renderLearnIndexPage(), pathname: '/guides' }), 'utf8');
  // Prerender only canonical article paths. /guides/:slug remains an app alias.
  for (const article of articles) {
    const pageHtml = prerender.renderArticlePage(article.path);
    if (!pageHtml) throw new Error(`The app has no article at ${article.path}; the guide registries disagree.`);
    const outputDirectory = distPathFor(article.path);
    fs.mkdirSync(outputDirectory, { recursive: true });
    fs.writeFileSync(
      path.join(outputDirectory, 'index.html'),
      renderLearnArticleHtml(indexHtml, article, articles, learnIndex, { shell, pageHtml }),
      'utf8'
    );
    fs.writeFileSync(distPathFor(articleMarkdownPath(article)), renderArticleMarkdown(article), 'utf8');
  }
}

/**
 * Free tools (`/tools/<slug>`) as tools/<slug>.html, served without a trailing
 * slash like catalog.html. The first frame is the app shell around the tool as
 * src/prerender/contentPages.tsx renders it; the app mounts over it at once.
 */
function writeToolPages(indexHtml, toolsMetadata, { shell, prerender }) {
  const pathname = '/tools/breaking-changes';
  const outputPath = `${distPathFor(pathname)}.html`;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, renderStaticPageHtml(indexHtml, pathname, toolsMetadata['breaking-changes'], {
    fallbackHtml: renderAppShell({
      ...shell,
      content: prerender.renderBreakingChangesPage(),
      view: 'breaking-changes',
      pathname,
      panelStyle: '',
    }),
  }), 'utf8');
}

/**
 * JSON-LD for /mcp-test-servers: the page, its FAQ (the same questions and
 * answers the page shows) and the fixture endpoints as a list.
 */
function getMcpTestServersStructuredData(metadata) {
  const url = canonicalUrlFor(MCP_TEST_SERVERS_PATH);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': url,
        url,
        name: metadata.title,
        description: metadata.description,
        isPartOf: { '@type': 'WebSite', name: 'mcptest.io', url: `${SITE_URL}/` },
      },
      {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        mainEntity: MCP_TEST_SERVERS_FAQ.map(entry => ({
          '@type': 'Question',
          name: entry.question,
          acceptedAnswer: { '@type': 'Answer', text: entry.answer },
        })),
      },
      {
        '@type': 'ItemList',
        '@id': `${url}#servers`,
        name: MCP_TEST_SERVERS_COPY.heading,
        itemListElement: PUBLIC_FIXTURES.map((fixture, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: `${fixture.name} MCP test server`,
          url: fixture.url,
          description: fixture.purpose,
        })),
      },
    ],
  };
}

/**
 * /mcp-test-servers as mcp-test-servers/index.html: the app shell around the
 * page as src/prerender/contentPages.tsx renders it, mounting on first input
 * like the guides, so the copy buttons work from the static HTML.
 */
function writeMcpTestServersPage(indexHtml, metadata, { shell, prerender }) {
  const outputDirectory = distPathFor(MCP_TEST_SERVERS_PATH);
  fs.mkdirSync(outputDirectory, { recursive: true });
  fs.writeFileSync(path.join(outputDirectory, 'index.html'), renderStaticPageHtml(indexHtml, MCP_TEST_SERVERS_PATH, metadata, {
    structuredData: getMcpTestServersStructuredData(metadata),
    fallbackHtml: renderAppShell({
      ...shell,
      content: prerender.renderMcpTestServersPage(),
      attributes: { 'data-deferred-mount': true, 'data-page-view-title': MCP_TEST_SERVERS_COPY.pageViewTitle },
      view: 'mcp-test-servers',
      pathname: MCP_TEST_SERVERS_PATH,
      panelStyle: '',
    }),
  }), 'utf8');
}

/**
 * JSON-LD for /mcp-test-client: the page, its FAQ (the same questions and
 * answers the page shows) and the checklist as a HowTo, one step per check.
 */
function getMcpTestClientStructuredData(metadata) {
  const url = canonicalUrlFor(MCP_TEST_CLIENT_PATH);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': url,
        url,
        name: metadata.title,
        description: metadata.description,
        isPartOf: { '@type': 'WebSite', name: 'mcptest.io', url: `${SITE_URL}/` },
      },
      {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        mainEntity: MCP_TEST_CLIENT_FAQ.map(entry => ({
          '@type': 'Question',
          name: entry.question,
          acceptedAnswer: { '@type': 'Answer', text: entry.answer },
        })),
      },
      {
        '@type': 'HowTo',
        '@id': `${url}#checklist`,
        name: MCP_TEST_CLIENT_COPY.heading,
        description: metadata.description,
        step: CLIENT_CHECKLISTS.flatMap(checklist => checklist.items).map((item, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: item.check,
          text: item.detail,
          url: `${url}#check-${item.id}`,
        })),
      },
    ],
  };
}

/** /mcp-test-client as mcp-test-client/index.html, prerendered like /mcp-test-servers. */
function writeMcpTestClientPage(indexHtml, metadata, { shell, prerender }) {
  const outputDirectory = distPathFor(MCP_TEST_CLIENT_PATH);
  fs.mkdirSync(outputDirectory, { recursive: true });
  fs.writeFileSync(path.join(outputDirectory, 'index.html'), renderStaticPageHtml(indexHtml, MCP_TEST_CLIENT_PATH, metadata, {
    structuredData: getMcpTestClientStructuredData(metadata),
    fallbackHtml: renderAppShell({
      ...shell,
      content: prerender.renderMcpTestClientPage(),
      attributes: { 'data-deferred-mount': true, 'data-page-view-title': MCP_TEST_CLIENT_COPY.pageViewTitle },
      view: 'mcp-test-client',
      pathname: MCP_TEST_CLIENT_PATH,
      panelStyle: '',
    }),
  }), 'utf8');
}

/** JSON-LD for /mcp-server-development: the page and the service. Prices are runtime data, so none here. */
function getServicePageStructuredData(metadata) {
  const url = canonicalUrlFor(SERVICE_PAGE_PATH);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': url,
        url,
        name: metadata.title,
        description: metadata.description,
        isPartOf: { '@type': 'WebSite', name: 'mcptest.io', url: `${SITE_URL}/` },
      },
      {
        '@type': 'Service',
        '@id': `${url}#service`,
        name: SERVICE_PAGE_COPY.heading,
        serviceType: 'MCP server development',
        description: metadata.description,
        url,
        provider: { '@type': 'Organization', name: 'mcptest.io', url: `${SITE_URL}/` },
      },
    ],
  };
}

/**
 * /mcp-server-development as mcp-server-development/index.html, only in
 * builds with VITE_SERVICE_PAGE_ENABLED=true. Not a deferred mount: the app
 * mounts at load so the page can fetch the current offer; the static HTML
 * carries the neutral price copy.
 */
function writeServicePage(indexHtml, metadata, { shell, prerender, config }) {
  const outputDirectory = distPathFor(SERVICE_PAGE_PATH);
  fs.mkdirSync(outputDirectory, { recursive: true });
  fs.writeFileSync(path.join(outputDirectory, 'index.html'), renderStaticPageHtml(indexHtml, SERVICE_PAGE_PATH, metadata, {
    structuredData: getServicePageStructuredData(metadata),
    fallbackHtml: renderAppShell({
      ...shell,
      content: prerender.renderServicePage(config),
      view: 'service-page',
      pathname: SERVICE_PAGE_PATH,
      panelStyle: '',
    }),
  }), 'utf8');
}

/** A standalone static action setup page; no App route or hydration is needed. */
function writeCiPage(indexHtml) {
  const markdown = [
    'Check whether your endpoint is ready for each client mcptest profiles (Claude, ChatGPT, Cursor, VS Code, Claude Code, Codex, Gemini CLI, Windsurf and others), and whether this deploy breaks agents holding the previous tool list.',
    '', '## Copy this workflow', '',
    'Create `.github/workflows/mcp-gate.yml` in your server repository. Deploy a reachable preview endpoint first, then replace the example URL.',
    '', '```yaml', CI_WORKFLOW, '```', '',
    'The maintainer creates `v1` when publishing. Until then use a reviewed commit SHA; pin a full SHA for reproducible production gates. The action sets up Node 22 and installs itself.',
    '', '## Compare with the last release', '',
    'Start with `baseline: none`. Then use `baseline: published` to compare with the latest published report for the same endpoint, or supply a previous release JSON path. Missing baselines fail closed. Only publish from trusted release jobs if published history should represent the last release.',
    '', 'Set `publish: true` to make the redacted report public and include a permalink. Publishing is off by default. Use secret environment variable names in `bearer-token` or `api-key`, never literal credentials.',
    '', '## Example PR comment', '',
    'In this example, a newly required input on `search` blocks the deploy even though every client profile shown is compatible or compatible with caveats. Each finding links to the guide section that explains its rule. With `publish: true`, the comment also links the published report.',
    '', '```markdown', CI_EXAMPLE_COMMENT, '```', '',
    'Grant `pull-requests: write` to update a single sticky PR comment. Fork PRs without permission skip commenting and retain their job summary and artifacts.',
    '', '## Run both readiness and conformance', '',
    'The [official MCP conformance suite](https://github.com/modelcontextprotocol/conformance) tests against the specification. Run it alongside mcptest for spec checks. mcptest adds client-profile verdicts, OAuth evidence, breaking-change classification and optional session resilience. It does not launch client applications, prove browser CORS from Node, or certify conformance.',
    '', '[Read the CI guide](/learn/test-remote-mcp-server-in-ci) for secrets, required clients, baseline limitations and rollout advice. [Action reference](https://github.com/integry/mcptest/blob/master/docs/headless-release-gate.md) lists every input and output.',
  ].join('\n');
  const fallbackHtml = `<main class="container py-4"><div class="reading-shell reading-shell-single"><article class="reading-article"><nav aria-label="Breadcrumb"><a href="/">mcptest.io</a> / CI</nav><header class="reading-header"><h1>${CI_TITLE}</h1><p class="reading-summary">${CI_DESCRIPTION}</p></header><div class="reading-prose">${renderMarkdown(markdown)}</div></article></div></main>`;
  // Keep theme initialization and stylesheet loading; this document is complete
  // without the SPA, whose route table intentionally stays untouched.
  const staticIndex = indexHtml.replace(/<script\b[^>]*type="module"[^>]*>[\s\S]*?<\/script>/g, '')
    .replace(/<link\b[^>]*rel="modulepreload"[^>]*>/g, '');
  fs.writeFileSync(path.join(distRoot, 'ci.html'), renderStaticPageHtml(staticIndex, CI_PATH, {
    title: 'MCP GitHub Action Release Gate | mcptest.io', description: CI_DESCRIPTION,
  }, { fallbackHtml }), 'utf8');
}

function writeHomeAndCatalogPages(indexHtml, pageMetadata, servers, shellOptions) {
  // catalog.html, not catalog/index.html: hosts serve /catalog from it without
  // a trailing-slash redirect, and the app matches /catalog exactly.
  fs.writeFileSync(path.join(distRoot, 'catalog.html'), renderCatalogHtml(indexHtml, pageMetadata.catalog, { servers, shell: shellOptions }), 'utf8');
  fs.writeFileSync(indexPath, renderHomeHtml(indexHtml, pageMetadata.home, servers.length, shellOptions), 'utf8');
}

function writeLearnFeed(articles, learnIndex) {
  fs.writeFileSync(distPathFor(FEED_PATH), renderLearnFeed(articles, learnIndex), 'utf8');
}

/** The guide search index the sidebar and /learn search fetch on first use. */
function writeSearchIndex(articles) {
  fs.writeFileSync(distPathFor(SEARCH_INDEX_PATH), serializeSearchIndex(buildSearchIndex(articles)), 'utf8');
}

function writeLlmsTxt(articles) {
  fs.writeFileSync(path.join(distRoot, 'llms.txt'), renderLlmsTxt(articles), 'utf8');
}

/** The YYYY-MM-DD day of an ISO timestamp, or undefined. */
function isoDay(value) {
  const match = typeof value === 'string' && value.match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : undefined;
}

function latestDay(values) {
  return values.map(isoDay).filter(Boolean).sort().at(-1);
}

/**
 * Every indexable prerendered page, once, with the date its content last
 * changed: an article's lastReviewed, a server's latest catalog validation,
 * the newest of those for the pages that list them (the catalog, each
 * category page, the guide index). Pages with no content date (the legal and
 * contact pages) carry no lastmod rather than the build date. /report is not listed: it has no prerendered page, and the shell the
 * origin serves for it canonicalises to the home page.
 */
function getSitemapEntries(servers, articles, docsSlugs = [], options = {}) {
  const catalogValidated = latestDay(servers.map(server => server.checkedAt));
  const guidesReviewed = latestDay(articles.map(article => article.lastReviewed));
  const categorized = servers.filter(server => server.category);
  const categoryEntries = summarizeCatalogCategories(categorized).map(summary => ({
    pathname: summary.path,
    lastModified: latestDay(categorized
      .filter(server => server.category === summary.category)
      .map(server => server.checkedAt)),
  }));
  return [
    { pathname: '/', lastModified: latestDay([catalogValidated, guidesReviewed]) },
    ...KEYWORD_LANDING_PAGES.map(page => ({ pathname: page.path })),
    { pathname: '/catalog', lastModified: catalogValidated },
    ...categoryEntries,
    { pathname: DISCOVERY_CHECKER_PATH },
    { pathname: CI_PATH },
    { pathname: '/learn', lastModified: guidesReviewed },
    { pathname: '/guides', lastModified: guidesReviewed },
    { pathname: '/tools/breaking-changes' },
    { pathname: '/tools/oauth-check' },
    { pathname: MCP_TEST_SERVERS_PATH },
    { pathname: MCP_TEST_CLIENT_PATH },
    ...(options.servicePage ? [{ pathname: SERVICE_PAGE_PATH }] : []),
    ...articles.map(article => ({ pathname: article.path, lastModified: isoDay(article.lastReviewed) })),
    ...docsSlugs.map(slug => ({ pathname: `/docs/${slug}` })),
    ...servers.map(server => ({ pathname: serverPath(server.id), lastModified: isoDay(server.checkedAt) })),
  ];
}

function renderSitemap(servers, articles, docsSlugs = [], options = {}) {
  const entries = getSitemapEntries(servers, articles, docsSlugs, options).map(({ pathname, lastModified }) => [
    '  <url>',
    `    <loc>${escapeXml(canonicalUrlFor(pathname))}</loc>`,
    ...(lastModified ? [`    <lastmod>${lastModified}</lastmod>`] : []),
    '  </url>',
  ].join('\n'));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    '</urlset>',
    '',
  ].join('\n');
}

function renderRobotsTxt() {
  return `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
}

function writeSitemap(servers, articles, docsSlugs, options) {
  fs.writeFileSync(path.join(distRoot, 'sitemap.xml'), renderSitemap(servers, articles, docsSlugs, options), 'utf8');
  fs.writeFileSync(path.join(distRoot, 'robots.txt'), renderRobotsTxt(), 'utf8');
}

function renderNotFoundFallback() {
  return [
    '<div class="reading-shell reading-shell-single not-found-page seo-not-found-fallback">',
    '  <section class="reading-article" aria-labelledby="not-found-title">',
    '    <header class="reading-header">',
    `      <h1 id="not-found-title">${escapeHtml(NOT_FOUND_TITLE)}</h1>`,
    `      <p class="reading-summary">${escapeHtml(NOT_FOUND_SUMMARY)}</p>`,
    '    </header>',
    '    <div class="reading-prose">',
    '      <ul class="not-found-links">',
    ...NOT_FOUND_LINKS.map(link => `        <li><a href="${escapeHtml(link.path)}">${escapeHtml(link.label)}</a> — ${escapeHtml(link.description)}</li>`),
    '      </ul>',
    '    </div>',
    '  </section>',
    '</div>',
  ].join('\n');
}

/**
 * dist/404.html, which the origin serves with a 404 status for any path that
 * is neither a file nor an app route. noindex, and no canonical or og:url: it
 * is not a page of its own. The app mounts over it and shows NotFound.
 */
function render404Html(indexHtml) {
  const title = 'Page Not Found | mcptest.io';
  const description = 'This page is not available. Open the playground, browse the MCP server catalog, or read the guides.';
  let html = indexHtml.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  html = html
    .replace(/\s*<link\s+[^>]*rel=["']canonical["'][^>]*>/gi, '')
    .replace(/\s*<meta\s+[^>]*property=["']og:url["'][^>]*>/gi, '');
  html = setNamedMeta(html, 'robots', 'noindex');
  html = setNamedMeta(html, 'description', description);
  html = setNamedMeta(html, 'twitter:title', title);
  html = setNamedMeta(html, 'twitter:description', description);
  html = setPropertyMeta(html, 'og:title', title);
  html = setPropertyMeta(html, 'og:description', description);
  return html.replace('<div id="root"></div>', `<div id="root">\n${renderNotFoundFallback()}\n    </div>`);
}

/**
 * dist/routes.txt: every path the app answers, for configuring the origin
 * to return 404 for anything else. `/path` is one exact path; `/prefix/*` is
 * every path below a prefix. See docs/site-hygiene.md.
 */
function renderRoutesTxt(pagePaths, options = {}) {
  const exact = [...new Set([...getExactAppRoutes(options), ...pagePaths, ...SERVER_PROFILE_ALIASES.keys()])].sort();
  return [
    '# Known app routes, generated by scripts/generate-seo-pages.js.',
    '# Exact paths, then prefixes (/prefix/* matches every path below /prefix/).',
    '# Prerendered pages are files in dist/; the other routes are served by the SPA shell (index.html).',
    '# Anything else should get dist/404.html with a 404 status (see docs/site-hygiene.md).',
    ...exact,
    ...APP_ROUTE_PREFIXES.map(prefix => `${prefix}*`),
    '',
  ].join('\n');
}

function writeNotFoundAndRoutes(indexHtml, pagePaths, options) {
  fs.writeFileSync(path.join(distRoot, '404.html'), render404Html(indexHtml), 'utf8');
  fs.writeFileSync(path.join(distRoot, 'routes.txt'), renderRoutesTxt(pagePaths, options), 'utf8');
}

function validateInputs(servers) {
  const ids = new Set();
  for (const server of servers) {
    if (!server.id || !server.name || !server.url || !server.transport) {
      throw new Error(`Catalog SEO generation requires id, name, url, and transport: ${JSON.stringify(server)}`);
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(server.id)) {
      throw new Error(`Catalog server id must be a safe lowercase slug: ${server.id}`);
    }
    if (ids.has(server.id)) {
      throw new Error(`Duplicate catalog server id: ${server.id}`);
    }
    ids.add(server.id);
  }
  const categoriesBySlug = new Map();
  for (const category of getCatalogCategoryNames(servers)) {
    const slug = getCatalogCategorySlug(category);
    if (!slug) throw new Error(`Catalog category has no URL slug: ${category}`);
    if (categoriesBySlug.has(slug)) {
      throw new Error(`Catalog categories ${categoriesBySlug.get(slug)} and ${category} share the slug ${slug}`);
    }
    categoriesBySlug.set(slug, category);
  }
}

function assertExactKeys(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new Error(`${label} contains unsafe field ${key}.`);
  }
}

function assertSafeInventoryString(value, maxLength, label, optional = false) {
  if (value === undefined && optional) return;
  if (typeof value !== 'string' || !value || value.length > maxLength
      || /[\u0000-\u001f\u007f-\u009f]/.test(value)
      || value !== value.replace(/\s+/g, ' ').trim()) {
    throw new Error(`${label} is not a canonical public-safe string.`);
  }
  const sanitized = redactCapabilityAuthValues(value
    .replace(/\b(authorization|cookie|password|passwd|secret|client[_ -]?secret|access[_ -]?token|refresh[_ -]?token|id[_ -]?token|api[_ -]?key|private[_ -]?key|credential|session|token)\s*[:=]\s*(?:\[REDACTED\]|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;&]+)/gi, '$1=[REDACTED]'))
    .replace(/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED]')
    .replace(STANDALONE_CREDENTIAL, '[REDACTED]')
    .replace(/\b[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s<>]+/g, '[REDACTED URI]');
  if (sanitized !== value) throw new Error(`${label} contains unsanitized data.`);
}

function validateCapabilitySnapshots(snapshots, seeds) {
  assertExactKeys(snapshots, Object.keys(snapshots), 'Catalog capability snapshots');
  const seedsById = new Map(seeds.map(seed => [seed.id, seed]));
  const identifier = /^[A-Za-z0-9](?:[A-Za-z0-9._/-]{0,127})$/;
  const statuses = new Set(['complete', 'partial', 'unsupported', 'unavailable']);
  const validateArgument = (argument, label) => {
    assertExactKeys(argument, ['name', 'type', 'description', 'required'], label);
    assertSafeInventoryString(argument.name, 128, `${label} name`);
    if (!identifier.test(argument.name)) throw new Error(`${label} has an invalid name.`);
    assertSafeInventoryString(argument.type, 64, `${label} type`, true);
    if (argument.type && !argument.type.split(' | ').every(type => (
      ['array', 'boolean', 'integer', 'null', 'number', 'object', 'string'].includes(type)
    ))) throw new Error(`${label} type is invalid.`);
    assertSafeInventoryString(argument.description, 600, `${label} description`, true);
    if (typeof argument.required !== 'boolean') throw new Error(`${label} required flag is invalid.`);
  };
  for (const [serverId, inventory] of Object.entries(snapshots)) {
    if (!seedsById.has(serverId)) throw new Error(`Capability snapshot references unknown server id: ${serverId}`);
    assertExactKeys(inventory, ['version', 'observedAt', 'provenance', 'authentication', 'tools', 'resources', 'resourceTemplates', 'prompts'], `${serverId} inventory`);
    if (inventory.version !== 1 || Number.isNaN(Date.parse(inventory.observedAt))) {
      throw new Error(`${serverId} inventory version or timestamp is invalid.`);
    }
    assertExactKeys(inventory.provenance, ['testedEndpoint', 'route'], `${serverId} provenance`);
    const endpoint = new URL(inventory.provenance.testedEndpoint);
    const seedOrigin = new URL(seedsById.get(serverId).url).origin;
    const endpointContainsCredential = [endpoint.pathname, ...endpoint.searchParams.values()]
      .some(containsStandaloneCredential);
    if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.origin !== seedOrigin
        || endpoint.username || endpoint.password || endpoint.hash
        || endpointContainsCredential
        || [...endpoint.searchParams.keys()].some(key => (
          /(?:auth|code|cookie|credential|key|password|secret|session|signature|token)/i.test(key)
          || /^(?:sig|x-amz-credential)$/i.test(key)
        ))) {
      throw new Error(`${serverId} inventory endpoint does not match its catalog origin.`);
    }
    if (!['direct', 'authenticated-proxy'].includes(inventory.provenance.route)
        || !['authenticated', 'unauthenticated'].includes(inventory.authentication)) {
      throw new Error(`${serverId} inventory provenance is invalid.`);
    }
    for (const category of ['tools', 'resources', 'resourceTemplates', 'prompts']) {
      const section = inventory[category];
      assertExactKeys(section, ['status', 'observedCount', 'retainedCount', 'omittedCount', 'paginationComplete', 'items'], `${serverId} ${category}`);
      if (!statuses.has(section.status) || !Array.isArray(section.items) || section.items.length > 100
          || ![section.observedCount, section.retainedCount, section.omittedCount].every(Number.isInteger)
          || section.retainedCount !== section.items.length
          || section.observedCount !== section.retainedCount + section.omittedCount
          || typeof section.paginationComplete !== 'boolean') {
        throw new Error(`${serverId} ${category} metadata is invalid.`);
      }
      for (const [index, item] of section.items.entries()) {
        const label = `${serverId} ${category}[${index}]`;
        const itemKeys = category === 'tools'
          ? ['name', 'description', 'input', 'outputSchema']
          : category === 'prompts'
            ? ['name', 'description', 'arguments']
            : ['name', 'title', 'description', 'mimeType'];
        assertExactKeys(item, itemKeys, label);
        assertSafeInventoryString(item.name, 128, `${label} name`);
        if (/[<>]/.test(item.name) || /\b[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(item.name)) {
          throw new Error(`${label} has an unsafe name.`);
        }
        if ((category === 'tools' || category === 'prompts') && !identifier.test(item.name)) {
          throw new Error(`${label} has an invalid name.`);
        }
        if (item.outputSchema !== undefined && typeof item.outputSchema !== 'boolean') {
          throw new Error(`${label} outputSchema flag is invalid.`);
        }
        assertSafeInventoryString(item.title, 200, `${label} title`, true);
        assertSafeInventoryString(item.description, 600, `${label} description`, true);
        assertSafeInventoryString(item.mimeType, 128, `${label} MIME type`, true);
        if (item.mimeType && !/^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+(?:\s*;\s*charset=[A-Za-z0-9._-]+)?$/i.test(item.mimeType)) {
          throw new Error(`${label} MIME type is invalid.`);
        }
        const argumentsList = category === 'tools' ? item.input : item.arguments;
        if (argumentsList !== undefined) {
          if (!Array.isArray(argumentsList) || argumentsList.length > 32) {
            throw new Error(`${label} arguments are invalid.`);
          }
          argumentsList.forEach((argument, argumentIndex) => (
            validateArgument(argument, `${label} argument[${argumentIndex}]`)
          ));
          const argumentNames = argumentsList.map(argument => argument.name.toLowerCase());
          if (new Set(argumentNames).size !== argumentNames.length
              || argumentsList.some((argument, argumentIndex) => argumentIndex > 0
                && argumentsList[argumentIndex - 1].name.localeCompare(argument.name, 'en-US') > 0)) {
            throw new Error(`${label} arguments are not deterministically ordered and unique.`);
          }
        }
      }
      const itemNames = section.items.map(item => item.name.toLowerCase());
      if (new Set(itemNames).size !== itemNames.length
          || section.items.some((item, index) => index > 0
            && section.items[index - 1].name.localeCompare(item.name, 'en-US') > 0)) {
        throw new Error(`${serverId} ${category} items are not deterministically ordered and unique.`);
      }
      if (Buffer.byteLength(JSON.stringify(section), 'utf8') > 32_000) {
        throw new Error(`${serverId} ${category} exceeds the section byte limit.`);
      }
    }
    if (Buffer.byteLength(JSON.stringify(inventory), 'utf8') > 96_000) {
      throw new Error(`${serverId} inventory exceeds the aggregate byte limit.`);
    }
  }
}

function validateLearnIndex(learnIndex) {
  if (!learnIndex?.title || !learnIndex?.description || !learnIndex?.summary) {
    throw new Error('Learn SEO generation requires complete index metadata.');
  }
}

function validatePageMetadata(pageMetadata, { servicePage = false } = {}) {
  for (const key of ['home', 'catalog', 'discovery', 'mcpTestServers', 'mcpTestClient', ...(servicePage ? ['serviceDevelopment'] : [])]) {
    if (!pageMetadata[key]?.title || !pageMetadata[key]?.description) {
      throw new Error(`pageMetadata.json requires a title and description for ${key}.`);
    }
  }
  if (!pageMetadata.tools?.['breaking-changes']?.title || !pageMetadata.tools['breaking-changes'].description) {
    throw new Error('pageMetadata.json requires a title and description for tools.breaking-changes.');
  }
}

async function main() {
  if (!fs.existsSync(indexPath)) {
    throw new Error('dist/index.html is missing; run Vite before generating SEO pages.');
  }

  const seeds = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const validationResults = JSON.parse(fs.readFileSync(validationPath, 'utf8'));
  const capabilitySnapshots = JSON.parse(fs.readFileSync(capabilitiesPath, 'utf8'));
  const pageMetadata = JSON.parse(fs.readFileSync(pageMetadataPath, 'utf8'));
  const learnIndex = pageMetadata.learn;
  validateInputs(seeds);
  validateCapabilitySnapshots(capabilitySnapshots, seeds);
  validateLearnIndex(learnIndex);
  // The MCP server development page and its links (src/servicePage/config.mts): off unless VITE_SERVICE_PAGE_ENABLED=true.
  const servicePageConfig = readServicePageConfig();
  const servicePage = servicePageConfig.enabled;
  validatePageMetadata(pageMetadata, { servicePage });
  const articles = loadArticles({
    reservedPaths: Object.keys(pageMetadata.docs).map(slug => `/docs/${slug}`),
  });
  const servers = mergeCatalogServers(seeds, validationResults, capabilitySnapshots);
  const fontHrefs = findFirstFrameFontAssets(path.join(distRoot, 'assets'));
  const indexHtml = setIndexableRobots(addFontPreloads(stripLandingFallback(fs.readFileSync(indexPath, 'utf8')), fontHrefs));
  const shellOptions = {
    quickPicks: selectLandingQuickPicks(servers),
    learnTracks: buildLearnTrackNavigation(buildTrackNavigation(articles)),
    authEnabled: readBuildEnv('VITE_FIREBASE_AUTH_ENABLED') === 'true',
    servicePage,
  };

  // The Learn pages are rendered with the app's components (through vite-node).
  const prerender = await import('../src/prerender/contentPages.tsx');
  await prerender.prepareContentPrerender();
  const contentShell = { learnTracks: shellOptions.learnTracks, authEnabled: shellOptions.authEnabled, servicePage };

  writeServerPages(indexHtml, servers, contentShell);
  const categoryCount = writeCategoryPages(indexHtml, servers, articles, contentShell);
  writeStaticPages(indexHtml, pageMetadata.docs, { shell: contentShell, prerender });
  writeCiPage(indexHtml);
  writeToolPages(indexHtml, pageMetadata.tools, { shell: contentShell, prerender });
  fs.writeFileSync(`${distPathFor('/tools/oauth-check')}.html`, renderStaticPageHtml(indexHtml, '/tools/oauth-check', pageMetadata.tools['oauth-check'], {
    fallbackHtml: renderAppShell({ ...contentShell, content: prerender.renderOAuthCheckerPage(), attributes: { 'data-deferred-mount': true, 'data-page-view-title': 'MCP OAuth checker' }, view: 'oauth-check', pathname: '/tools/oauth-check', panelStyle: '' }),
  }), 'utf8');
  writeMcpTestServersPage(indexHtml, pageMetadata.mcpTestServers, { shell: contentShell, prerender });
  writeMcpTestClientPage(indexHtml, pageMetadata.mcpTestClient, { shell: contentShell, prerender });
  if (servicePage) writeServicePage(indexHtml, pageMetadata.serviceDevelopment, { shell: contentShell, prerender, config: servicePageConfig });
  writeDiscoveryPage(indexHtml, pageMetadata.discovery, {
    shell: contentShell,
    proxyConfigured: Boolean(readBuildEnv('VITE_PROXY_URL')),
  });
  writeKeywordLandingPages(indexHtml, { shell: contentShell, prerender });
  writeArticlePages(indexHtml, learnIndex, articles, { shell: contentShell, prerender });
  // Last: overwrites the shell the pages above were rendered from.
  writeHomeAndCatalogPages(indexHtml, pageMetadata, servers, shellOptions);
  writeLearnFeed(articles, learnIndex);
  writeSearchIndex(articles);
  writeLlmsTxt(articles);
  const docsSlugs = Object.keys(pageMetadata.docs);
  writeSitemap(servers, articles, docsSlugs, { servicePage });
  writeNotFoundAndRoutes(indexHtml, getSitemapEntries(servers, articles, docsSlugs, { servicePage }).map(entry => entry.pathname), { servicePage });
  const resizedLogos = writeServedLogos();
  const finalizedPages = finalizeHtmlPages();
  writeServerProfileAliases(servers);

  const ogStartedAt = Date.now();
  const cards = buildOgCards({ servers, articles, pageMetadata, servicePage });
  const og = await writeOgImages(cards, { distRoot });

  console.log(`Generated ${servers.length} server profile documents, ${categoryCount} catalog category pages, ${Object.keys(pageMetadata.docs).length} documentation documents, ${articles.length} Markdown articles (HTML + .md), the home, catalog, discovery checker and ${KEYWORD_LANDING_PAGES.length} keyword landing pages, learn/feed.xml, learn/search-index.json, llms.txt, sitemap.xml, robots.txt, 404.html and routes.txt.`);
  console.log(`Critical CSS inlined in ${finalizedPages} pages; ${resizedLogos} PNG logos served at ${SERVED_LOGO_PX}px.`);
  console.log(`Open Graph images: ${cards.length} (${og.rendered} rendered, ${og.cached} from cache) in ${((Date.now() - ogStartedAt) / 1000).toFixed(1)}s.`);
}

if (require.main === module || process.argv[1] === __filename) {
  // Awaited at the top level: vite-node closes its module server once this
  // file has evaluated, and main() still imports the prerenderer through it.
  await main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = {
  addAppPreloads,
  buildOgCards,
  findAppPreloadHrefs,
  loadArticles,
  mergeCatalogServers,
  renderArticleMarkdown,
  renderCatalogHtml,
  renderCategoryHtml,
  renderDiscoveryHtml,
  renderKeywordLandingHtml,
  renderHomeHtml,
  addFontPreloads,
  findFirstFrameFontAssets,
  renderLandingFallback,
  renderLandingPreview,
  renderShellFallback,
  renderAppShell,
  renderLearnArticleHtml,
  renderLearnIndexHtml,
  renderLlmsTxt,
  renderMarkdown,
  renderServerHtml,
  renderServerLogo,
  renderAuthorizationSetup,
  canonicalUrlFor,
  getMcpTestClientStructuredData,
  getServicePageStructuredData,
  renderSiteFooter,
  getMcpTestServersStructuredData,
  getSitemapEntries,
  render404Html,
  setIndexableRobots,
  renderRobotsTxt,
  renderRoutesTxt,
  renderSitemap,
  renderStaticPageHtml,
  serverPath,
  stripLandingFallback,
  transportLabel,
  validateCapabilitySnapshots,
};
