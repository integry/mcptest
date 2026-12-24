import { describe, expect, it } from 'vitest';
import { createReleaseHandoff, readHandoffReport, releaseHandoffMarkdown, MAX_HANDOFF_BYTES } from './releaseHandoff';
import { handoffFixture } from './releaseHandoff.fixture';

const parse = (report: ReturnType<typeof handoffFixture>) => readHandoffReport(JSON.stringify(report));

describe('local release handoff', () => {
  it('uses the existing v2 schema and comparator but never emits untrusted strings', () => {
    const before = handoffFixture();
    const after = handoffFixture('2026-12-02T10:00:00.000Z');
    after.transport = { type: 'legacy-sse' };
    after.sections[0].evidence.push({ message: '![x](https://evil.invalid/secret)', metadata: { header: '<script>secret</script>' } });
    after.protocol!.version = 'secret-version|![x](https://evil.invalid/secret)';
    const result = createReleaseHandoff(parse(before), parse(after));
    expect(result.counts).toContainEqual({ label: 'Breaking', count: 1 });
    expect(new Set(result.rows.map(row => row.label)).size).toBe(result.rows.length);
    const text = releaseHandoffMarkdown(result);
    expect(text).toContain('Recorded endpoint strings match');
    expect(text).toContain('Browser');
    expect(text).toContain('2026-12-01T10:00:00.000Z');
    expect(text).toContain('2026-12-02T10:00:00.000Z');
    expect(text).toContain('Not recorded');
    expect(text).not.toMatch(/secret|https?:|<script>|evil\.invalid|private-target/);
    expect(JSON.stringify(result)).not.toMatch(/secret|https?:|private-target/);
  });

  it('does not present mixed browser and headless results as a drift verdict', () => {
    const before = handoffFixture();
    const after = handoffFixture('2026-12-02T10:00:00.000Z');
    after.sections[0].evidence[0].metadata = { evaluationRuntime: 'headless' };
    expect(createReleaseHandoff(parse(before), parse(after)).counts).toBeUndefined();
    expect(releaseHandoffMarkdown(createReleaseHandoff(parse(before), parse(after)))).toContain('Headless (CLI / CI)');
    after.sections[0].evidence[0].metadata = { route: 'direct' };
    expect(releaseHandoffMarkdown(createReleaseHandoff(parse(before), parse(after)))).toContain('| Recorded evaluator | Browser | Not recorded |');
    after.sections[0].evidence[0].metadata = { evaluationRuntime: 'browser' };
    after.sections[0].evidence.push({ message: 'other', metadata: { evaluationRuntime: 'headless' } });
    expect(createReleaseHandoff(parse(before), parse(after)).counts).toBeUndefined();
    after.sections[0].evidence = before.sections[0].evidence;
    after.sections[0].status = 'failed';
    after.sections[0].score.earned = null;
    expect(releaseHandoffMarkdown(createReleaseHandoff(parse(before), parse(after)))).toContain('| Recorded evaluator | Browser | Not recorded |');
  });

  it('omits drift counts if selected order, target appearance, route, or access is uncertain', () => {
    const before = handoffFixture();
    const after = handoffFixture('2026-12-02T10:00:00.000Z');
    expect(createReleaseHandoff(parse(after), parse(before)).comparison).toContain('baseline must precede');
    after.target.testedEndpoint = 'https://another.invalid/mcp';
    expect(createReleaseHandoff(parse(before), parse(after)).comparison).toContain('cannot be reliably matched');
    before.target.testedEndpoint = after.target.testedEndpoint = 'https://private-target.invalid/mcp?token=%5BREDACTED%5D';
    expect(createReleaseHandoff(parse(before), parse(after)).endpointRelation).toContain('identity is uncertain');
    before.target.testedEndpoint = after.target.testedEndpoint = 'https://private-target.invalid/mcp';
    after.capabilityInventory!.authentication = 'authenticated';
    expect(createReleaseHandoff(parse(before), parse(after)).counts).toBeUndefined();
    delete after.capabilityInventory;
    expect(createReleaseHandoff(parse(before), parse(after)).counts).toBeUndefined();
    after.capabilityInventory = before.capabilityInventory;
    after.provenance = { route: 'authenticated-proxy', proxyUsed: true };
    expect(createReleaseHandoff(parse(before), parse(after)).counts).toBeUndefined();
  });

  it('withholds counts when capability observation provenance is inconsistent', () => {
    const before = handoffFixture();
    const after = handoffFixture('2026-12-02T10:00:00.000Z');
    after.capabilityInventory!.provenance.testedEndpoint = 'https://other.invalid/mcp';
    expect(createReleaseHandoff(parse(before), parse(after)).comparison).toContain('capability observation provenance');
    after.capabilityInventory!.provenance.testedEndpoint = before.target.testedEndpoint;
    after.target.negotiatedEndpoint = 'https://other.invalid/mcp';
    expect(createReleaseHandoff(parse(before), parse(after)).counts).toBeUndefined();

    // Two reports can claim the same input but both carry unrelated observations.
    // Matching each other is not enough to establish the observation scope.
    delete after.target.negotiatedEndpoint;
    before.capabilityInventory!.provenance.testedEndpoint = after.capabilityInventory!.provenance.testedEndpoint = 'https://other.invalid/mcp';
    expect(createReleaseHandoff(parse(before), parse(after)).comparison).toContain('capability observation provenance');

    // Both reports explicitly recorded the same negotiated endpoint (path fallback).
    before.target.negotiatedEndpoint = after.target.negotiatedEndpoint = 'https://other.invalid/mcp';
    expect(createReleaseHandoff(parse(before), parse(after)).counts).toBeDefined();
  });

  it('requires observation chronology in addition to artifact generation chronology', () => {
    const before = handoffFixture('2026-12-01T10:00:00.000Z');
    const after = handoffFixture('2026-12-02T10:00:00.000Z');
    after.capabilityInventory!.observedAt = '2026-11-30T10:00:00.000Z';
    expect(createReleaseHandoff(parse(before), parse(after)).comparison).toContain('observation times');
    after.capabilityInventory!.observedAt = before.capabilityInventory!.observedAt;
    expect(createReleaseHandoff(parse(before), parse(after)).counts).toBeUndefined();
    // Headless runs can stamp generatedAt at the start; do not assume it postdates the observation.
    after.capabilityInventory!.observedAt = '2026-12-03T10:00:00.000Z';
    expect(createReleaseHandoff(parse(before), parse(after)).counts).toBeDefined();
    after.capabilityInventory!.observedAt = '2026-12-01T10:00:00.001Z';
    expect(createReleaseHandoff(parse(before), parse(after)).counts).toBeDefined();
  });

  it('rejects malformed, oversized, deeply nested, wide, and contradictory artifacts with fixed errors', () => {
    expect(() => readHandoffReport('{secret-token')).toThrow('not valid JSON');
    expect(() => readHandoffReport('é'.repeat(MAX_HANDOFF_BYTES / 2 + 1))).toThrow('1 MiB');
    expect(() => readHandoffReport('['.repeat(1_000) + '0' + ']'.repeat(1_000))).toThrow('structure limits');
    expect(() => readHandoffReport(JSON.stringify(Array(513).fill('secret')))).toThrow('structure limits');
    const invalid = { ...handoffFixture(), schemaVersion: 'secret-invalid' };
    expect(() => readHandoffReport(JSON.stringify(invalid))).toThrow('not a supported mcptest v2 JSON report');
    const duplicate = handoffFixture();
    duplicate.sections.push(duplicate.sections[0]);
    expect(() => parse(duplicate)).toThrow('not a supported mcptest v2 JSON report');
  });
});
