import type { CapabilityInventoryV1 } from '../types/capabilityInventory';
import type { EvaluationReport, EvaluationSection } from '../utils/evaluation';

interface ProtocolCoverageNoteProps {
  outcome: NonNullable<EvaluationReport['outcome']>;
  protocol?: EvaluationSection;
  transport: 'streamable-http' | 'legacy-sse' | 'unknown';
  inventory?: CapabilityInventoryV1;
  inventoryTitleId: string;
}

function readNegotiatedVersion(protocol?: EvaluationSection): string | undefined {
  if (!protocol || (protocol.status !== undefined && protocol.status !== 'evaluated')) return undefined;
  // A score or a version in challenge/transport diagnostics is not evidence
  // that the SDK negotiated the protocol successfully.
  for (const { metadata } of protocol.details) {
    if (!metadata || typeof metadata !== 'object') continue;
    const { protocolEra, protocolVersion } = metadata as Record<string, unknown>;
    if ((protocolEra === 'modern' || protocolEra === 'legacy') && typeof protocolVersion === 'string'
      && /^\d{4}-\d{2}-\d{2}$/.test(protocolVersion)) return protocolVersion;
  }
  return undefined;
}

function discoverySummary(inventory?: CapabilityInventoryV1): string {
  if (!inventory) return 'No list results recorded.';
  const lists = [inventory.tools, inventory.resources, inventory.resourceTemplates, inventory.prompts];
  if (lists.every(({ status }) => status === 'unavailable')) return 'List results unavailable.';
  if (lists.every(({ status }) => status === 'unsupported')) return 'List methods are unsupported.';
  const incomplete = lists.some(({ status, paginationComplete }) => (
    status === 'unavailable' || (status === 'partial' && !paginationComplete)
  ));
  const unsupported = lists.some(({ status }) => status === 'unsupported');
  if (incomplete && unsupported) return 'Some lists are incomplete; others are unsupported.';
  if (incomplete) return 'Some lists did not complete.';
  if (unsupported) return 'Lists checked; some methods are unsupported.';
  return 'List checks completed.';
}

export default function ProtocolCoverageNote({
  outcome, protocol, transport, inventory, inventoryTitleId,
}: ProtocolCoverageNoteProps) {
  const version = outcome === 'failed' || outcome === 'authorization-required' ? undefined : readNegotiatedVersion(protocol);
  const transportLabel = transport === 'streamable-http' ? 'Streamable HTTP' : transport === 'legacy-sse' ? 'legacy HTTP+SSE' : '';
  const negotiation = version
    ? 'Verified: MCP ' + version + (transportLabel ? ' over ' + transportLabel : '') + '.'
    : outcome === 'authorization-required' ? 'Not verified; authorization required.'
      : outcome === 'failed' ? 'Did not complete.' : 'No negotiation evidence recorded.';

  return (
    <section className="release-protocol-coverage" aria-labelledby="protocol-coverage-title">
      <h3 id="protocol-coverage-title">Protocol coverage</h3>
      <p><strong>Negotiation:</strong> {negotiation}</p>
      <p>
        <strong>Capability discovery:</strong> {discoverySummary(inventory)}
        {inventory && <> <a href={'#' + inventoryTitleId}>View list results</a>.</>}
      </p>
      <p><strong>Not verified here:</strong> change notifications, multi-step server forms, and schema-defined tool argument headers. Not verified does not mean unsupported.</p>
    </section>
  );
}
