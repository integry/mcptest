import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Client } from '@modelcontextprotocol/client';
import { useToolsAndResources } from './useToolsAndResources';
import { createNegotiatingMcpClient } from '../utils/mcpClient';
import { CorsAwareStreamableHTTPTransport } from '../utils/corsAwareTransport';
import { createCallHistoryEntry, toJsonRpcRequest } from '../utils/callHistory';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

const renderHook = (client: Partial<Client>, connectionStatus = 'Connected') => {
  let hook!: ReturnType<typeof useToolsAndResources>;
  const Probe: React.FC<{ status: string }> = ({ status }) => {
    hook = useToolsAndResources(client as Client, vi.fn(), status, 'https://mcp.example.com/mcp');
    return null;
  };
  root = createRoot(document.createElement('div'));
  act(() => root!.render(React.createElement(Probe, { status: connectionStatus })));
  return {
    get hook() { return hook; },
    setStatus: (status: string) => act(() => root!.render(React.createElement(Probe, { status }))),
  };
};

describe('useToolsAndResources discovery status', () => {
  it('marks each list loading, then complete, partial or failed', async () => {
    const tools = deferred<{ tools: unknown[] }>();
    const client = {
      listTools: vi.fn(() => tools.promise),
      listResources: vi.fn(async () => ({ resources: [], nextCursor: 'page-2' })),
      listResourceTemplates: vi.fn(async () => { throw new Error('Method not found'); }),
      listPrompts: vi.fn(async () => ({ prompts: [] })),
    } as unknown as Partial<Client>;
    const view = renderHook(client);
    expect(view.hook.discovery.tools).toBe('idle');

    await act(async () => {
      void view.hook.handleListTools();
      await view.hook.handleListResources();
      await view.hook.handleListResourceTemplates();
      await view.hook.handleListPrompts();
    });
    expect(view.hook.discovery).toEqual({
      tools: 'loading', resources: 'partial', resourceTemplates: 'failed', prompts: 'complete',
    });

    await act(async () => { tools.resolve({ tools: [] }); });
    expect(view.hook.discovery.tools).toBe('complete');
  });

  it('fetches all pages again on explicit refresh even when the SDK list is fresh', async () => {
    const endpoint = new URL('https://mcp.example.com/mcp');
    const pages: Array<string | undefined> = [];
    let generation = 'first';
    const fetch = async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const request = JSON.parse(String(init?.body));
      const cursor = request.params?.cursor;
      if (request.method === 'tools/list') pages.push(cursor);
      const result = request.method === 'server/discover'
        ? { supportedVersions: ['2026-07-28'], capabilities: { tools: {} } }
        : {
          resultType: 'complete',
          ttlMs: 60_000,
          cacheScope: 'private',
          tools: [{ name: generation + (cursor ? '_two' : '_one'), inputSchema: { type: 'object' } }],
          ...(cursor ? {} : { nextCursor: 'second-page' }),
        };
      return Response.json({ jsonrpc: '2.0', id: request.id, result });
    };
    const client = createNegotiatingMcpClient('playground-refresh-test');
    try {
      await client.connect(new CorsAwareStreamableHTTPTransport(endpoint, { fetch }));
      const view = renderHook(client);
      await act(async () => { await view.hook.handleListTools(); });
      expect(view.hook.tools.map((tool) => tool.name)).toEqual(['first_one', 'first_two']);
      generation = 'fresh';

      await act(async () => { await view.hook.handleListTools(); });
      expect(pages).toEqual([undefined, 'second-page']);
      expect(view.hook.tools.map((tool) => tool.name)).toEqual(['first_one', 'first_two']);

      await act(async () => { await view.hook.handleListTools('refresh'); });
      expect(pages).toEqual([undefined, 'second-page', undefined, 'second-page']);
      expect(view.hook.tools.map((tool) => tool.name)).toEqual(['fresh_one', 'fresh_two']);
      expect(view.hook.discovery.tools).toBe('complete');
    } finally {
      await client.close();
    }
  });

  it('requests refresh mode for tools, resources, resource templates and prompts', async () => {
    const client = {
      listTools: vi.fn(async () => ({ tools: [] })),
      listResources: vi.fn(async () => ({ resources: [] })),
      listResourceTemplates: vi.fn(async () => ({ resourceTemplates: [] })),
      listPrompts: vi.fn(async () => ({ prompts: [] })),
    };
    const view = renderHook(client);
    await act(async () => {
      await Promise.all([
        view.hook.handleListTools('refresh'),
        view.hook.handleListResources('refresh'),
        view.hook.handleListResourceTemplates('refresh'),
        view.hook.handleListPrompts('refresh'),
      ]);
    });
    for (const list of Object.values(client)) {
      expect(list).toHaveBeenCalledExactlyOnceWith(undefined, { cacheMode: 'refresh' });
    }
  });

  it('ignores a list response from before a disconnect', async () => {
    const stale = deferred<{ tools: unknown[] }>();
    const client = { listTools: vi.fn(() => stale.promise) } as unknown as Partial<Client>;
    const view = renderHook(client);
    await act(async () => { void view.hook.handleListTools(); });
    view.setStatus('Disconnected');
    view.setStatus('Connected');
    await act(async () => { stale.resolve({ tools: [{ name: 'old', inputSchema: {} }] }); });
    expect(view.hook.discovery.tools).toBe('idle');
    expect(view.hook.tools).toEqual([]);
  });
});

