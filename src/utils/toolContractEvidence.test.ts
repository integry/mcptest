import { describe, expect, it } from 'vitest';
import { analyzeToolSurface } from './toolSurfaceAnalysis';
import {
  CONTRACT_EVIDENCE_MAX_BYTES, createToolContractEvidence, isToolContractEvidence, outputShapeAsSchema,
  reconcileToolContractEvidence, redactToolContractEvidence,
} from './toolContractEvidence';

const tool = (name: string, extra: Record<string, unknown> = {}) => ({ name, inputSchema: { type: 'object' }, ...extra });
const evidence = (tools: unknown[]) => analyzeToolSurface(tools).toolContractEvidence!;
const observed = (item: ReturnType<typeof evidence>['tools'][number]) => {
  if (item.output.status !== 'observed') throw new Error('Expected supported output schema');
  return outputShapeAsSchema(item.output.schema);
};

describe('bounded tool contract evidence', () => {
  it('keeps exact supported structural assertions and standard booleans, not metadata values', () => {
    const marker = 'private-fixture-value';
    const result = evidence([
      tool('search', {
        outputSchema: {
          type: 'object', additionalProperties: false, required: ['results'], description: marker,
          properties: {
            results: { type: 'array', items: { type: ['string', 'null'], examples: [marker] } },
            count: { type: 'integer', default: 132879435, title: marker },
          },
        },
        annotations: { readOnlyHint: true, idempotentHint: false, title: marker, custom: marker },
      }),
      tool('plain'),
    ]);
    expect(isToolContractEvidence(result)).toBe(true);
    expect(result.status).toBe('complete');
    expect(result.tools[0]).toEqual({ name: 'plain', output: { status: 'absent' }, behavior: { status: 'observed', hints: {} } });
    expect(observed(result.tools[1])).toEqual({
      type: 'object', additionalProperties: false, required: ['results'],
      properties: { count: { type: 'integer' }, results: { type: 'array', items: { type: ['null', 'string'] } } },
    });
    expect(result.tools[1].behavior).toEqual({ status: 'observed', hints: { readOnlyHint: true, idempotentHint: false } });
    expect(JSON.stringify(result)).not.toMatch(/private-fixture-value|132879435|custom|examples|default|description/);
  });

  it('does not silently lose unsupported assertions, invalid names or malformed hints', () => {
    const marker = 'private-literal-fixture';
    const result = evidence([
      tool('enum_output', { outputSchema: { type: 'object', properties: { field: { type: 'string', enum: [marker] } } } }),
      tool('reference', { outputSchema: { type: 'object', $ref: marker } }),
      tool('sensitive', { outputSchema: { type: 'object', properties: { access_token: { type: 'string' } } } }),
      tool('malformed', { outputSchema: null, annotations: { readOnlyHint: 'unknown' } }),
      tool('required_missing', { outputSchema: { type: 'object', required: ['notDeclared'] } }),
    ]);
    expect(result.status).toBe('partial');
    expect(result.tools.every(item => item.output.status === 'unknown')).toBe(true);
    expect(result.tools.find(item => item.name === 'malformed')?.behavior).toEqual({ status: 'unknown' });
    expect(JSON.stringify(result)).not.toMatch(/private-literal-fixture|access_token|notDeclared/);
    expect(isToolContractEvidence(result)).toBe(true);
  });

  it('distinguishes limits, incomplete discovery, unavailable discovery and unsafe names', () => {
    const deep = { type: 'object', properties: {} as Record<string, unknown> };
    let cursor = deep;
    for (let i = 0; i < 10; i++) {
      const child = { type: 'object', properties: {} };
      cursor.properties.child = child;
      cursor = child;
    }
    const result = evidence([tool('deep', { outputSchema: deep }), tool('duplicate'), tool('duplicate'), tool(' unsafe '), tool('retained')]);
    expect(result.status).toBe('partial');
    expect(result.tools.map(item => [item.name, item.output.status])).toEqual([['deep', 'truncated'], ['retained', 'absent']]);
    expect(evidence([])).toEqual({ version: 1, status: 'complete', tools: [] });
    expect(analyzeToolSurface({}).toolContractEvidence).toEqual({ version: 1, status: 'unavailable', tools: [] });
    expect(analyzeToolSurface({ tools: [tool('only-page')], incompleteDiscovery: ['tools'] }).toolContractEvidence?.status).toBe('partial');
    const bounded = createToolContractEvidence([tool('deep', { outputSchema: {
      type: 'object', properties: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`field${i}`, { type: 'string' }])),
    } })], 1, 'complete', 200);
    expect(bounded).toMatchObject({ status: 'partial', tools: [{ name: 'deep', output: { status: 'truncated' } }] });
    expect(new TextEncoder().encode(JSON.stringify(bounded)).length).toBeLessThanOrEqual(CONTRACT_EVIDENCE_MAX_BYTES);
  });

  it('holds complete claims when independent recorded counts, list status or retained names disagree', () => {
    const empty = evidence([]);
    const emptyMetrics = { toolCount: 0, validToolCount: 0, malformedToolCount: 0, toolListStatus: 'empty' };
    expect(reconcileToolContractEvidence(empty, emptyMetrics, { status: 'complete', tools: [] }).status).toBe('complete');
    for (const toolListStatus of ['missing', 'malformed', 'present']) {
      expect(reconcileToolContractEvidence(empty, { ...emptyMetrics, toolListStatus }, { status: 'unavailable', tools: [] }).status).toBe('partial');
    }
    const observed = evidence([tool('first'), tool('second')]);
    const metrics = { toolCount: 2, validToolCount: 2, malformedToolCount: 0, toolListStatus: 'present' };
    const partial = { status: 'partial', tools: [{ name: 'first' }] };
    expect(reconcileToolContractEvidence(observed, metrics, partial).status).toBe('complete');
    expect(reconcileToolContractEvidence(observed, metrics, undefined).status).toBe('complete');
    expect(reconcileToolContractEvidence(observed, { ...metrics, validToolCount: 1, malformedToolCount: 1 }, partial).status).toBe('partial');
    expect(reconcileToolContractEvidence(observed, { ...metrics, toolListStatus: 'empty' }, partial).status).toBe('partial');
    expect(reconcileToolContractEvidence(observed, { ...metrics, toolCount: 3 }, partial).status).toBe('partial');
    expect(reconcileToolContractEvidence(observed, { toolCount: 2 }, partial).status).toBe('partial');
    expect(reconcileToolContractEvidence(observed, metrics, { ...partial, tools: [{ name: 'third' }] }).status).toBe('partial');
    expect(reconcileToolContractEvidence(observed, metrics, { ...partial, tools: [{ name: 'first' }, { name: 'first' }] }).status).toBe('partial');
    expect(reconcileToolContractEvidence(observed, metrics, { ...partial, namesComplete: true }).status).toBe('partial');
  });

  it('rejects imported fabricated/contradictory claims and retains only unaffected rows when redacted', () => {
    const withSchema = evidence([tool('safe', { outputSchema: { type: 'object', properties: { field: { type: 'number' } } } }), tool('second')]);
    const duplicated = { ...withSchema, tools: [...withSchema.tools, withSchema.tools[0]] };
    expect(isToolContractEvidence(duplicated)).toBe(false);
    expect(isToolContractEvidence({ ...withSchema, status: 'unavailable' })).toBe(false);
    const unsafe = { ...withSchema, tools: [{ name: 'safe', output: { status: 'unknown' }, behavior: { status: 'unknown' } }] };
    expect(isToolContractEvidence(unsafe)).toBe(false);
    const redacted = redactToolContractEvidence(withSchema, name => name !== 'second', () => false);
    expect(redacted).toEqual({ version: 1, status: 'partial', tools: [{ name: 'safe', output: { status: 'unknown' }, behavior: { status: 'observed', hints: {} } }] });
    expect(isToolContractEvidence(redacted)).toBe(true);
  });
});
