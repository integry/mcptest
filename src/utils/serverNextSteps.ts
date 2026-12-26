import type { CatalogServer } from '../types/catalog';
import { getPreferredCatalogEndpoint } from './clientSetup.ts';
import { createServerConnectModel } from './serverConnect.ts';
import { formatCatalogAuth } from './catalogSeo.ts';
import { getServerUrl } from './urlUtils.ts';

export const selectSimilarServers = (server: CatalogServer, catalog: readonly CatalogServer[]) => {
  const order = (items: CatalogServer[]) => items.sort((a, b) => Number(b.status === 'online' && !!b.checkedAt) - Number(a.status === 'online' && !!a.checkedAt));
  const category = order(catalog.filter(item => item.id !== server.id && item.category === server.category));
  const fallback = order(catalog.filter(item => item.id !== server.id && item.category !== server.category && item.authType === server.authType));
  return [...category, ...fallback].slice(0, 6);
};

export const selectServerGuides = (server: CatalogServer): { path: string; title: string }[] => {
  const guides: { path: string; title: string }[] = [];
  const add = (slug: string, title: string) => guides.push({ path: `/learn/${slug}`, title });
  if (server.authType === 'oauth') {
    add('oauth-for-mcp-explained', 'OAuth for MCP explained');
    add('remote-mcp-server-401-unauthorized', 'Troubleshoot authorization');
  } else if (server.authType !== 'none') add('mcp-server-authentication-patterns', 'MCP server authentication patterns');
  if (server.transport === 'legacy-sse' || server.declaredTransport === 'legacy-sse') add('mcp-transport-diagnostics-reference', 'Legacy SSE and transport diagnostics');
  for (const client of createServerConnectModel(server).clients) {
    if (client.compatibility.level !== 'unsupported' && client.href.startsWith('/learn/') && !guides.some(g => g.path === client.href)) {
      guides.push({ path: client.href, title: `Connect to ${client.label}` });
    }
    if (guides.length >= 4) break;
  }
  if (guides.length < 2) add('connect-remote-mcp-server', 'Connect a remote MCP server');
  return guides.slice(0, 4);
};
const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export const serverActionPaths = (server: CatalogServer) => {
  const endpoint = getPreferredCatalogEndpoint(server);
  return { test: getServerUrl(endpoint.url, endpoint.transport), report: `/report/${encodeURIComponent(endpoint.url)}`, watch: `/tools/breaking-changes?endpoint=${encodeURIComponent(endpoint.url)}` };
};
export const renderServerActions = (server: CatalogServer) => {
  const paths = serverActionPaths(server);
  return `<div class="server-profile-actions"><a class="btn btn-primary server-profile-action" data-server-action="test_live" href="${escape(paths.test)}">Test it live</a><a data-server-action="report" href="${escape(paths.report)}">Run readiness report</a><a id="server-compare-launch" href="/servers/${encodeURIComponent(server.id)}/?compare=${encodeURIComponent(server.id)}">Compare servers</a></div>`;
};
// A server name and one complete sentence are enough for comparison. Keep
// credential requirements separate from descriptive copy.
const descriptionSentences = new Intl.Segmenter('en', { granularity: 'sentence' });
function serverSummary({ description }: CatalogServer) {
  const text = description.trim();
  for (const { index, segment } of descriptionSentences.segment(text)) {
    const end = index + segment.length;
    // Some ICU versions split just before NET in “Azure, .NET, Microsoft 365”.
    if (segment.endsWith(' .') && /[A-Za-z0-9]/.test(text.charAt(end))) continue;
    return text.slice(0, end).trim();
  }
  return text;
}

// Only use assets shipped with this catalog. Keep a legible fallback if an
// image is missing; the adjacent link already carries the accessible name.
function relatedMark({ name, logoUrl }: CatalogServer) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  const logo = /^\/server-logos\/[a-zA-Z0-9_-]+\.(svg|png|webp|jpe?g)$/.test(logoUrl)
    ? `<img loading="lazy" src="${escape(logoUrl)}" alt="" width="32" height="32">` : '';
  return `<span aria-hidden="true" class="server-related-mark">${escape(initials)}${logo}</span>`;
}

export function renderServerNextSteps(server: CatalogServer, catalog: readonly CatalogServer[]) {
  const similar = selectSimilarServers(server, catalog).map(item =>
    `<li>${relatedMark(item)}<div class="server-related-title">
      <a data-server-action="similar_server" href="/servers/${escape(item.id)}/">${escape(item.name)}</a>
      <span>${escape(formatCatalogAuth(item.authType))}</span>
    </div><p>${escape(serverSummary(item))}</p></li>`
  ).join('');
  const guides = selectServerGuides(server).map(guide =>
    `<li><a data-server-action="guide" href="${escape(guide.path)}">${escape(guide.title)}</a></li>`
  ).join('');
  return `<div class="server-next-steps">
    <section><h2 id="server-related"><i class="bi bi-collection" aria-hidden="true"></i>Similar servers</h2><ul class="server-related-list">${similar}</ul></section>
    <section><h2><i class="bi bi-book" aria-hidden="true"></i>Guides for this server</h2>
      <ul class="server-reference-list">${guides}<li><a href="/docs/testing-guide">MCP testing guide</a></li></ul>
      <a class="server-watch-link" data-server-action="watch" href="${escape(serverActionPaths(server).watch)}">Watch this server for breaking changes</a>
    </section>
  </div>`;
}
