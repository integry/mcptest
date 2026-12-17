import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CapabilityInventoryV1 } from '../types/capabilityInventory';
import type { EvaluationSection } from '../utils/evaluation';
import ProtocolCoverageNote from './ProtocolCoverageNote';

const protocol = (protocolVersion = '2026-07-28'): EvaluationSection => ({
  name: 'Core Protocol Adherence', description: 'Negotiation', score: 15, maxScore: 15,
  details: [{ text: 'Negotiated', metadata: { protocolEra: protocolVersion === '2026-07-28' ? 'modern' : 'legacy', protocolVersion } }],
});

function inventoryWith(
  tools: CapabilityInventoryV1['tools']['status'],
  prompts: CapabilityInventoryV1['prompts']['status'],
  paginationComplete = true
): CapabilityInventoryV1 {
  const list = (status: typeof tools) => ({
    status, observedCount: 0, retainedCount: 0, omittedCount: 0, paginationComplete: status !== 'unavailable', items: [],
  });
  return {
    version: 1, observedAt: '2026-12-17T00:00:00Z', provenance: { testedEndpoint: 'http://127.0.0.1:4180/mcp', route: 'direct' },
    authentication: 'unauthenticated', tools: list(tools), prompts: { ...list(prompts), paginationComplete },
    resources: list('complete'), resourceTemplates: list('complete'),
  };
}

const note = (overrides: Partial<Parameters<typeof ProtocolCoverageNote>[0]> = {}) => {
  const container = document.createElement('div');
  container.innerHTML = renderToStaticMarkup(
    <ProtocolCoverageNote outcome="scored" inventoryTitleId="release-capabilities-title" transport="streamable-http" {...overrides} />
  );
  return container;
};

describe('protocol coverage note', () => {
  it('states observed modern negotiation and links to completed list results, not advanced verification', () => {
    const view = note({ protocol: protocol(), inventory: inventoryWith('complete', 'complete') });
    expect(view.textContent).toContain('Negotiation: Verified: MCP 2026-07-28 over Streamable HTTP.');
    expect(view.textContent).toContain('Capability discovery: List checks completed.');
    expect(view.querySelector('a')?.getAttribute('href')).toBe('#release-capabilities-title');
    expect(view.textContent).toContain('Not verified here: change notifications, multi-step server forms, and schema-defined tool argument headers.');
    expect(view.textContent).toContain('Not verified does not mean unsupported.');
    expect(view.textContent).not.toContain('127.0.0.1');
  });

  it('preserves verified negotiation in a partial report and distinguishes incomplete from unsupported', () => {
    const view = note({ outcome: 'partial', protocol: protocol(), inventory: inventoryWith('unsupported', 'partial', false) });
    expect(view.textContent).toContain('Negotiation: Verified: MCP 2026-07-28');
    expect(view.textContent).toContain('Some lists are incomplete; others are unsupported.');
  });

  it('distinguishes unsupported methods from pagination and bounded display from an incomplete request', () => {
    const view = note({ protocol: protocol('2025-11-25'), transport: 'legacy-sse', inventory: inventoryWith('unsupported', 'partial') });
    expect(view.textContent).toContain('MCP 2025-11-25 over legacy HTTP+SSE');
    expect(view.textContent).toContain('Lists checked; some methods are unsupported.');
    expect(view.textContent).not.toContain('did not complete');
  });

  it.each([
    ['failed', 'Did not complete.'],
    ['authorization-required', 'Not verified; authorization required.'],
  ] as const)('does not imply negotiation or lists succeeded on a %s report', (outcome, expected) => {
    const view = note({ outcome, protocol: protocol() });
    expect(view.textContent).toContain(expected);
    expect(view.textContent).toContain('No list results recorded.');
    expect(view.textContent).not.toContain('Verified: MCP');
    expect(view.querySelector('a')).toBeNull();
  });

  it('does not infer negotiation from a score, a failed section, or arbitrary version text', () => {
    for (const candidate of [
      { ...protocol(), details: [] },
      { ...protocol(), status: 'failed' as const },
      protocol('not a protocol version'),
    ]) {
      expect(note({ protocol: candidate }).textContent).toContain('No negotiation evidence recorded.');
    }
  });
});
