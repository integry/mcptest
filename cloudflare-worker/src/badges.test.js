import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index.js';
import {
  UNKNOWN_BADGE_CACHE_CONTROL,
  handleBadgeRequest,
} from './badges.js';

const env = {
  FIREBASE_PROJECT_ID: 'test-project',
  USER_STATE: {
    idFromName: () => { throw new Error('badge requests must not reach the Durable Object'); },
  },
};

import catalogValidation from '../../src/data/catalogValidation.json';
import { CATALOG_BADGE_FRESHNESS_MS } from '../../src/utils/badges.ts';

// Tests always exercise the same outcomes; scheduled catalog refreshes may
// legitimately change any real server's status.
vi.mock('../../src/data/catalogValidation.json', () => {
  const checkedAt = '2026-12-01T10:00:00.000Z';
  return { default: [
    { serverId: 'context7', checkedAt, status: 'online', protocolVersion: '2026-07-28', authType: 'none' },
    { serverId: 'github', checkedAt, status: 'online', authType: 'oauth' },
    { serverId: 'airbyte', checkedAt, status: 'offline' },
    { serverId: 'bajaj-finance', checkedAt, status: 'unknown', responseClass: 'bot-protection' },
  ] };
});

const observation = (id) => catalogValidation.find(entry => entry.serverId === id).checkedAt;
const setNow = (id, deltaMs = 1000) => vi.spyOn(Date, 'now').mockReturnValue(Date.parse(observation(id)) + deltaMs);
afterEach(() => vi.restoreAllMocks());

const get = (path, init) => worker.fetch(new Request(`https://mcptest.io${path}`, init), env, {});

describe('worker catalog badge route', () => {
  it('serves the result badge for a known catalog id without authentication', async () => {
    setNow('context7');
    const response = await get('/badge/server/context7.svg');
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/svg+xml; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600, s-maxage=3600, must-revalidate');
    expect(response.headers.get('X-Badge-Result')).toBe('catalog-negotiated');
    expect(response.headers.get('X-Badge-Scope')).toBe('catalog-connection-probe');
    expect(response.headers.get('X-Catalog-Checked-At')).toBe(observation('context7'));
    const body = await response.text();
    expect(body).toContain(`<title>mcptest.io catalog: MCP negotiated · ${observation('context7').slice(0, 10)}</title>`);
    expect(body).not.toContain('ready');
  });

  it('serves the authorization-required badge for an OAuth catalog server', async () => {
    setNow('github');
    const response = await get('/badge/server/github.svg');
    expect(response.headers.get('X-Badge-Result')).toBe('catalog-auth-challenge');
    expect(await response.text()).toContain('auth challenge');
  });

  it.each([['airbyte', 'catalog-probe-failed'], ['bajaj-finance', 'catalog-inconclusive']])(
    'shows the observed failure or inconclusive result for %s', async (id, variant) => {
      setNow(id);
      const response = await get(`/badge/server/${id}.svg`);
      expect(response.headers.get('X-Badge-Result')).toBe(variant);
      expect(await response.text()).toContain(observation(id).slice(0, 10));
    },
  );

  it('changes an existing cached observation to stale at the freshness boundary', async () => {
    const now = setNow('context7', CATALOG_BADGE_FRESHNESS_MS - 2500);
    const fresh = await get('/badge/server/context7.svg');
    expect(fresh.headers.get('X-Badge-Result')).toBe('catalog-negotiated');
    expect(fresh.headers.get('Cache-Control')).toBe('public, max-age=2, s-maxage=2, must-revalidate');
    now.mockReturnValue(Date.parse(observation('context7')) + CATALOG_BADGE_FRESHNESS_MS);
    const stale = await get('/badge/server/context7.svg');
    expect(stale.headers.get('X-Badge-Result')).toBe('catalog-stale');
    expect(await stale.text()).toContain('stale probe · ' + observation('context7').slice(0, 10));
  });

  it.each([
    '/badge/server/not-a-catalog-server.svg',
    '/badge/server/context7',
    '/badge/server/a/b.svg',
    '/badge/server/%E0%A4%A.svg',
  ])('returns an undated catalog badge with a 200 for %s', async (path) => {
    const response = await get(path);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/svg+xml; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toBe(UNKNOWN_BADGE_CACHE_CONTROL);
    expect(response.headers.get('X-Badge-Result')).toBe('catalog-not-checked');
    expect(response.headers.get('X-Catalog-Checked-At')).toBeNull();
    expect(await response.text()).toContain('<title>mcptest.io catalog: no dated probe</title>');
  });

  it('answers HEAD without a body and rejects other methods', async () => {
    const head = await get('/badge/server/context7.svg', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    const post = await get('/badge/server/context7.svg', { method: 'POST' });
    expect(post.status).toBe(405);
  });

  it('never fetches the MCP server and leaves other routes to the state API', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = () => { throw new Error('badge requests must not fetch'); };
    try {
      await get('/badge/server/context7.svg');
    } finally {
      globalThis.fetch = originalFetch;
    }
    expect(handleBadgeRequest(new Request('https://mcptest.io/api/state'))).toBeUndefined();
    const stateResponse = await get('/api/state');
    expect(stateResponse.status).toBe(401);
  });
});
