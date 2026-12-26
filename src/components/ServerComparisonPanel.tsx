import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { CatalogServer } from '../types/catalog';
import { getCatalogServers, searchCatalogServers, sortCatalogServers } from '../utils/catalogUtils';
import { MAX_CATALOG_QUERY_LENGTH } from '../utils/catalogDiscovery';
import { SITE_URL, getCatalogServerPath } from '../utils/catalogSeo';
import { compareServerEvidence, comparisonParams, comparisonPath, MAX_COMPARISON_SERVERS, resolveComparisonServers } from '../utils/catalogComparison';
import './ServerComparisonPanel.css';

const EvidenceCard = ({ server, onRemove }: { server: CatalogServer; onRemove?: () => void }) => {
  const evidence = compareServerEvidence(server);
  return (
    <article className="server-comparison-card card" aria-label={evidence.name}>
      <div className="card-body">
        <h3 className="h5 text-break"><Link to={evidence.profilePath}>{evidence.name}</Link></h3>
        <p className="text-muted mb-2">{evidence.category}</p>
        {onRemove ? <button className="btn btn-sm btn-outline-secondary mb-3" type="button" onClick={onRemove} aria-label={`Remove ${evidence.name} from comparison`}>Remove</button>
          : <p className="mb-3">Current server</p>}
        <dl className="server-comparison-facts">
          <dt>Listing-declared connection</dt>
          <dd>{evidence.declaredAuth}<br />{evidence.declaredTransport}<br /><span className="text-muted">Listing source: {evidence.listingSource}</span></dd>
          <dt>Connection probe</dt>
          <dd>
            {evidence.stale && <strong>Stale evidence · </strong>}
            {evidence.outcome}
            <br />{evidence.checkedAt ? <time dateTime={evidence.checkedAt}>{evidence.checkedAt}</time> : 'No date recorded'}
            {evidence.probeEndpoint && <code className="d-block text-break">{evidence.probeEndpoint}</code>}
            {evidence.probeEndpointWithheld && <span className="d-block">Recorded endpoint omitted; see profile.</span>}
          </dd>
          <dt>Observed transport and protocol</dt>
          <dd>{evidence.observedTransport}<br />{evidence.protocol}</dd>
          <dt>Browser access</dt>
          <dd>{evidence.browser}</dd>
          <dt>Capability inventory</dt>
          <dd>{evidence.inventory ? <>
            {evidence.inventory.old && <strong>Snapshot older than 14 days · </strong>}
            {evidence.inventory.observedAt ? <time dateTime={evidence.inventory.observedAt}>{evidence.inventory.observedAt}</time> : 'Snapshot date not verified'}
            <br />{evidence.inventory.authenticated ? 'Observed with credentials' : 'Observed without credentials'}
            {evidence.inventory.endpoint ? <code className="d-block text-break">{evidence.inventory.endpoint}</code> : <span className="d-block">Recorded endpoint omitted; see profile.</span>}
            <ul className="server-comparison-inventory">
              <li>Tools: {evidence.inventory.tools}</li>
              <li>Resources: {evidence.inventory.resources}</li>
              <li>Resource templates: {evidence.inventory.templates}</li>
              <li>Prompts: {evidence.inventory.prompts}</li>
            </ul>
            {evidence.inventory.examples.length > 0 && <span>Examples: {evidence.inventory.examples.map(name => <code key={name}>{name} </code>)}</span>}
          </> : 'No retained capability snapshot. Absence of evidence is not absence of capabilities.'}</dd>
        </dl>
        <div className="d-flex flex-wrap gap-2">
          <Link className="btn btn-sm btn-outline-secondary" to={evidence.profilePath}>View profile</Link>
          {evidence.links && <>
            <Link className="btn btn-sm btn-primary" to={evidence.links.test}>Test in Playground</Link>
            <Link className="btn btn-sm btn-outline-secondary" to={evidence.links.report}>Run readiness report</Link>
          </>}
        </div>
        {!evidence.links && <p className="small mt-2 mb-0">Open the profile for endpoint-specific connection setup.</p>}
      </div>
    </article>
  );
};

