// @vitest-environment node
import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeterministicTestPlanV1 } from '../types/deterministicTests';
import { runPlanExecution } from './runPlan';

const MARKER = 'private-fixture-value-173';
const VERSION = '2026-07-28';
const echo = {
  name: 'echo',
  description: 'Returns a supplied text.',
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: { type: 'object', properties: { message: { type: 'string' } }, required: ['message'], additionalProperties: false },
};
type Rpc = { id: string | number; method: string; params?: Record<string, any> };
type Reply = (rpc: Rpc, response: ServerResponse) => unknown | Promise<unknown>;
const DEFAULT_REPLY: Reply = rpc => rpc.method === 'tools/list'
  ? { tools: [echo] }
  : { content: [{ type: 'text', text: rpc.params?.arguments.message }] };

let dir: string;
let stdout: string;
let stderr: string;
let server: Server;
let endpoint: string;
let observed: Rpc[];
let requestedPaths: string[];
let responseHook: Reply;
let fetchGuard: ReturnType<typeof vi.spyOn>;

async function fixture(request: IncomingMessage, response: ServerResponse): Promise<void> {
  requestedPaths.push(request.url ?? '');
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const rpc = JSON.parse(Buffer.concat(chunks).toString()) as Rpc;
  observed.push(rpc);
  response.setHeader('Content-Type', 'application/json');
  if (request.url !== '/mcp') {
    response.writeHead(500).end('Unexpected path');
    return;
  }
  const result = rpc.method === 'server/discover' && responseHook === DEFAULT_REPLY
    ? { supportedVersions: [VERSION], capabilities: { tools: {} } }
    : await responseHook(rpc, response);
  if (response.writableEnded || response.destroyed) return;
  const body = result === undefined && rpc.method === 'server/discover'
    ? { supportedVersions: [VERSION], capabilities: { tools: {} } }
    : result;
  response.end(JSON.stringify({
    jsonrpc: '2.0', id: rpc.id,
    result: { ...body as object, resultType: 'complete',
      ...(rpc.method === 'tools/list' || rpc.method === 'server/discover' ? { ttlMs: 0, cacheScope: 'private' } : {}),
      _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'fixture', version: '1' } } },
  }));
}

const makePlan = (): DeterministicTestPlanV1 => ({
  version: '1.0.0', name: MARKER, serverUrl: endpoint, generatedAt: '2026-12-24T00:00:00Z',
  tools: [{ toolName: 'echo', safety: { writeCapable: false, destructive: false, reasons: [] }, cases: [{
    id: MARKER, toolName: 'echo', name: MARKER, kind: 'happy-path', selected: true,
    arguments: { message: MARKER }, assertions: [{ path: '$.content[0].text', operator: 'equals', value: MARKER }], timeoutMs: 1000,
  }] }],
});
const save = async (plan = makePlan()) => {
  const file = join(dir, 'fixture.json');
  await writeFile(file, JSON.stringify(plan));
  return file;
};
const run = async (plan = makePlan(), target = endpoint) => runPlanExecution([await save(plan), '--endpoint', target, '--confirm-read-only']);
const methods = () => observed.map(item => item.method);
const calls = () => observed.filter(item => item.method === 'tools/call');
const custom = (reply: Reply): Reply => (rpc, response) => rpc.method === 'server/discover' ? undefined : reply(rpc, response);

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mcptest-run-plan-'));
  observed = []; requestedPaths = []; responseHook = DEFAULT_REPLY;
  server = createServer((req, res) => void fixture(req, res).catch(() => { if (!res.writableEnded) res.writeHead(500).end(); }));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected test address');
  endpoint = `http://127.0.0.1:${address.port}/mcp`;
  stdout = ''; stderr = '';
  vi.spyOn(process.stdout, 'write').mockImplementation(chunk => { stdout += String(chunk); return true; });
  vi.spyOn(process.stderr, 'write').mockImplementation(chunk => { stderr += String(chunk); return true; });
  const originalFetch = globalThis.fetch;
  fetchGuard = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const req = new Request(input, init);
    if (req.url !== endpoint || req.redirect !== 'manual') throw new Error('Unexpected non-fixture traffic or redirect policy');
    return originalFetch(req);
  });
});

