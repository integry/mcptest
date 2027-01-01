// @vitest-environment node
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { classifyActionTarget, parseActionInputs, renderActionSummary, runGitHubAction, updatePullRequestComment } from './githubAction';
import { createPublicReport, parsePublicReportJson, type PublicReport } from '../utils/reportArtifact';
import { analyzeToolSurface } from '../utils/toolSurfaceAnalysis';

const env = { MCPTEST_ACTION_ENDPOINTS: 'https://example.com/mcp\r\nhttps://example.com/sse' };
const report = (tools: string[] = []): PublicReport => ({
  generatedAt: '2026-10-25T00:00:00Z', target: { testedEndpoint: 'https://example.com/mcp' },
  releaseDecision: { status: 'ready', priorities: [{ title: 'Header missing', severity: 'medium', referenceUrl: 'https://mcptest.io/learn/mcp-transport-diagnostics-reference#transport-accept' }] },
  compatibility: { assessments: { chatgpt: { status: 'compatible' }, 'codex-cli': { status: 'unknown' } } },
  toolSurfaceAnalysis: { toolDefinitions: { status: 'complete', tools: tools.map(name => ({ name, inputSchema: { type: 'object' } })) } },
} as unknown as PublicReport);

describe('GitHub Action inputs and release policy', () => {
  it('uses CLI newline parsing, secret references and opt-in probes', () => {
    const parsed = parseActionInputs({ ...env, MCPTEST_ACTION_BEARER: 'TOKEN', TOKEN: 'a-secret', MCPTEST_ACTION_CLIENTS: 'claude-code, codex-cli\nchatgpt', MCPTEST_ACTION_SESSION: 'true' });
    expect(parsed.argv).toContain('--session-resilience');
    expect(parsed.argv).toContain('TOKEN');
    expect(parsed.argv.join(' ')).not.toContain('a-secret');
    expect(parsed.clients).toEqual(['claude-code', 'codex-cli', 'chatgpt']);
    expect(parseActionInputs(env)).toMatchObject({ baseline: 'none', failOn: 'blocked', publish: false, comment: true });
  });
  it('re-lists tools by default and passes the opt-out to the CLI', () => {
    expect(parseActionInputs(env).argv).not.toContain('--no-tool-list-consistency');
    expect(parseActionInputs({ ...env, MCPTEST_ACTION_TOOL_LIST_CONSISTENCY: 'true' }).argv).not.toContain('--no-tool-list-consistency');
    expect(parseActionInputs({ ...env, MCPTEST_ACTION_TOOL_LIST_CONSISTENCY: 'false' }).argv).toContain('--no-tool-list-consistency');
    expect(() => parseActionInputs({ ...env, MCPTEST_ACTION_TOOL_LIST_CONSISTENCY: 'off' })).toThrow();
  });
  it('does not treat a baseline obtained with a different access state as a removal', () => {
    const withAccess = (value: PublicReport, authentication: 'authenticated' | 'unauthenticated') => (
      { ...value, capabilityInventory: { authentication } } as unknown as PublicReport
    );
    const changed = classifyActionTarget(withAccess(report(), 'unauthenticated'), withAccess(report(['private_tool']), 'authenticated'), []);
    expect(changed.changes?.counts.breaking).toBe(0);
    expect(changed.changes?.counts.risky).toBe(1);
    expect(changed.decision).toBe('review');
    expect(changed.changes?.limitations.join(' ')).toContain('obtained authenticated and the later one unauthenticated');
    const same = classifyActionTarget(withAccess(report(), 'authenticated'), withAccess(report(['private_tool']), 'authenticated'), []);
    expect(same.decision).toBe('blocked');
    // The context-cost comparison agrees: no removal across access scopes.
    expect(changed.contextCost?.tools.filter(tool => tool.status !== 'changed')).toEqual([]);
    expect(changed.contextCost?.complete).toBe(false);
    expect(changed.contextCost?.limitation).toContain('cover different access scopes');
    expect(renderActionSummary([changed], changed.decision)).not.toContain('private\\_tool: removed');
    expect(same.contextCost?.tools.map(tool => `${tool.name}:${tool.status}`)).toEqual(['private_tool:removed']);
  });
  it('shows the tool list consistency result in the summary', () => {
    const toolListConsistency = {
      version: 1, status: 'inconsistent', authentication: 'unauthenticated', route: 'direct', transportType: 'streamable-http',
      requestedSamples: 3, distinctHashes: 2,
      samples: [{ index: 1, connection: 'evaluation', status: 'complete', hash: 'sha256:a' }, { index: 2, connection: 'fresh', status: 'complete', hash: 'sha256:b' }],
      differences: [{ tool: 'fetch', kind: 'presence', presentIn: [1], absentIn: [2], changedFields: [] }],
    };
    const value = { ...report(), sections: [{ id: 'toolListConsistency', evidence: [{ message: 'x', metadata: { toolListConsistency } }] }] } as unknown as PublicReport;
    const summary = renderActionSummary([{ report: value, decision: 'review' }], 'review');
    expect(summary).toContain('Tool list consistency: ⚠ finding');
    expect(summary).toContain('fetch: listed by request 1, missing from request 2');
    const passed = { ...toolListConsistency, status: 'consistent', distinctHashes: 1, differences: [] };
    const passing = { ...report(), sections: [{ id: 'toolListConsistency', evidence: [{ message: 'x', metadata: { toolListConsistency: passed } }] }] } as unknown as PublicReport;
    expect(renderActionSummary([{ report: passing, decision: 'ready' }], 'ready')).toContain('Tool list consistency: ✓ passed');
  });
  it.each([
    { MCPTEST_ACTION_FAIL_ON: 'ready' }, { MCPTEST_ACTION_CLIENTS: 'imaginary-client' },
    { MCPTEST_ACTION_SESSION: 'yes' }, { MCPTEST_ACTION_PUBLISH: '1' },
    { MCPTEST_ACTION_BEARER: 'literal-token-value' },
    { MCPTEST_ACTION_ENDPOINTS: 'https://example.com/mcp?token=secret' },
    { MCPTEST_ACTION_BEARER: 'TOKEN', TOKEN: 'secret', MCPTEST_ACTION_API_KEY: 'KEY', KEY: 'key' },
  ])('rejects invalid or unsafe inputs', input => {
    expect(() => parseActionInputs({ ...env, ...input })).toThrow();
  });
  it('blocks removed tools, classifies additive changes and requires selected clients', () => {
    const result = classifyActionTarget(report(), report(['old_tool']), []);
    expect(result.decision).toBe('blocked');
    expect(result.changes?.counts.breaking).toBe(1);
    expect(classifyActionTarget(report(['new']), report(), []).changes?.counts.safe).toBe(1);
    expect(classifyActionTarget(report(), undefined, ['codex-cli']).decision).toBe('unknown');
  });
  it('detects removals from redacted schemas only when the name inventories are complete', () => {
    const before = report(['old_tool', 'retained']);
    const after = report(['retained']);
    for (const value of [before, after]) {
      Object.assign(value.toolSurfaceAnalysis!.toolDefinitions, { status: 'partial', namesComplete: true });
    }
    const target = classifyActionTarget(after, before, []);
    expect(target).toMatchObject({ decision: 'blocked', comparison: 'partial' });
    expect(target.changes?.counts.breaking).toBe(1);
    expect(renderActionSummary([target], 'blocked')).toContain('Schema comparison could not run');
    const unchanged = classifyActionTarget(after, after, []);
    expect(unchanged.decision).toBe('unknown');
    expect(renderActionSummary([unchanged], 'unknown')).toContain('breaking count is unknown');
    const complete = report(['retained']);
    complete.toolSurfaceAnalysis!.toolDefinitions.tools[0].description = 'Retained tool guidance';
    expect(classifyActionTarget(complete, before, []).changes?.counts).toEqual({ breaking: 1, risky: 0, safe: 0 });
    before.toolSurfaceAnalysis!.toolDefinitions.namesComplete = false;
    expect(classifyActionTarget(after, before, [])).toMatchObject({ decision: 'unknown', comparison: 'unavailable', changes: undefined });
  });
  it('preserves known name removals when imported optional contract evidence disagrees with the baseline', () => {
    const evaluated = createPublicReport({
      serverUrl: 'https://example.com/mcp', outcome: 'scored', finalScore: 15,
      sections: { protocol: { name: 'Protocol', description: 'Negotiation', score: 15, maxScore: 15,
        details: [{ text: 'Negotiated', metadata: { protocolEra: 'modern', protocolVersion: '2026-07-28', endpoint: 'https://example.com/mcp', route: 'direct' } }] } },
      toolSurfaceAnalysis: analyzeToolSurface([{ name: 'retained', inputSchema: { type: 'object' } }]),
    }, { generatedAt: '2026-10-25T00:00:00Z' });
    expect(evaluated.toolSurfaceAnalysis?.toolContractEvidence?.status).toBe('complete');
    Object.assign(evaluated.toolSurfaceAnalysis!.toolDefinitions!, { status: 'partial', namesComplete: true });
    const baseline = structuredClone(evaluated);
    baseline.toolSurfaceAnalysis!.toolDefinitions!.tools.push({ name: 'old_tool', inputSchema: { type: 'object' } });
    const current = parsePublicReportJson(JSON.stringify(evaluated));
    const before = parsePublicReportJson(JSON.stringify(baseline));
    expect(before.toolSurfaceAnalysis?.toolContractEvidence?.status).toBe('partial');
    expect(before.toolSurfaceAnalysis?.toolDefinitions).toEqual(baseline.toolSurfaceAnalysis?.toolDefinitions);
    expect(current.toolSurfaceAnalysis?.toolContractEvidence?.status).toBe('complete');
    const target = classifyActionTarget(current, before, []);
    expect(target).toMatchObject({ decision: 'blocked', comparison: 'partial' });
    expect(target.changes?.counts.breaking).toBe(1);
    expect(renderActionSummary([target], target.decision)).toContain('Schema comparison could not run');
    baseline.toolSurfaceAnalysis!.toolDefinitions!.namesComplete = false;
    expect(classifyActionTarget(current, parsePublicReportJson(JSON.stringify(baseline)), [])).toMatchObject({
      decision: 'unknown', comparison: 'unavailable', changes: undefined,
    });
  });

  it('reports an unknown breaking count when action configuration or baseline loading fails', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mcptest-failed-action-'));
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const outputs = join(dir, 'outputs');
      const summary = join(dir, 'summary');
      expect(await runGitHubAction({ ...env, GITHUB_WORKSPACE: dir, GITHUB_OUTPUT: outputs,
        GITHUB_STEP_SUMMARY: summary, MCPTEST_ACTION_BASELINE: 'missing.json', MCPTEST_ACTION_COMMENT: 'false' })).toBe(1);
      expect(await readFile(outputs, 'utf8')).toContain('decision=unknown\nbreaking-count=unknown');
      expect(await readFile(summary, 'utf8')).toContain('comparison could not run');
    } finally {
      stderr.mockRestore();
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('does not claim comparison success for incomplete tool lists or unrelated endpoints', () => {
    const incomplete = report();
    delete incomplete.toolSurfaceAnalysis;
    expect(classifyActionTarget(report(), incomplete, []).decision).toBe('unknown');
    const unrelated = report();
    unrelated.target.testedEndpoint = 'https://other.example/mcp';
    expect(() => classifyActionTarget(report(), unrelated, [])).toThrow('Baseline endpoint');
  });
});

describe('compact summary and sticky comment', () => {
  it('renders client verdicts, grouped changes and trusted reference links', () => {
    const target = classifyActionTarget(report(), report(['old_tool']), []);
    const markdown = renderActionSummary([target], 'blocked', true);
    expect(markdown).toContain('mcptest: blocked — gate failed');
    expect(markdown).toContain('| chatgpt | compatible |');
    expect(markdown).toContain('old\\_tool');
    expect(markdown).toContain('#removing-or-renaming-a-tool');
    expect(markdown).toContain('#transport-accept');
    expect(markdown).toContain('Output schemas were not recorded');
  });
  it('redacts credential patterns and escapes server-controlled Markdown', () => {
    const malicious = report(['<script>|@everyone']);
    malicious.releaseDecision!.priorities[0].title = 'Bearer super-secret-token <script>|';
    malicious.releaseDecision!.priorities[0].referenceUrl = 'https://evil.example/steal';
    const markdown = renderActionSummary([classifyActionTarget(malicious, report(), [])], 'blocked');
    expect(markdown).not.toContain('super-secret-token');
    expect(markdown).not.toContain('evil.example');
    expect(markdown).not.toContain('<script>');
  });
  it('updates only the bot marker and gracefully skips a fork-like 403', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mcptest-comment-'));
    try {
      const eventPath = join(dir, 'event.json');
      await writeFile(eventPath, JSON.stringify({ pull_request: { number: 42, head: { repo: { fork: true } } } }));
      const commentEnv = { GITHUB_EVENT_PATH: eventPath, GITHUB_EVENT_NAME: 'pull_request', GITHUB_REPOSITORY: 'owner/repo', MCPTEST_ACTION_GITHUB_TOKEN: 'github-only-token' };
      const denied = vi.fn(async () => new Response('', { status: 403 }));
      expect(await updatePullRequestComment('body', commentEnv, denied)).toBe('skipped');
      const fetcher = vi.fn().mockResolvedValueOnce(Response.json([
        { id: 1, body: '<!-- mcptest-release-gate -->', user: { login: 'someone' } },
        { id: 2, body: '<!-- mcptest-release-gate --> old', user: { login: 'github-actions[bot]' } },
      ])).mockResolvedValueOnce(Response.json({ id: 2 }));
      expect(await updatePullRequestComment('new body', commentEnv, fetcher)).toBe('updated');
      expect(fetcher.mock.calls[1][0]).toContain('/issues/comments/2');
      expect(fetcher.mock.calls[1][1]).toMatchObject({ method: 'PATCH', body: JSON.stringify({ body: 'new body' }) });
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
