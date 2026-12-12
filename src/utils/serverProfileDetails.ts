import type { CatalogServer } from '../types/catalog';
import { getCatalogCategoryPath } from './catalogCategories.ts';
import { formatCatalogAuth, formatCatalogTimestamp, formatCatalogTransport, formatProtocolEra, getCatalogAuthAnswer } from './catalogSeo.ts';
import { serverActionPaths } from './serverNextSteps.ts';

// One rendering contract for the indexable page and the mounted app.
const escape = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export const validationStatusLabel = (server: CatalogServer) => {
  if (server.status === 'online') return 'Online when last tested';
  if (server.status === 'offline') return 'Offline when last tested';
  return server.checkedAt ? 'Latest validation was inconclusive' : 'Validation pending — live status not yet verified';
};

export const validationDetail = (server: CatalogServer) => server.validationMessage || (server.checkedAt
  ? 'The latest automated probe completed without additional validation detail.'
  : 'Validation pending — no automated probe result is stored yet.');

const endpointRows = (server: CatalogServer) => {
  const endpoints = new Map<string, { labels: string[]; descriptions: string[] }>();
  const add = (url: string | undefined, label: string, description?: string) => {
    if (!url) return;
    const entry = endpoints.get(url) ?? { labels: [], descriptions: [] };
    entry.labels.push(label);
    if (description) entry.descriptions.push(description);
    endpoints.set(url, entry);
  };
  add(server.url, 'Listed');
  add(server.validatedUrl, 'Validated');
  add(server.browserUrl, 'Browser verified');
  for (const alternate of server.alternativeEndpoints ?? []) {
    add(alternate.url, alternate.authType ? formatCatalogAuth(alternate.authType) : 'Alternative', alternate.description);
  }
  return Array.from(endpoints, ([url, entry], index) => {
    const id = 'server-address-' + index;
    const label = escape(entry.labels.join(' · '));
    return `<div><dt>${label}</dt><dd>
      <div class="server-address"><code class="technical-string technical-string-url" id="${id}">${escape(url)}</code>
      <button type="button" class="btn btn-sm btn-ghost server-endpoint-copy" data-copy-from="${id}" data-copy-label="Copy"><i class="bi bi-copy" aria-hidden="true"></i><span>Copy</span><span class="visually-hidden"> endpoint: ${label}, ${escape(url)}</span></button></div>
      ${entry.descriptions.map(text => `<small>${escape(text)}</small>`).join('')}
    </dd></div>`;
  }).join('');
};

const evidence = (server: CatalogServer, listed: string, effective: string, provenance: string) => {
  if (!server.checkedAt) return `${escape(listed)}<small>Listed · not yet checked</small>`;
  if (listed === effective) return `${escape(effective)}<small>${provenance} · matches listing</small>`;
  return `${escape(effective)}<small>${provenance} · Listed: ${escape(listed)}</small>`;
};

export function renderServerOutline(server: CatalogServer) {
  const links = [
    ['server-validation', 'Connection'],
    ...(server.authType !== 'none' ? [[`authorization-setup-${server.id}-title`, 'Authorization']] : []),
    ['server-connect-title', 'Client setup'],
    ['server-agent-instructions', 'Agent prompt'],
    ['server-client-compatibility', 'Compatibility'],
    ['server-tool-inventory-title', 'Tool inventory'],
    ...(server.capabilityInventory?.resources.items.length ? [['server-tool-inventory-resources', 'Resources']] : []),
    ...(server.capabilityInventory?.resourceTemplates.items.length ? [['server-tool-inventory-resource-templates', 'Resource templates']] : []),
    ...(server.capabilityInventory?.prompts.items.length ? [['server-tool-inventory-prompts', 'Prompts']] : []),
    ['server-sources', 'Sources'],
    ['server-share', 'Share'],
    ['server-related', 'Similar servers'],
  ];
  return `<nav class="server-outline" aria-label="On this server page">${links.map(([id, title]) =>
    `<a href="#${escape(id)}">${title}</a>`).join('')}</nav>`;
}

