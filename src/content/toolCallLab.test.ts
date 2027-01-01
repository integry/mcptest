// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleFixtureRequest } from '../../cloudflare-worker/src/fixtures.js';
import { fixtureTestEnv } from '../../cloudflare-worker/src/fixtureTestEnv.js';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { PUBLIC_FIXTURE_STATELESS_VERSION } from '../data/publicFixtures';
import {
  exchangeLab, inspectLab, labOutcome, LAB_SCENARIOS, makeLabRequest, TOOL_CALL_LAB_PATH,
} from './toolCallLab';
import ToolCallLab from '../components/docs/ToolCallLab';

const ORIGIN = 'https://mcptest.io';

function fixtureFetch() {
  const { FIXTURE_STATE } = fixtureTestEnv();
  const store = FIXTURE_STATE.get(FIXTURE_STATE.idFromName(ORIGIN + '/echo-stateless'));
  return vi.fn<typeof fetch>(async (path, init) => {
    expect(path).toBe(TOOL_CALL_LAB_PATH);
    expect(init).toMatchObject({ method: 'POST', mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-store' });
    expect(new Headers(init?.headers).get('authorization')).toBeNull();
    expect(new Headers(init?.headers).get('cookie')).toBeNull();
    const response = await handleFixtureRequest(new Request(ORIGIN + path, init), { store });
    if (!response) throw new Error('Missing local fixture handler');
    return response;
  });
}
const methodOf = (init?: RequestInit): string => JSON.parse(String(init?.body)).method;
const methods = (fetcher: ReturnType<typeof fixtureFetch>) => fetcher.mock.calls.map(([, init]) => methodOf(init));

afterEach(() => vi.restoreAllMocks());

describe('first tool call lab uses the actual first-party fixture', () => {
  it('renders the safe disabled first action before hydration, without contacting any server', () => {
    const blocked = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No fetch during render'));
    const html = renderToStaticMarkup(React.createElement(MemoryRouter, null, React.createElement(ToolCallLab)));
    expect(html).toContain('Discover &amp; list tools');
    expect(html).toContain('disabled=""');
    expect(html).toContain('No discovery request sent yet.');
    expect(html).toContain('0/2 verified experiments');
    expect(html).toContain('href="/docs/testing-guide"');
    expect(html).toContain('href="/learn/test-remote-mcp-server-in-ci"');
    expect(html).toContain('aria-label="Discover and inspect"');
    expect(blocked).not.toHaveBeenCalled();
  });

  it('discovers and lists only, then matches the real valid and invalid fixture responses on separate calls', async () => {
    const blocked = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No public network'));
    const fetcher = fixtureFetch();
    const signal = new AbortController().signal;
    const inspected = await inspectLab(signal, fetcher);
    expect(methods(fetcher)).toEqual(['server/discover', 'tools/list']);
    expect(inspected.discovery.body.result).toMatchObject({ supportedVersions: [PUBLIC_FIXTURE_STATELESS_VERSION] });
    expect(inspected.inputSchema).toMatchObject({
      type: 'object', required: ['a', 'b'], properties: { a: { type: 'number' }, b: { type: 'number' } },
    });
    expect(inspected.outputSchema).toMatchObject({ required: ['sum'], properties: { sum: { type: 'number' } } });

    const valid = await exchangeLab('numbers', signal, fetcher);
    expect(valid.body.result).toMatchObject({
      content: [{ type: 'text', text: '5' }], structuredContent: { sum: 5 }, resultType: 'complete',
    });
    expect(labOutcome(valid)).toBe(LAB_SCENARIOS.numbers.expected);
    const invalid = await exchangeLab('string', signal, fetcher);
    expect(invalid.status).toBe(200);
    expect(invalid.body.error).toMatchObject({
      code: -32602, message: 'Invalid params for tool add',
      data: { errors: [{ path: '/a', message: 'expected number' }] },
    });
    expect(labOutcome(invalid)).toBe(LAB_SCENARIOS.string.expected);
    expect(methods(fetcher)).toEqual(['server/discover', 'tools/list', 'tools/call', 'tools/call']);
    expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body)).params.arguments).toEqual({ a: 2, b: 3 });
    expect(JSON.parse(String(fetcher.mock.calls[3][1]?.body)).params.arguments).toEqual({ a: '2', b: 3 });
    expect(blocked).not.toHaveBeenCalled();
  });

  it('does not send a list or call after a cancelled discovery', async () => {
    const controller = new AbortController();
    const actual = fixtureFetch();
    const fetcher: typeof fetch = async (path, init) => {
      const result = await actual(path, init);
      controller.abort();
      return result;
    };
    await expect(inspectLab(controller.signal, fetcher)).rejects.toThrow('cancelled');
    expect(methods(actual)).toEqual(['server/discover']);
    await expect(exchangeLab('numbers', controller.signal, actual)).rejects.toThrow('cancelled');
    expect(methods(actual)).toEqual(['server/discover']);
  });

  it('fails closed if the advertised input or safety annotation changes', async () => {
    const actual = fixtureFetch();
    const fetcher: typeof fetch = async (path, init) => {
      const response = await actual(path, init);
      if (methodOf(init) !== 'tools/list') return response;
      const body = await response.json() as { result: { tools: { name: string; inputSchema: { properties: Record<string, { type: string }> } }[] } };
      body.result.tools.find(tool => tool.name === 'add')!.inputSchema.properties.a.type = 'string';
      return Response.json(body);
    };
    await expect(inspectLab(new AbortController().signal, fetcher)).rejects.toThrow('advertised add contract has changed');
    expect(methods(actual)).toEqual(['server/discover', 'tools/list']);
  });

  it.each([
    [Response.json({ jsonrpc: '2.0', id: 99, result: {} }), 'unexpected JSON-RPC'],
    [Response.json({ jsonrpc: '2.0', id: 3, result: {}, error: null }), 'unexpected JSON-RPC'],
    [new Response('<html>unexpected</html>', { headers: { 'Content-Type': 'text/html' } }), 'did not return JSON'],
    [new Response('private failure', { status: 429 }), 'HTTP 429'],
    [new Response('x'.repeat(65 * 1024), { headers: { 'Content-Type': 'application/json' } }), 'more data'],
  ])('does not record a malformed, unavailable, or oversized response', async (response, reason) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
    await expect(exchangeLab('numbers', new AbortController().signal, fetcher)).rejects.toThrow(reason);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not call an unexpected action or treat a vaguely similar result as verification', () => {
    expect(() => makeLabRequest('not-supported' as never)).toThrow('Unknown lab action');
    const request = makeLabRequest('numbers');
    expect(labOutcome({ request, status: 200, body: {
      jsonrpc: '2.0', id: 3, result: { resultType: 'complete', content: [{ type: 'text', text: '5' }], structuredContent: { sum: 5, extra: true } },
    } })).toBe('unexpected');
    expect(labOutcome({ request, status: 200, body: { jsonrpc: '2.0', id: 3, error: {
      code: -32602, message: 'Unknown tool',
    } } })).toBe('unexpected');
  });

  it.each([[true], [null], [0], [1], ['false'], ['true'], [[]], [{}]])('rejects a matching result with non-false isError value %j', isError => {
    const request = makeLabRequest('numbers');
    const result = { resultType: 'complete', content: [{ type: 'text', text: '5' }], structuredContent: { sum: 5 }, isError };
    expect(labOutcome({ request, status: 200, body: { jsonrpc: '2.0', id: 3, result } })).toBe('unexpected');
  });

  it('accepts a matching successful result with isError absent or literal false', () => {
    const request = makeLabRequest('numbers');
    const result = { resultType: 'complete', content: [{ type: 'text', text: '5' }], structuredContent: { sum: 5 } };
    expect(labOutcome({ request, status: 200, body: { jsonrpc: '2.0', id: 3, result } })).toBe('sum');
    expect(labOutcome({ request, status: 200, body: { jsonrpc: '2.0', id: 3, result: { ...result, isError: false } } })).toBe('sum');
  });
});