describe('useToolsAndResources sent arguments', () => {
  const tool = {
    name: 'weather',
    inputSchema: {
      type: 'object',
      properties: {
        city: { type: 'string' },
        options: { type: 'object' },
        days: { type: 'array' },
        extra: { type: 'object' },
      },
    },
  };

  const executeWith = async (params: Record<string, unknown>) => {
    const callTool = vi.fn(async (_request: unknown) => ({ content: [{ type: 'text', text: 'ok' }] }));
    const view = renderHook({ callTool } as unknown as Partial<Client>);
    act(() => view.hook.handleSelectTool(tool));
    act(() => view.hook.setToolParams(params));
    const onRequestSent = vi.fn();
    await act(async () => { await view.hook.handleExecuteTool(onRequestSent); });
    return { callTool, onRequestSent };
  };

  it('reports the normalized arguments that were sent, and copies them as JSON', async () => {
    const { callTool, onRequestSent } = await executeWith({
      city: 'Riga', options: '{"units":"metric"}', days: '[1, 2]', extra: '  ',
    });
    const sent = { city: 'Riga', options: { units: 'metric' }, days: [1, 2] };
    expect(callTool.mock.calls[0][0]).toEqual({ name: 'weather', arguments: sent });
    expect(onRequestSent).toHaveBeenCalledWith(sent);

    const entry = createCallHistoryEntry({
      toolName: 'weather', arguments: onRequestSent.mock.calls[0][0], result: null, durationMs: 1,
    });
    expect(JSON.parse(toJsonRpcRequest(entry)).params.arguments).toEqual(sent);
  });

  it('requests actual SDK-correlated progress and keeps the final tool response', async () => {
    const endpoint = new URL('https://mcp.example.com/mcp');
    const notified = deferred<void>();
    let finish!: () => void;
    let token: unknown;
    const encoder = new TextEncoder();
    const fetch = async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const request = JSON.parse(String(init?.body));
      if (request.method === 'server/discover') {
        return Response.json({ jsonrpc: '2.0', id: request.id, result: { supportedVersions: ['2026-07-28'], capabilities: { tools: {} } } });
      }
      if (request.method !== 'tools/call') throw new Error('Unexpected request');
      token = request.params?._meta?.progressToken;
      const body = new ReadableStream({
        start(controller) {
          const event = data => controller.enqueue(encoder.encode(`event: message\ndata: ${JSON.stringify(data)}\n\n`));
          event({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: 'unrelated', progress: 99 } });
          event({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: token, progress: 1, total: 3, message: 'Step 1' } });
          finish = () => {
            event({ jsonrpc: '2.0', id: request.id, result: { resultType: 'complete', content: [{ type: 'text', text: 'finished' }] } });
            controller.close();
          };
        },
      });
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    };
    const client = createNegotiatingMcpClient('progress-fixture');
    try {
      await client.connect(new CorsAwareStreamableHTTPTransport(endpoint, { fetch }));
      const view = renderHook(client);
      act(() => view.hook.handleSelectTool({ name: 'fixture', inputSchema: { type: 'object' } }));
      const onProgress = vi.fn(() => notified.resolve());
      let call: Promise<any>;
      await act(async () => {
        call = view.hook.handleExecuteTool(undefined, onProgress);
        await notified.promise;
      });
      expect(token).toBeDefined();
      expect(onProgress).toHaveBeenCalledTimes(1);
      expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({ progress: 1, total: 3, message: 'Step 1' }));
      let result: any;
      await act(async () => { finish(); result = await call; });
      expect(result?.type).toBe('tool_result');
      expect(JSON.stringify(result)).toContain('finished');
    } finally { await client.close(); }
  });

  it('does not report a request that failed local validation', async () => {
    const { callTool, onRequestSent } = await executeWith({ options: '{not json' });
    expect(callTool).not.toHaveBeenCalled();
    expect(onRequestSent).not.toHaveBeenCalled();
  });
});