export function renderServerValidation(server: CatalogServer) {
  const auth = getCatalogAuthAnswer(server);
  const status = server.status === 'online' ? 'online' : server.status === 'offline' ? 'offline' : 'unknown';
  const rawWarning = server.validationMessage?.match(/\bWARNING:\s*(.+)/is)?.[1];
  const warning = /^OAuth authorization servers advertised; an anonymous MCP handshake does not establish anonymous tool access\.?$/i.test(rawWarning ?? '')
    ? 'The server accepts an anonymous handshake, but individual tools may still require OAuth.'
    : rawWarning;
  const authEvidence = (method: CatalogServer['authType']) =>
    method === 'none' && rawWarning?.includes('anonymous MCP handshake') ? 'No auth for handshake' : formatCatalogAuth(method);
  const browser = server.browserAccess === 'direct' ? 'Direct connection verified'
    : server.browserAccess === 'proxy-required' ? 'CORS proxy required' : 'Not yet measured';
  const alternatives = server.alternativeAuthTypes?.map(formatCatalogAuth) ?? [];
  const checked = server.checkedAt ? 'Last checked: ' + formatCatalogTimestamp(server.checkedAt) : 'Awaiting the first check';
  return `<div class="server-fact-heading"><h2><i class="bi bi-activity" aria-hidden="true"></i>Connection &amp; validation details</h2><span class="server-status-${status}"><span class="server-status-dot" aria-hidden="true"></span>${validationStatusLabel(server)}</span></div>
    <div class="server-fact-body">
      <div class="server-check-line"><span>${escape(checked)}</span>
        <a data-compatibility-test href="${escape(serverActionPaths(server).test)}">Run a compatibility test</a>
      </div>
      ${warning ? `<p class="server-check-warning"><strong>Access note:</strong> ${escape(warning)}</p>` : ''}
      <div class="server-detail-columns">
        <section><h3><i class="bi bi-link-45deg" aria-hidden="true"></i>Endpoints</h3>
          <dl class="server-spec-list server-connection-specs">${endpointRows(server)}</dl>
        </section>
        <section><h3><i class="bi bi-sliders" aria-hidden="true"></i>Connection profile</h3>
          <dl class="server-summary-grid">
            <div><dt><i class="bi bi-arrow-left-right" aria-hidden="true"></i>Transport</dt><dd>${evidence(server, formatCatalogTransport(server.declaredTransport), formatCatalogTransport(server.transport), 'Latest check')}</dd></div>
            <div><dt><i class="bi bi-key" aria-hidden="true"></i>Authentication</dt><dd>${evidence(server, authEvidence(server.declaredAuthType), authEvidence(server.authType), 'Catalog and probe data')}
              ${alternatives.length ? `<small><span class="visually-hidden">Alternative credential: </span>Also supports ${escape(alternatives.join(' and '))}</small>` : ''}</dd></div>
            <div><dt>Protocol</dt><dd><a href="/docs/remote-vs-local">${escape(formatProtocolEra(server.protocolEra, server.protocolVersion))}</a></dd></div>
            <div><dt><a href="/learn/mcp-cors-headers-for-browser-clients">Browser access</a></dt><dd>${browser}</dd></div>
          </dl>
        </section>
      </div>
      <div class="server-detail-extras">
        <section id="server-auth-help" aria-labelledby="server-auth-title"><h3 id="server-auth-title">How do I authenticate?</h3>
          <p>${escape(auth.detail)} <a href="${escape(auth.guide)}">Authentication and connection guide</a></p>
        </section>
        <section id="server-validation-message"><h3>Full validation message</h3><p>${escape(validationDetail(server))}</p></section>
      </div>
    </div>`;
}

function sourceLinks(server: CatalogServer) {
  const sources = new Map<string, string>();
  const add = (url: string | undefined, title: string) => {
    if (url && /^https?:\/\//i.test(url) && !sources.has(url)) sources.set(url, title);
  };
  add(server.homepageUrl, 'Product documentation');
  add(server.sourceUrl, 'Source repository');
  if (server.listingSource?.kind !== 'client-directory') add(server.listingSource?.url, 'Official listing documentation');
  for (const listing of server.directoryListings ?? []) {
    add(listing.url, listing.directory === 'claude' ? 'Claude connector directory listing' : 'ChatGPT app directory listing');
  }
  add(server.registryUrl, 'Official MCP Registry record');
  return Array.from(sources, ([url, title]) => {
    const duplicate = [...sources.values()].filter(value => value === title).length > 1;
    return `<li><a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(title)} <i class="bi bi-arrow-up-right" aria-hidden="true"></i></a>${duplicate ? `<small>${escape(url.replace(/^https?:\/\//i, ''))}</small>` : ''}</li>`;
  }).join('');
}

export function renderServerSources(server: CatalogServer) {
  const links = sourceLinks(server);
  const notes = server.caveats ?? [];
  const headers = server.requiredHeaders ?? [];
  const issuers = server.authorizationServers ?? [];
  return `<h2><i class="bi bi-journal-text" aria-hidden="true"></i>Sources and provider notes</h2>
    <div class="server-fact-body server-detail-columns">
      <section><h3>Sources</h3>
        ${links ? `<ul class="server-reference-list">${links}</ul>` : '<p>No source links recorded.</p>'}
        <nav class="server-detail-navigation" aria-label="Explore the server catalog">
          <a href="${escape(getCatalogCategoryPath(server.category))}">More ${escape(server.category)} MCP servers</a>
          <a href="/catalog">Browse all MCP servers</a>
        </nav>
      </section>
      <section><h3>Provider guidance</h3>
        ${notes.length ? `<ul class="server-provider-notes">${notes.map(note => `<li>${escape(note)}</li>`).join('')}</ul>` : ''}
        ${headers.length ? `<h4>Request headers</h4>${headers.map(h => `<p><code class="technical-string technical-string-inline">${escape(h.name)}</code> ${h.required === false ? 'Optional header' : 'Required header'}${h.description ? `<small>${escape(h.description)}</small>` : ''}</p>`).join('')}` : ''}
        ${issuers.length ? `<h4>Authorization servers</h4>${issuers.map(url => `<code class="technical-string technical-string-url">${escape(url)}</code>`).join('')}` : ''}
        ${!issuers.length && !headers.length && !notes.length ? '<p>No additional provider notes.</p>' : ''}
        <div class="server-topic-list">${(server.tags ?? []).map(tag => `<span class="server-tag">${escape(tag)}</span>`).join('')}</div>
      </section>
    </div>`;
}
