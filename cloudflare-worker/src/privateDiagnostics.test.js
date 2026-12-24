// @vitest-environment node
import { readFileSync } from 'node:fs';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import stateWorker, { UserState } from './index';
import { handleDiscoveryRequest } from '../../cors-proxy-worker/src/discovery';
import { handleProxyRequest, PROXY_RESPONSE_SOURCE_HEADER } from '../../cors-proxy-worker/src/index';

// Synthetic values only. Inspect Error instances too; JSON.stringify(Error) hides its message.
const marker = 'private-test-sentinel';
const endpoint = `https://example.test/mcp?workspace=${marker}`;
const proxyUrl = `https://proxy.test/?${new URLSearchParams({ target: endpoint })}`;
const stateUrl = 'https://worker.test/state';
let captured;
const logged = () => inspect(Object.values(captured).flatMap(spy => spy.mock.calls), { depth: null, maxStringLength: null });

beforeEach(() => {
  captured = Object.fromEntries(['log', 'info', 'warn', 'error', 'debug'].map(name => [
    name, vi.spyOn(console, name).mockImplementation(() => {}),
  ]));
});
afterEach(() => vi.restoreAllMocks());

describe('private Worker diagnostics', () => {
  it('round-trips saved state without writing it to the application log', async () => {
    const values = new Map();
    const worker = new UserState({ storage: { get: key => values.get(key), put: (key, value) => values.set(key, value) } });
    const data = { dashboard: { name: marker, endpoint } };
    const saved = await worker.fetch(new Request(stateUrl, { method: 'POST', body: JSON.stringify(data) }));
    expect(await saved.json()).toEqual({ message: 'State updated' });
    const loaded = await worker.fetch(new Request(stateUrl));
    expect(await loaded.json()).toEqual(data);
    expect(logged()).not.toContain(marker);
  });

  it.each(['POST', 'GET'])('reports a %s storage failure without logging its exception', async method => {
    const fail = () => { throw new Error(marker); };
    const worker = new UserState({ storage: { put: fail, get: fail } });
    const response = await worker.fetch(new Request(stateUrl, { method, body: method === 'POST' ? '{}' : undefined }));
    expect(response.status).toBe(500);
    expect(captured.error).toHaveBeenCalled();
    expect(logged()).not.toContain(marker);
  });

  it.each(['state', 'proxy'])('rejects an expired %s credential without logging its metadata', async kind => {
    const header = btoa(JSON.stringify({ kid: marker }));
    const credential = `${header}.${btoa(JSON.stringify({ sub: marker, exp: 1 }))}.synthetic`;
    const request = new Request(kind === 'state' ? stateUrl : proxyUrl, { headers: { Authorization: `Bearer ${credential}` } });
    const env = { FIREBASE_PROJECT_ID: 'test-project' };
    const res = kind === 'state' ? await stateWorker.fetch(request, env) : await handleProxyRequest(request, env);
    expect(res.status).toBe(401);
    expect(logged()).not.toContain(marker);
    expect(logged()).not.toContain(header);
  });

  it('retains the proxy and limiter failure signals without their upstream error details', async () => {
    const fail = async () => { throw new Error(endpoint); };
    const res = await handleProxyRequest(new Request(proxyUrl), { ANON_RATE_LIMITER: { limit: fail } }, { fetchImpl: fail });
    expect(res.status).toBe(502);
    expect(res.headers.get(PROXY_RESPONSE_SOURCE_HEADER)).toBe('proxy');
    expect(captured.error).toHaveBeenCalledTimes(2);
    expect(logged()).not.toContain(marker);
  });

  it('does not trust an upstream exception name in discovery diagnostics', async () => {
    const target = 'https://example.test/.well-known/mcp.json';
    const res = await handleDiscoveryRequest(new Request(`https://proxy.test/discovery?${new URLSearchParams({ target })}`), {
      isForbiddenHostname: () => false,
      admitCaller: async () => ({ admitted: true }),
      fetchImpl: async () => { throw Object.assign(new Error(marker), { name: marker }); },
    });
    expect(res.status).toBe(502);
    expect(captured.error).toHaveBeenCalled();
    expect(logged()).not.toContain(marker);
  });

  it.each(['../../wrangler.toml', '../wrangler.toml', '../../cors-proxy-worker/wrangler.toml'])(
    'retains custom logs but excludes raw invocation records and query strings in %s', file => {
      const config = readFileSync(new URL(file, import.meta.url), 'utf8');
      const section = name => config.split(`[${name}]`)[1]?.split(/^\s*\[/m)[0] ?? '';
      expect(section('observability')).toMatch(/^redact_query_string\s*=\s*true\s*$/m);
      expect(section('observability.logs')).toMatch(/^enabled\s*=\s*true\s*$/m);
      expect(section('observability.logs')).toMatch(/^invocation_logs\s*=\s*false\s*$/m);
    });
});
