import { enableRelatedLogos } from '../utils/serverProfileBehavior';
import { renderServerOutline, renderServerValidation, renderServerSources } from '../utils/serverProfileDetails';
import { renderServerActions, renderServerNextSteps } from '../utils/serverNextSteps';
import { getCatalogServers } from '../utils/catalogUtils';
import { enhanceEngagement } from '../utils/pageEngagement';
import { handleCopyFromClick } from '../utils/codeCopy';
import React, { Suspense, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { CatalogServer } from '../types/catalog';
import { trackEvent } from '../utils/analytics';
import {
  getCatalogAuthAnswer,
  getCatalogServerHeading,
  formatCatalogTransport,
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
  getCatalogBadgePresentation,
  getCatalogBadgeDescription,
  getServerProfileUrl,
  getStaticBadgeUrl,
} from '../utils/badges';

const ServerComparisonPanel = React.lazy(() => import('./ServerComparisonPanel'));

interface ServerProfileViewProps {
  server?: CatalogServer;
  onTestServer: (server: CatalogServer) => void;
}

const browserAccessLabel = (server: CatalogServer) => {
  if (server.browserAccess === 'direct') return 'Direct connection verified';
  if (server.browserAccess === 'proxy-required') return 'CORS proxy required';
  return 'Not yet measured';
};

const ServerProfileView: React.FC<ServerProfileViewProps> = ({ server, onTestServer: openInPlayground }) => {
  const pageRef = useRef<HTMLElement>(null);
  const comparing = new URLSearchParams(useLocation().search).has('compare');
  const previousComparison = useRef({ id: server?.id, comparing });
  useEffect(() => {
    const previous = previousComparison.current;
    previousComparison.current = { id: server?.id, comparing };
    // Closing a query-only panel does not change pathname, so route scroll
    // restoration will not restore its keyboard focus. Return it to the
    // original launch control, but not when navigating to a different profile.
    if (server && previous.id === server.id && previous.comparing && !comparing) {
      pageRef.current?.querySelector<HTMLElement>('#server-compare-launch')?.focus();
    }
  }, [comparing, server?.id]);
  useEffect(() => pageRef.current ? enhanceEngagement(pageRef.current) : undefined, [server?.id]);
  useEffect(() => pageRef.current ? enableRelatedLogos(pageRef.current) : undefined, [server?.id]);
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

  const preferredEndpoint = getPreferredCatalogEndpoint(server);
  const authorizationGuidance = createAuthorizationGuidance(server);
  const auth = getCatalogAuthAnswer(server);
  const catalogBadge = getCatalogBadgePresentation(server);
  const catalogBadgeVariant = catalogBadge.variant;

  return (
    <article className="server-profile" data-server-id={server.id} ref={pageRef}>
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
          <div><dt><i className="bi bi-arrow-left-right" aria-hidden="true"></i>Transport</dt><dd>{formatCatalogTransport(preferredEndpoint.transport ?? 'unknown')}</dd></div>
          <div><dt><i className="bi bi-key" aria-hidden="true"></i>Authentication</dt><dd>{auth.label}</dd></div>
          <div><dt><i className="bi bi-window" aria-hidden="true"></i>Browser access</dt><dd>{browserAccessLabel(server)}</dd></div>
        </dl>

        <div className="server-hero-actions" dangerouslySetInnerHTML={{ __html: renderServerActions(server) }} />
      </header>

      {comparing && <Suspense fallback={<ViewFallback label="Loading server comparison" />}>
        <ServerComparisonPanel key={server.id} server={server} />
      </Suspense>}
      <div dangerouslySetInnerHTML={{ __html: renderServerOutline(server) }} />
      <section className="server-fact-section" id="server-validation"
        onClick={event => {
          if (handleCopyFromClick(event)) return;
          if ((event.target as Element).closest('[data-compatibility-test]') && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
            event.preventDefault();
            onTestServer(server);
          }
        }}
        dangerouslySetInnerHTML={{ __html: renderServerValidation(server) }}
      />

      {server.authType !== 'none' && <AuthorizationSetup guidance={authorizationGuidance} compact profile />}

      <Suspense fallback={<ViewFallback label="Loading client setup" />}>
        <ServerConnect server={server} />
      </Suspense>

      <ServerToolInventory server={server} />

      <section className="server-fact-section" id="server-sources"
        dangerouslySetInnerHTML={{ __html: renderServerSources(server) }}
      />

      <section className="server-fact-section" id="server-share">
        <BadgeEmbed
          titleId="server-badge-embed-title"
          titleLevel={2}
          description={<>Maintain {server.name}? Embed this badge in your README. {getCatalogBadgeDescription(catalogBadge)}</>}
          previewSrc={getStaticBadgeUrl(catalogBadgeVariant, '')}
          previewAlt={getBadgeTitle(catalogBadgeVariant)}
          linkUrl={getServerProfileUrl(server.id)}
          snippets={createCatalogBadgeSnippets(server.id)}
          analyticsSurface="server_profile"
        />
      </section>

      <div dangerouslySetInnerHTML={{ __html: renderServerNextSteps(server, getCatalogServers()) }} />
    </article>
  );
};

export default ServerProfileView;
