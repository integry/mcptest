import { renderServerActions, renderServerNextSteps } from '../utils/serverNextSteps';
import { getCatalogServers } from '../utils/catalogUtils';
import { enhanceEngagement } from '../utils/pageEngagement';
import { handleCopyFromClick } from '../utils/codeCopy';
import React, { Suspense, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import type { CatalogClientDirectory, CatalogServer } from '../types/catalog';
import { trackEvent } from '../utils/analytics';
import {
  getCatalogAuthAnswer,
  getCatalogServerHeading,
  formatCatalogAuth,
  formatCatalogTimestamp,
  formatCatalogTransport,
  formatProtocolEra,
} from '../utils/catalogSeo';
import ServerToolInventory from './ServerToolInventory';
import { getCatalogCategoryPath } from '../utils/catalogCategories';
import { CatalogServerLogo } from './CatalogServerLogo';
import { ServerConnect, ViewFallback } from '../views/deferredViews';
import { getPreferredCatalogEndpoint } from '../utils/clientSetup';
import { createAuthorizationGuidance } from '../utils/authorizationGuidance';
import AuthorizationSetup from './AuthorizationSetup';
import BadgeEmbed from './BadgeEmbed';
import {
  createCatalogBadgeSnippets,
  getBadgeTitle,
  getCatalogBadgeVariant,
  getServerProfileUrl,
  getStaticBadgeUrl,
} from '../utils/badges';

interface ServerProfileViewProps {
  server?: CatalogServer;
  onTestServer: (server: CatalogServer) => void;
}

const CLIENT_DIRECTORY_LABELS: Record<CatalogClientDirectory, string> = {
  claude: 'Claude connector directory',
  chatgpt: 'ChatGPT app directory',
};

const formatCheckedAt = (checkedAt?: string) => {
  if (!checkedAt) {
    return 'Awaiting a recorded validation run';
  }

  const parsed = new Date(checkedAt);
  return Number.isNaN(parsed.getTime()) ? checkedAt : formatCatalogTimestamp(checkedAt);
};

const statusLabel = (server: CatalogServer) => {
  if (server.status === 'online') return 'Online when last tested';
  if (server.status === 'offline') return 'Offline when last tested';
  if (server.checkedAt) return 'Latest validation was inconclusive';
  return 'Validation pending — live status not yet verified';
};

const validationDetail = (server: CatalogServer) => {
  if (server.validationMessage) return server.validationMessage;
  if (server.checkedAt) return 'The latest automated probe completed without additional validation detail.';
  return 'No automated probe result is stored yet. Use the Playground to run a fresh browser-side connection test.';
};

const authEvidenceNote = (server: CatalogServer) => {
  if (server.checkedAt && server.authType !== server.declaredAuthType) {
    return `Validation revised the declared ${formatCatalogAuth(server.declaredAuthType).toLowerCase()} method`;
  }
  if (server.checkedAt) return 'Merged from publisher metadata and the latest live probe';
  return 'Declared by the current catalog listing';
};

const browserAccessLabel = (server: CatalogServer) => {
  if (server.browserAccess === 'direct') return 'Direct connection verified';
  if (server.browserAccess === 'proxy-required') return 'CORS proxy required';
  return 'Not yet measured';
};

const alternativeAuthLabel = (server: CatalogServer) => {
  const alternatives = server.alternativeAuthTypes?.map(formatCatalogAuth) ?? [];
  return alternatives.length ? `Also supports ${alternatives.join(' and ')}` : authEvidenceNote(server);
};

const ServerProfileView: React.FC<ServerProfileViewProps> = ({ server, onTestServer: openInPlayground }) => {
  const pageRef = useRef<HTMLElement>(null);
  useEffect(() => pageRef.current ? enhanceEngagement(pageRef.current) : undefined, [server?.id]);
  const onTestServer = (selected: CatalogServer) => {
    trackEvent('catalog_open_server', { server_id: selected.id, surface: 'profile' });
    openInPlayground(selected);
  };
  if (!server) {
    return (
      <div className="server-profile-empty card">
        <div className="card-body text-center py-5">
          <div className="server-profile-empty-icon mb-3" aria-hidden="true">
            <i className="bi bi-hdd-network"></i>
          </div>
          <h1 className="h3">MCP server not found</h1>
          <p className="text-muted mb-4">
            This server report does not exist, or its catalog identifier has changed.
          </p>
          <Link className="btn btn-primary" to="/catalog">Browse the server catalog</Link>
        </div>
      </div>
    );
  }

  const statusClass = server.status === 'online'
    ? 'server-status-online'
    : server.status === 'offline'
      ? 'server-status-offline'
      : 'server-status-unknown';
  const preferredEndpoint = getPreferredCatalogEndpoint(server);
  const authorizationGuidance = createAuthorizationGuidance(server);
  const auth = getCatalogAuthAnswer(server);
  // Servers without a recorded validation run get the neutral badge, as the worker serves.
  const catalogBadgeVariant = getCatalogBadgeVariant(server.checkedAt ? server : undefined);

  return (
    <article className="server-profile" ref={pageRef}>
      <nav aria-label="Breadcrumb" className="server-profile-breadcrumb">
        <ol className="breadcrumb mb-0">
          <li className="breadcrumb-item server-profile-breadcrumb-parent">
            <Link to="/catalog">Server catalog</Link>
          </li>
          <li className="breadcrumb-item server-profile-breadcrumb-parent">
            <Link to={getCatalogCategoryPath(server.category)}>{server.category}</Link>
          </li>
          <li className="breadcrumb-item active server-profile-breadcrumb-current" aria-current="page">
            {server.name}
          </li>
        </ol>
      </nav>

      <header className="server-profile-hero">
        <div className="server-profile-identity">
          <CatalogServerLogo
            name={server.name}
            logoUrl={server.logoUrl}
            className="server-profile-logo"
          />
          <div>
            <h1 className="text-break">{getCatalogServerHeading(server)}</h1>
            <p>{server.description}</p>
          </div>
        </div>

        <div className="server-endpoint-box">
          <div>
            <span>{preferredEndpoint.provenanceLabel}</span>
            <code id="server-profile-endpoint" className="technical-string technical-string-url">{preferredEndpoint.url}</code>
          </div>
          <button type="button" className="btn btn-sm btn-ghost server-endpoint-copy"
            aria-label={`Copy ${server.name} MCP endpoint`}
            data-copy-from="server-profile-endpoint" data-copy-label="Copy"
            onClick={handleCopyFromClick}>
            <i className="bi bi-copy" aria-hidden="true"></i><span>Copy</span>
          </button>
        </div>

        <dl className="server-profile-facts" aria-label="Connection summary">
          <div><dt>Transport</dt><dd>{formatCatalogTransport(preferredEndpoint.transport ?? 'unknown')}</dd></div>
          <div><dt>Authentication</dt><dd>{auth.label}</dd></div>
          <div><dt>Browser access</dt><dd>{browserAccessLabel(server)}</dd></div>
        </dl>

        <div dangerouslySetInnerHTML={{ __html: renderServerActions(server) }} />
      </header>

      {server.authType !== 'none' && <AuthorizationSetup guidance={authorizationGuidance} compact collapseDetails />}

      <Suspense fallback={<ViewFallback label="Loading client setup" />}>
        <ServerConnect server={server} />
      </Suspense>

      <ServerToolInventory server={server} />

      <details className="server-profile-disclosure" id="server-validation">
        <summary><span>Connection &amp; validation details</span><span className={statusClass}><span className="server-status-dot" aria-hidden="true"></span>{statusLabel(server)}</span></summary>
        <div className="server-profile-disclosure-body">
          <p>Last checked: {formatCheckedAt(server.checkedAt)}</p>
          <p className="text-break">{validationDetail(server)}</p>
          <p><button className="btn btn-outline-primary btn-sm" type="button" onClick={() => onTestServer(server)}>Run a compatibility test</button></p>
          <div aria-labelledby="server-auth-title">
            <h2 id="server-auth-title" className="h6">How do I authenticate?</h2>
            <p>{auth.detail} <Link to={auth.guide}>Authentication and connection guide</Link></p>
          </div>
          <dl className="server-spec-list server-connection-specs">
            <div>
              <dt>Remote endpoint</dt>
              <dd><code className="technical-string technical-string-url">{server.url}</code></dd>
            </div>
            {server.validatedUrl && server.validatedUrl !== server.url && (
              <div>
                <dt>Live-validated endpoint</dt>
                <dd><code className="technical-string technical-string-url">{server.validatedUrl}</code></dd>
              </div>
            )}
            {server.browserUrl && server.browserUrl !== server.validatedUrl && (
              <div>
                <dt>Browser-verified endpoint</dt>
                <dd><code className="technical-string technical-string-url">{server.browserUrl}</code></dd>
              </div>
            )}
            <div>
              <dt>Declared MCP transport</dt>
              <dd>{formatCatalogTransport(server.declaredTransport)}</dd>
            </div>
            <div>
              <dt>Live-validated MCP transport</dt>
              <dd>{formatCatalogTransport(server.transport)}</dd>
            </div>
            <div>
              <dt>Declared authentication</dt>
              <dd>{formatCatalogAuth(server.declaredAuthType)}</dd>
            </div>
            <div>
              <dt>Detected authentication</dt>
              <dd>{formatCatalogAuth(server.authType)} · {alternativeAuthLabel(server)}</dd>
            </div>
            {server.alternativeAuthTypes?.map((authType) => (
              <div key={authType}>
                <dt>Alternative credential</dt>
                <dd>{formatCatalogAuth(authType)}</dd>
              </div>
            ))}
            {server.alternativeEndpoints?.map((endpoint) => (
              <div key={endpoint.url}>
                <dt>Alternative endpoint</dt>
                <dd>
                  <code className="technical-string technical-string-url">{endpoint.url}</code>
                  {' — '}{endpoint.description}
                  {endpoint.authType ? ` (${formatCatalogAuth(endpoint.authType)})` : ''}
                </dd>
              </div>
            ))}
            <div>
              <dt>Protocol lifecycle</dt>
              <dd><Link to="/docs/remote-vs-local">{formatProtocolEra(server.protocolEra, server.protocolVersion)}</Link></dd>
            </div>
            <div>
              <dt><Link to="/learn/mcp-cors-headers-for-browser-clients">Browser access</Link></dt>
              <dd>{browserAccessLabel(server)}</dd>
            </div>
          </dl>
        </div>
      </details>

      <details className="server-profile-disclosure">
        <summary>Sources and provider notes</summary>
        <div className="server-profile-disclosure-body">
          <div className="d-flex flex-wrap gap-2 mb-4">
            {server.tags.map((tag) => <span className="server-tag" key={tag}>{tag}</span>)}
          </div>
          <div className="d-flex flex-wrap gap-3">
            {server.homepageUrl && <a href={server.homepageUrl} target="_blank" rel="noopener noreferrer">Product documentation <i className="bi bi-arrow-up-right"></i></a>}
            {server.sourceUrl && <a href={server.sourceUrl} target="_blank" rel="noopener noreferrer">Source repository <i className="bi bi-arrow-up-right"></i></a>}
            {server.listingSource.url && server.listingSource.url !== server.homepageUrl && server.listingSource.kind !== 'client-directory' && <a href={server.listingSource.url} target="_blank" rel="noopener noreferrer">Official listing documentation <i className="bi bi-arrow-up-right"></i></a>}
            {server.directoryListings?.map((listing) => (
              <a key={`${listing.directory}:${listing.id}`} href={listing.url} target="_blank" rel="noopener noreferrer">{CLIENT_DIRECTORY_LABELS[listing.directory]} listing <i className="bi bi-arrow-up-right"></i></a>
            ))}
            {server.registryUrl && <a href={server.registryUrl} target="_blank" rel="noopener noreferrer">Official MCP Registry record <i className="bi bi-arrow-up-right"></i></a>}
            <Link to={getCatalogCategoryPath(server.category)}>More {server.category} MCP servers <i className="bi bi-arrow-right"></i></Link>
            <Link to="/docs/testing-guide">MCP testing guide <i className="bi bi-arrow-right"></i></Link>
          </div>
          {(server.requiredHeaders?.length || server.authorizationServers?.length) ? (
            <dl className="server-spec-list mt-4 mb-0">
              {server.requiredHeaders?.map((header) => (
                <div key={header.name}>
                  <dt>Required header</dt>
                  <dd>
                    <code className="technical-string technical-string-inline">{header.name}</code>
                    {header.description ? ` — ${header.description}` : ''}
                  </dd>
                </div>
              ))}
              {server.authorizationServers?.map((issuer) => (
                <div key={issuer}>
                  <dt>Authorization server</dt>
                  <dd><code className="technical-string technical-string-url">{issuer}</code></dd>
                </div>
              ))}
            </dl>
          ) : null}
          {server.caveats?.length ? (
            <div className="mt-4">
              <h3 className="h6">Provider guidance</h3>
              <ul className="mb-0">
                {server.caveats.map((caveat) => <li key={caveat}>{caveat}</li>)}
              </ul>
            </div>
          ) : null}
        </div>
      </details>

      <details className="server-profile-disclosure">
        <summary>Share and embed</summary>
        <div className="server-profile-disclosure-body">
          <BadgeEmbed
            titleId="server-badge-embed-title"
            titleLevel={2}
            description={<>Maintain {server.name}? Embed this badge in your README. It follows the latest catalog validation result and links to this server profile.</>}
            previewSrc={getStaticBadgeUrl(catalogBadgeVariant, '')}
            previewAlt={getBadgeTitle(catalogBadgeVariant)}
            linkUrl={getServerProfileUrl(server.id)}
            snippets={createCatalogBadgeSnippets(server.id)}
            analyticsSurface="server_profile"
          />
        </div>
      </details>

      <div dangerouslySetInnerHTML={{ __html: renderServerNextSteps(server, getCatalogServers()) }} />
    </article>
  );
};

export default ServerProfileView;
