import type { PublicReport } from './reportArtifact';

/** Synthetic, offline fixture. Secret-like strings deliberately exercise the
 * projection boundary; validity of the v2 shape does not imply sanitization. */
export const handoffFixture = (generatedAt = '2026-12-01T10:00:00.000Z'): PublicReport => {
  const section = {
    status: 'complete' as const, observedCount: 0, retainedCount: 0, omittedCount: 0,
    paginationComplete: true, items: [],
  };
  return {
    $schema: 'https://mcptest.io/schemas/report/v2.schema.json',
    artifactType: 'mcptest.report',
    schemaVersion: '2.0.0',
    generatedAt,
    generator: { name: 'mcptest', version: 'secret-version', commit: 'secret-commit' },
    target: { testedEndpoint: 'https://private-target.invalid/mcp' },
    provenance: { route: 'direct', proxyUsed: false },
    outcome: { status: 'partial', summary: 'secret-summary' },
    score: null,
    transport: { type: 'streamable-http' },
    protocol: { era: 'modern', version: '2026-07-28' },
    sections: [{
      id: 'protocol', name: 'secret-name', description: 'secret-description', status: 'evaluated',
      score: { earned: 15, maximum: 15 },
      evidence: [{
        message: 'secret-message', context: 'secret-context',
        metadata: { evaluationRuntime: 'browser', arguments: { token: 'secret-argument' }, result: 'secret-result' },
      }],
    }],
    capabilityInventory: {
      version: 1, observedAt: generatedAt, provenance: { route: 'direct', testedEndpoint: 'https://private-target.invalid/mcp' },
      authentication: 'unauthenticated',
      tools: { ...section }, resources: { ...section }, resourceTemplates: { ...section }, prompts: { ...section },
    },
  };
};
