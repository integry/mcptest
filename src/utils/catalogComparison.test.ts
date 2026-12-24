import { describe, expect, it } from 'vitest';
import { getCatalogServerById, getCatalogServers } from './catalogUtils';
import { compareServerEvidence, comparisonPath, resolveComparisonServers, sectionEvidence } from './catalogComparison';
import { renderServerActions } from './serverNextSteps';

const server = (id: string) => getCatalogServerById(id)!;
const NOW = Date.parse('2026-12-24T00:00:00Z');

describe('catalog comparison evidence', () => {
  it('only shares up to three exact canonical ids, anchors the current server and drops arbitrary urls', () => {
    const ids = resolveComparisonServers(server('context7'),
      new URLSearchParams('compare=context7&compare=https%3A%2F%2Fsecret.invalid%2Ftoken&token=secret&compare=github&compare=GITHUB&compare=exa&compare=asana'), getCatalogServers());
    expect(ids.map(({ id }) => id)).toEqual(['context7', 'github', 'exa']);
    expect(comparisonPath(ids)).toBe('/servers/context7/?compare=context7&compare=github&compare=exa');
    expect(renderServerActions(server('context7'))).toContain('href="/servers/context7/?compare=context7">Compare servers</a>');
  });
  it('keeps declared auth separate from the raw probe and dates historical evidence', () => {
    const context = server('context7');
    const evidence = compareServerEvidence({ ...context, declaredAuthType: 'api-key', authType: 'api-key', catalogProbeOutcome: 'catalog-negotiated',
      checkedAt: '2026-12-01T10:00:00Z' }, NOW);
    expect(evidence).toMatchObject({
      declaredAuth: 'API key', outcome: 'MCP negotiation completed', stale: true, checkedAt: '2026-12-01T10:00:00.000Z',
    });
    const github = compareServerEvidence({ ...context, declaredAuthType: 'oauth', catalogProbeOutcome: 'catalog-auth-challenge', checkedAt: '2026-12-23T00:00:00Z' }, NOW);
    expect(github.outcome).toContain('Authentication challenge received');
    expect(github.stale).toBe(false);
    expect(github.declaredAuth).toBe('OAuth 2.1');
    const undated = compareServerEvidence({ ...context, checkedAt: undefined, capabilityInventory: undefined }, NOW);
    expect(undated).toMatchObject({ outcome: 'No dated connection probe', observedTransport: 'Not observed', inventory: undefined });
  });
  it('attributes declarations to the actual catalog listing source, not a presumed publisher', () => {
    const source = (id: string) => compareServerEvidence(server(id), NOW).listingSource;
    expect(source('context7')).toBe('Publisher source');
    expect(source('anthropic-economic-index')).toBe('Client directory listing');
    expect(source('vercel')).toBe('MCP Registry listing');
    expect(source('borghq-odin')).toBe('Community submission');
    expect(source('yahoo-finance')).toBe('Community listing');
  });
  it('never equates partial or absent snapshots to unsupported capabilities', () => {
    const base = { observedCount: 6, retainedCount: 3, omittedCount: 3, paginationComplete: false, items: [] };
    expect(sectionEvidence({ ...base, status: 'partial' })).toBe('3 retained of 6 observed; partial snapshot');
    expect(sectionEvidence({ ...base, status: 'complete' })).toContain('partial snapshot');
    expect(sectionEvidence({ ...base, status: 'unavailable' })).toBe('Not observed (unavailable)');
    expect(sectionEvidence({ ...base, status: 'unsupported' })).toBe('Not advertised in this snapshot');
    const fixture = compareServerEvidence(server('context7'), NOW);
    expect(fixture.inventory?.examples).toContain('resolve-library-id');
    expect(fixture.inventory?.old).toBe(true);
  });
  it('does not expose credentials or unsafe endpoint links, even from recorded data', () => {
    const context = server('context7');
    const fakeToken = 'ghp_' + 'S'.repeat(36);
    for (const url of ['https://user:DO_NOT_REFLECT@public.dev/mcp', 'https://public.dev/mcp?token=DO_NOT_REFLECT', 'https://localhost/mcp',
      `https://public.dev/mcp/${fakeToken}`, `https://public.dev/mcp/%67%68%70%5f${'S'.repeat(36)}`]) {
      const inventory = context.capabilityInventory!;
      const evidence = compareServerEvidence({
        ...context, validatedUrl: url, browserUrl: undefined, url,
        capabilityInventory: { ...inventory, provenance: { ...inventory.provenance, testedEndpoint: url }, tools: { ...inventory.tools, items: [{ name: fakeToken }, ...inventory.tools.items] } },
      }, NOW);
      expect(evidence).toMatchObject({ probeEndpoint: undefined, probeEndpointWithheld: true, links: undefined, inventory: { endpoint: undefined } });
      expect(JSON.stringify(evidence)).not.toContain('DO_NOT_REFLECT');
      expect(JSON.stringify(evidence)).not.toContain('S'.repeat(36));
      expect(evidence.profilePath).toBe('/servers/context7/');
    }
  });
});