/** The panel loads only on comparison links, and operates on local catalog
 * snapshots. No external URL can be supplied and no endpoint is queried. */
const ServerComparisonPanel = ({ server }: { server: CatalogServer }) => {
  const [params, setParams] = useSearchParams();
  const catalog = useMemo(() => sortCatalogServers(getCatalogServers(), 'catalog-order'), []);
  const selected = useMemo(() => resolveComparisonServers(server, params, catalog), [server, params, catalog]);
  const canonical = comparisonParams(selected).toString();
  const [query, setQuery] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const shareInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  // A direct or share link opens a specific comparison, not the top of a long
  // profile. Focus its heading once; later edits keep focus on the search field.
  useEffect(() => { title.current?.focus(); }, []);

  // The URL is the selection state. Drop invalid/duplicate/excess ids and any
  // unrelated query values rather than reflecting or sharing them.
  useEffect(() => {
    if (params.toString() !== canonical) setParams(canonical, { replace: true });
  }, [params, canonical, setParams]);

  const suggestions = useMemo(() => {
    if (selected.length >= MAX_COMPARISON_SERVERS) return [];
    const candidates = query.trim()
      ? searchCatalogServers(catalog, query).map(hit => hit.item)
      : catalog.filter(candidate => candidate.category === server.category);
    return candidates.filter(candidate => !selected.some(item => item.id === candidate.id)).slice(0, 8);
  }, [catalog, query, selected, server.category]);

  const update = (servers: CatalogServer[]) => {
    setCopyStatus('');
    searchInput.current?.focus();
    setParams(comparisonParams(servers));
  };
  const full = selected.length >= MAX_COMPARISON_SERVERS;
  const shareUrl = new URL(comparisonPath(selected), SITE_URL).href;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopyStatus('Comparison link copied.');
    } catch {
      shareInput.current?.focus();
      shareInput.current?.select();
      setCopyStatus('Select and copy the comparison link.');
    }
  };

  return (
    <section id="server-comparison" className="server-fact-section server-comparison" aria-labelledby="server-comparison-title">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
        <h2 id="server-comparison-title" ref={title} tabIndex={-1}>Compare catalog servers</h2>
        <Link to={getCatalogServerPath(server.id)}>Close comparison</Link>
      </div>
      <p>Compare up to three servers using the catalog's recorded evidence. No live requests are sent. Negotiation alone does not establish tool access, correctness, client compatibility or release readiness.</p>
      <label className="form-label" htmlFor="server-comparison-search">Find another catalog server</label>
      <input ref={searchInput} id="server-comparison-search" className="form-control" type="search" value={query} maxLength={MAX_CATALOG_QUERY_LENGTH}
        placeholder="Search names or observed tools" onChange={event => setQuery(event.target.value)} />
      <p className="mt-2 mb-1" role="status">{selected.length} of {MAX_COMPARISON_SERVERS} selected.{full ? ' Remove a server to add another.' : ''}</p>
      {!full && (
        suggestions.length ? <ul className="server-comparison-suggestions">
          {suggestions.map(candidate => <li key={candidate.id}>
            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => update([...selected, candidate])}>
              Add {candidate.name}
            </button>
          </li>)}
        </ul> : <p>No matching servers. Try another name or an observed tool.</p>
      )}
      <div className="server-comparison-grid">
        {selected.map((candidate, i) => <EvidenceCard key={candidate.id} server={candidate}
          onRemove={i === 0 ? undefined : () => update(selected.filter(item => item.id !== candidate.id))} />)}
      </div>
      <label className="form-label mt-3" htmlFor="server-comparison-link">Share this comparison</label>
      <div className="d-flex flex-wrap gap-2">
        <input ref={shareInput} id="server-comparison-link" className="form-control server-comparison-link" readOnly value={shareUrl} />
        <button type="button" className="btn btn-outline-secondary" onClick={copy}>Copy link</button>
      </div>
      <p className="small mb-0" role="status">{copyStatus}</p>
    </section>
  );
};

export default ServerComparisonPanel;