afterEach(async () => {
  try {
    expect(stdout + stderr).not.toContain(MARKER);
    expect(requestedPaths.every(path => path === '/mcp')).toBe(true);
  } finally {
    vi.restoreAllMocks();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});

describe('explicit plan execution through real stateless HTTP', () => {
  it('runs only selected live read-only cases and prints status/counts, not fixture data', async () => {
    const plan = makePlan();
    plan.tools[0].cases.push({ ...plan.tools[0].cases[0], id: 'unselected', selected: false, arguments: { message: '[REDACTED]' } });
    expect(await run(plan)).toBe(0);
    expect(methods()).toEqual(['server/discover', 'tools/list', 'tools/call']);
    expect(calls()[0].params?.arguments).toEqual({ message: MARKER });
    expect(stdout).toContain('1 selected; 1 unselected');
    expect(stdout).toContain('tool 1, case 1: passed; assertions 1/1');
    expect(stderr).toBe('');
  });

  it('returns a failing assertion without exposing received or expected values', async () => {
    responseHook = custom(rpc => rpc.method === 'tools/list' ? { tools: [echo] }
      : { content: [{ type: 'text', text: 'server-private-result' }] });
    expect(await run()).toBe(1);
    expect(calls()).toHaveLength(1);
    expect(stdout).toContain('failed; assertions 0/1');
    expect(stdout + stderr).not.toContain('server-private-result');
  });

  it('uses the live output contract instead of the captured schema and fails a broken result', async () => {
    const plan = makePlan();
    plan.tools[0].outputSchema = { type: 'object' };
    plan.tools[0].cases[0].assertions = [{ path: '$.structuredContent', operator: 'matches-output-schema' }];
    responseHook = custom(rpc => rpc.method === 'tools/list'
      ? { tools: [{ ...echo, outputSchema: { type: 'object', properties: { number: { type: 'integer' } }, required: ['number'] } }] }
      : { content: [], structuredContent: { number: MARKER } });
    expect(await run(plan)).toBe(1);
    expect(stdout).toContain('failed; assertions 0/1');
  });

  it('supports bounded complete pagination before starting calls', async () => {
    responseHook = custom(rpc => rpc.method === 'tools/list'
      ? rpc.params?.cursor ? { tools: [echo] } : { tools: [], nextCursor: 'second' }
      : { content: [{ type: 'text', text: MARKER }] });
    expect(await run()).toBe(0);
    expect(methods()).toEqual(['server/discover', 'tools/list', 'tools/list', 'tools/call']);
  });

  it('requires operator acknowledgment, exact explicit endpoint and selected cases before networking', async () => {
    expect(await runPlanExecution([await save(), '--endpoint', endpoint])).toBe(3);
    expect(await run(makePlan(), endpoint + '/elsewhere')).toBe(3);
    const plan = makePlan();
    plan.tools[0].cases[0].selected = false;
    expect(await run(plan)).toBe(3);
    expect(observed).toEqual([]);
    expect(fetchGuard).not.toHaveBeenCalled();
  });

  it.each([
    'https://user:password@example.test/mcp', 'https://example.test/mcp?token=secret',
    'https://example.test/mcp#fragment', 'https://@example.test/mcp',
    'http://example.test/mcp', 'http://127.1:1234/mcp', 'https://exa%6dple.test/mcp',
    'https://example.test\\@other.test/mcp', 'https://example.test:/mcp', 'http://127.0.0.1:00080/mcp',
  ])('refuses ambiguous or unsupported target syntax without networking: %s', async target => {
    const plan = { ...makePlan(), serverUrl: target };
    expect(await run(plan, target)).toBe(3);
    expect(fetchGuard).not.toHaveBeenCalled();
  });

  it.each(['saved write risk', 'redaction', 'secret-like key', 'error fixture', 'no assertions', 'timeout', 'oversized argument'] as const)(
    'blocks all calls, including a safe selected fixture, if a selected plan case has %s', async reason => {
      const plan = makePlan();
      const testCase = { ...plan.tools[0].cases[0], id: 'second', arguments: { message: MARKER } };
      if (reason === 'saved write risk') plan.tools[0].safety.writeCapable = true;
      if (reason === 'redaction') testCase.arguments.message = '[REDACTED]';
      if (reason === 'secret-like key') Object.assign(testCase.arguments, { api_key: MARKER });
      if (reason === 'error fixture') { testCase.kind = 'validation'; testCase.expectedError = 'validation'; }
      if (reason === 'no assertions') testCase.assertions = [];
      if (reason === 'timeout') testCase.timeoutMs = 60_000;
      if (reason === 'oversized argument') testCase.arguments.message = 'x'.repeat(17 * 1024);
      plan.tools[0].cases.push(testCase);
      expect(await run(plan)).toBe(1);
      expect(stdout).toContain('no tool calls were made');
      expect(fetchGuard).not.toHaveBeenCalled();
    },
  );

  it.each(['missing', 'readOnly', 'destructive', 'open world', 'inferred write', 'invalid arguments', 'header mirroring', 'missing output', 'remote ref'] as const)(
    'refuses execution when live preflight finds %s', async fault => {
      const plan = makePlan();
      const tool = structuredClone(echo);
      if (fault === 'readOnly') tool.annotations.readOnlyHint = false;
      if (fault === 'destructive') tool.annotations.destructiveHint = true;
      if (fault === 'open world') tool.annotations.openWorldHint = true;
      if (fault === 'inferred write') tool.description = 'Deletes an account.';
      if (fault === 'invalid arguments') plan.tools[0].cases[0].arguments = { unexpected: MARKER };
      if (fault === 'header mirroring') Object.assign(tool.inputSchema.properties.message, { 'x-mcp-header': 'message' });
      if (fault === 'missing output') plan.tools[0].outputSchema = { type: 'object' };
      if (fault === 'remote ref') Object.assign(tool.inputSchema.properties.message, { $ref: 'https://external.invalid/schema' });
      responseHook = custom(rpc => rpc.method === 'tools/list' ? { tools: fault === 'missing' ? [] : [tool] }
        : { content: [{ type: 'text', text: MARKER }] });
      expect(await run(plan)).toBe(1);
      expect(methods()).toEqual(['server/discover', 'tools/list']);
      expect(stdout).toContain('no tool calls were made');
    },
  );

  it.each(['duplicate tools', 'repeated cursor'] as const)('fails closed on %s', async fault => {
    responseHook = custom(rpc => rpc.method === 'tools/list'
      ? fault === 'duplicate tools' ? { tools: [echo, echo] } : { tools: [], nextCursor: 'repeat' } : {});
    expect(await run()).toBe(4);
    expect(calls()).toHaveLength(0);
  });

  it.each(['same origin', 'external origin'] as const)('does not follow %s redirects', async variant => {
    responseHook = (_rpc, response) => response.writeHead(307, {
      Location: variant === 'same origin' ? endpoint + '/redirected' : 'https://external.invalid/elsewhere',
    }).end();
    expect(await run()).toBe(4);
    expect(methods()).toEqual(['server/discover']);
    expect(stderr).toContain('redirect refused');
  });

  it('never retries or follows a redirected tool call', async () => {
    responseHook = custom((rpc, response) => {
      if (rpc.method === 'tools/list') return { tools: [echo] };
      response.writeHead(307, { Location: endpoint + '/elsewhere' }).end();
      return undefined;
    });
    expect(await run()).toBe(4);
    expect(methods()).toEqual(['server/discover', 'tools/list', 'tools/call']);
    expect(stderr).toContain('redirect refused');
  });

  it('does not make an implicit second call on a server-requested continuation', async () => {
    responseHook = custom((rpc, response) => {
      if (rpc.method === 'tools/list') return { tools: [echo] };
      response.end(JSON.stringify({
        jsonrpc: '2.0', id: rpc.id,
        result: { resultType: 'input_required', requestState: MARKER },
      }));
      return undefined;
    });
    expect(await run()).not.toBe(0);
    expect(calls()).toHaveLength(1);
  });

  it('aborts an overdue tool call and never starts the next selected case', async () => {
    const plan = makePlan();
    plan.tools[0].cases[0].timeoutMs = 250;
    plan.tools[0].cases.push({ ...plan.tools[0].cases[0], id: 'later', timeoutMs: 1000 });
    responseHook = custom(async (rpc, response) => {
      if (rpc.method === 'tools/list') return { tools: [echo] };
      await new Promise(resolve => setTimeout(resolve, 750));
      if (!response.destroyed) response.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { content: [] } }));
      return undefined;
    });
    expect(await run(plan)).toBe(4);
    expect(methods()).toEqual(['server/discover', 'tools/list', 'tools/call']);
    expect(stdout).toContain('1 not run');
  });

  it.each([
    ['standalone provider shape', ['ghp', '_', 'X'.repeat(30)].join('')],
    ['standalone JWT shape', ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'a'.repeat(32)].join('.')],
    ['encoded credential query key', 'https://external.invalid/resource?%74oken=' + MARKER],
  ])('refuses %s in a neutral fixture field before any network request', async (_label, secret) => {
    const plan = makePlan();
    plan.tools[0].cases[0].arguments = { message: secret };
    plan.tools[0].cases[0].assertions = [{ path: '$.content[0].text', operator: 'exists' }];
    expect(await run(plan)).toBe(1);
    expect(fetchGuard).not.toHaveBeenCalled();
    expect(stdout + stderr).not.toContain(secret);
  });

  it('refuses a credential-shaped argument key as well as a value', async () => {
    const key = ['ghp', '_', 'X'.repeat(30)].join('');
    const plan = makePlan();
    plan.tools[0].cases[0].arguments = { [key]: 'fixture' };
    expect(await run(plan)).toBe(1);
    expect(fetchGuard).not.toHaveBeenCalled();
    expect(stdout + stderr).not.toContain(key);
  });

  it('rejects 51 selected assertions before networking; does not truncate 50', async () => {
    const plan = makePlan();
    plan.tools[0].cases[0].assertions = Array.from({ length: 51 }, () => ({ path: '$', operator: 'exists' as const }));
    expect(await run(plan)).toBe(1);
    expect(fetchGuard).not.toHaveBeenCalled();
    expect(stdout).toContain('case assertion count limit exceeded');
    plan.tools[0].cases[0].assertions.pop();
    expect(await run(plan)).toBe(0);
    expect(calls()).toHaveLength(1);
    expect(stdout).toContain('assertions 50/50');
  });

  it.each([true, false])('fails closed on a nested uniqueItems=%s output contract only when enabled', async uniqueItems => {
    const plan = makePlan();
    const schema = { type: 'object', properties: { values: { type: 'array', uniqueItems, items: { type: 'integer' } } }, required: ['values'] };
    plan.tools[0].cases[0].assertions = [{ path: '$.structuredContent', operator: 'matches-output-schema' }];
    responseHook = custom(rpc => rpc.method === 'tools/list'
      ? { tools: [{ ...echo, outputSchema: schema }] } : { content: [], structuredContent: { values: [1, 2] } });
    expect(await run(plan)).toBe(uniqueItems ? 1 : 0);
    expect(calls()).toHaveLength(uniqueItems ? 0 : 1);
  });

  it('refuses a live input schema with nested uniqueItems before sending even tiny valid arguments', async () => {
    const plan = makePlan();
    plan.tools[0].cases[0].arguments = { values: [1, 2] };
    const schema = { type: 'object', properties: { values: { type: 'array', uniqueItems: true, items: { type: 'integer' } } }, required: ['values'] };
    responseHook = custom(rpc => rpc.method === 'tools/list' ? { tools: [{ ...echo, inputSchema: schema }] } : {});
    expect(await run(plan)).toBe(1);
    expect(calls()).toHaveLength(0);
  });

  it('does not expose malformed tool JSON or server-provided credential shapes in diagnostics', async () => {
    const secret = ['ghp', '_', 'X'.repeat(30)].join('');
    responseHook = custom((rpc, response) => {
      if (rpc.method === 'tools/list') return { tools: [echo] };
      response.end('malformed {' + MARKER + secret);
      return undefined;
    });
    expect(await run()).not.toBe(0);
    expect(calls()).toHaveLength(1);
    expect(stdout + stderr).not.toContain(secret);
  });

  it('refuses authentication without visiting advertised OAuth metadata', async () => {
    responseHook = (_rpc, response) => response.writeHead(401, {
      'WWW-Authenticate': 'Bearer resource_metadata="https://external.invalid/oauth"',
    }).end(MARKER);
    expect(await run()).toBe(2);
    expect(methods()).toEqual(['server/discover']);
  });

  it('stops when the response is too large instead of parsing arbitrary data', async () => {
    responseHook = custom((rpc, response) => {
      if (rpc.method === 'tools/list') return response.end('x'.repeat(513 * 1024));
      return undefined;
    });
    expect(await run()).toBe(4);
    expect(stderr).toContain('response size limit exceeded');
    expect(calls()).toHaveLength(0);
  });

  it('refuses an SSE response before any tool call', async () => {
    responseHook = custom((rpc, response) => {
      if (rpc.method === 'tools/list') response.writeHead(200, { 'Content-Type': 'text/event-stream' }).end('data: ' + MARKER);
      return undefined;
    });
    expect(await run()).toBe(4);
    expect(calls()).toHaveLength(0);
  });

  it.each([
    ['normal', ['scripts/mcptest.ts', '--quiet']],
    ['preserved separators', ['--script', 'scripts/mcptest.ts', '--', '--output-dir', 'reports', '--']],
  ] as const)('rejects misplaced plan run in %s mode with all networking denied', async (_label, scriptArgs) => {
    const guard = join(dir, 'offline.cjs');
    await writeFile(guard, `
      const deny = () => { process.stderr.write('Unexpected network request'); process.exit(91); };
      globalThis.fetch = deny;
      require('node:net').Socket.prototype.connect = deny;
    `);
    const cli = createRequire(import.meta.url).resolve('vite-node/cli');
    await expect(promisify(execFile)(process.execPath, [
      '--require', guard, cli, ...scriptArgs, 'plan', 'run', 'docs/examples/echo-plan.json',
    ], { timeout: 15_000 })).rejects.toMatchObject({
      code: 3,
      stderr: expect.stringContaining('Invalid command order.'),
      stdout: '',
    });
    expect(observed).toEqual([]);
  }, 20_000);

  it.each([
    ['normal', ['scripts/mcptest.ts']],
    ['preserved separators', ['--script', 'scripts/mcptest.ts', '--', '--']],
  ] as const)('executes the real CLI entry in %s mode with a network guard', async (_label, scriptArgs) => {
    const guard = join(dir, 'guard.cjs');
    await writeFile(guard, `
      const original = globalThis.fetch;
      globalThis.fetch = (input, init) => {
        const request = new Request(input, init);
        if (request.url !== ${JSON.stringify(endpoint)} || request.redirect !== 'manual') throw new Error('Unexpected network request');
        return original(request);
      };
    `);
    const cli = createRequire(import.meta.url).resolve('vite-node/cli');
    const result = await promisify(execFile)(process.execPath, [
      '--require', guard, cli, ...scriptArgs, 'plan', 'run', await save(), '--endpoint', endpoint, '--confirm-read-only',
    ], { timeout: 15_000 });
    expect(result.stdout).toContain('Plan results: 1 passed');
    expect(result.stdout + result.stderr).not.toContain(MARKER);
    expect(methods()).toEqual(['server/discover', 'tools/list', 'tools/call']);
  }, 20_000);
});
