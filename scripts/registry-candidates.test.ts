import { describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import type { CatalogServerSeed } from '../src/types/catalog';
import { buildRegistryCandidateManifest, MAX_REGISTRY_PAGES } from './registry-candidates';

const record = (name: string, version: string, remotes: unknown, status: unknown = 'active', isLatest: unknown = true) => ({
  server: {
    name, version, remotes,
    title: 'unsafe-title-CANDIDATE_SECRET',
    description: 'description-CANDIDATE_SECRET',
    icons: [{ src: 'https://untrusted.invalid/CANDIDATE_SECRET' }],
    packages: [{ environmentVariables: [{ name: 'TOKEN', value: 'CANDIDATE_SECRET' }] }],
  },
  _meta: { 'io.modelcontextprotocol.registry/official': { status, isLatest } },
});
const remote = (url: string, type = 'streamable-http') => ({
  type, url, headers: [{ name: 'Authorization', value: 'CANDIDATE_SECRET' }],
});
const page = (...servers: unknown[]) => ({ servers, metadata: { count: servers.length, nextCursor: 'opaque' } });
const seed = (id: string, url: string, more: Partial<CatalogServerSeed> = {}) => ({ id, url, ...more }) as CatalogServerSeed;
const seeds = [
  seed('one', 'https://mcp.test-provider.dev/Prod/mcp', { browserUrl: 'https://mcp.test-provider.dev/Web/mcp' }),
  seed('two', 'https://mcp.test-provider.dev/Prod/mcp?api-version=v1', {
    registryName: 'io.github.provider/known', registryVersion: '1.0',
    alternativeEndpoints: [{ url: 'https://other.test-provider.dev/api', description: 'Alternate' }],
  }),
];

describe('offline official Registry candidate manifest', () => {
  it('links CC0 metadata to the exact version, withholds raw publisher data and does not fetch or edit', () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
    try {
      const fixture = page(record('io.github.new/remote', '1.0.0+build', [remote('https://new.test-provider.dev/mcp')]));
      const before = JSON.stringify({ fixture, seeds });
      const result = buildRegistryCandidateManifest([fixture], seeds);
      expect(JSON.stringify({ fixture, seeds })).toBe(before);
      expect(fetch).not.toHaveBeenCalled();
      expect(result.reviewRequired).toBe(true);
      expect(result.coverage).toEqual({ pagesRead: 1, rowsRead: 1, invalidIdentityRows: 0, repeatedRows: 0, uniqueRecords: 1 });
      expect(result.metadataLicense).toContain('CC0-1.0');
      expect(result.records[0]).toMatchObject({
        registryName: 'io.github.new/remote', registryVersion: '1.0.0+build',
        registryUrl: 'https://registry.modelcontextprotocol.io/v0.1/servers/io.github.new%2Fremote/versions/1.0.0%2Bbuild',
        disposition: 'review', status: 'active', latest: true,
        remotes: [{ url: 'https://new.test-provider.dev/mcp', transport: 'streamable-http', declaresHeaders: true, disposition: 'new-candidate' }],
      });
      const serialized = JSON.stringify(result);
      for (const forbidden of ['CANDIDATE_SECRET', 'Authorization', 'unsafe-title', 'untrusted.invalid']) expect(serialized).not.toContain(forbidden);
    } finally { fetch.mockRestore(); }
  });

  it('distinguishes exact from possible duplicates across primary, browser, alternate, query, path case and registry version', () => {
    const f = record('io.github.other/search', '4.1', [
      remote('https://MCP.test-provider.dev:443/Prod/mcp'),
      remote('https://mcp.test-provider.dev/Web/mcp'),
      remote('https://other.test-provider.dev/api', 'sse'),
      remote('https://www.mcp.test-provider.dev/prod/sse'),
      remote('https://mcp.test-provider.dev/another/mcp'),
    ]);
    const result = buildRegistryCandidateManifest([page(f, record('io.github.provider/known', '2.0', [remote('https://moved.test-provider.dev/mcp')]))], seeds);
    const remotes = result.records.find(r => r.registryName === 'io.github.other/search')!.remotes as any[];
    const get = (url: string) => remotes.find(r => r.url === url);
    expect(get('https://mcp.test-provider.dev/Prod/mcp')).toMatchObject({ disposition: 'existing-endpoint', exactCatalogIds: ['one'], possibleCatalogIds: ['two'] });
    expect(get('https://mcp.test-provider.dev/Web/mcp')).toMatchObject({ disposition: 'existing-endpoint', exactCatalogIds: ['one'] });
    expect(get('https://other.test-provider.dev/api')).toMatchObject({ disposition: 'existing-endpoint', exactCatalogIds: ['two'], transport: 'legacy-sse' });
    expect(get('https://www.mcp.test-provider.dev/prod/sse')).toMatchObject({ disposition: 'possible-existing-endpoint', exactCatalogIds: [], possibleCatalogIds: ['one', 'two'] });
    expect(get('https://mcp.test-provider.dev/another/mcp')).toMatchObject({ disposition: 'new-candidate' });
    expect(result.records.find(r => r.registryName === 'io.github.provider/known')).toMatchObject({
      existingRegistryIds: ['two'], registryVersion: '2.0',
      remotes: [{ disposition: 'existing-registry-name' }],
    });
  });

  it('flags registry aliases and two purported latest versions instead of selecting or merging either', () => {
    const first = record('io.github.new/one', '1.0', [remote('https://shared.test-provider.dev/mcp')]);
    const second = record('io.github.new/two', '1.0', [remote('https://shared.test-provider.dev/sse')]);
    const v1 = record('io.github.new/conflict', '1.0', [remote('https://new.test-provider.dev/mcp')]);
    const v2 = record('io.github.new/conflict', '2.0', [remote('https://new.test-provider.dev/mcp')]);
    const result = buildRegistryCandidateManifest([page(first, second, v1, v2), page(first)], []);
    expect(result.coverage).toMatchObject({ rowsRead: 5, repeatedRows: 1, uniqueRecords: 4 });
    expect(result.records.filter(r => r.registryName === 'io.github.new/conflict').map(r => r.disposition)).toEqual(['conflicting-latest', 'conflicting-latest']);
    expect(result.records.find(r => r.registryName === 'io.github.new/one')!.remotes[0]).toMatchObject({
      disposition: 'possible-registry-duplicate',
      otherRegistryRecords: ['https://registry.modelcontextprotocol.io/v0.1/servers/io.github.new%2Ftwo/versions/1.0'],
    });
    expect(buildRegistryCandidateManifest([page(v2, first), page(second, first, v1)], [])).toEqual(result);
  });

  it.each([
    ['deprecated', 'inactive'], ['deleted', 'inactive'], ['future-status', 'unknown-registry-status'],
  ])('holds active latest candidates competing with %s latest claims', (status, disposition) => {
    const remotes = [remote('https://new.test-provider.dev/mcp')];
    const current = record('io.github.new/conflict', '1.0', remotes, 'active', true);
    const competing = record('io.github.new/conflict', '2.0', remotes, status, true);
    const result = buildRegistryCandidateManifest([page(current), page(competing)], []);
    expect(result.records.map(record => [record.registryVersion, record.disposition, record.remotes.length])).toEqual([
      ['1.0', 'conflicting-latest', 0], ['2.0', disposition, 0],
    ]);
    const superseded = record('io.github.new/conflict', '2.0', remotes, status, false);
    expect(buildRegistryCandidateManifest([page(current, superseded)], []).records[0].disposition).toBe('review');
  });

  it('holds replays with conflicting status; deprecated, deleted, superseded and unknown are not candidates', () => {
    const remotes = [remote('https://new.test-provider.dev/mcp')];
    const records = [
      record('io.github.new/conflict', '1.0', remotes),
      record('io.github.new/conflict', '1.0', remotes, 'deleted', false),
      record('io.github.new/deprecated', '1.0', remotes, 'deprecated'),
      record('io.github.new/deleted', '1.0', remotes, 'deleted'),
      record('io.github.new/superseded', '1.0', remotes, 'active', false),
      record('io.github.new/unknown', '1.0', remotes, 'unexpected'),
      record('io.github.new/missing-latest', '1.0', remotes, 'active', null),
    ];
    const result = buildRegistryCandidateManifest([page(...records)], []);
    expect(result.records.map(record => [record.registryName.split('/')[1], record.disposition, record.remotes.length])).toEqual([
      ['conflict', 'conflicting-record', 0], ['deleted', 'inactive', 0], ['deprecated', 'inactive', 0],
      ['missing-latest', 'unknown-registry-status', 0], ['superseded', 'superseded', 0], ['unknown', 'unknown-registry-status', 0],
    ]);
  });

  it('withholds unsafe URLs, unsupported transport, variables, local packages and invalid identity strings', () => {
    const remotes = [
      remote('http://new.test-provider.dev/mcp'),
      remote('https://new.test-provider.dev/mcp?api_key=CANDIDATE_SECRET'),
      remote('https://user:CANDIDATE_SECRET@new.test-provider.dev/mcp'),
      remote('https://new.test-provider.dev/mcp#CANDIDATE_SECRET'),
      remote('https://new.test-provider.dev/%7btenant%7d/mcp'),
      remote('https://new.test-provider.dev/mcp%3Ftoken%3DCANDIDATE_SECRET'),
      remote('https://new.test-provider.dev/api_key/CANDIDATE_SECRET/mcp'),
      remote('https://new.test-provider.dev/mcp/token=CANDIDATE_SECRET'),
      remote('https://localhost/mcp'), remote('https://127.0.0.1/mcp'), remote('https://service.internal/mcp'),
      remote('https://new.test-provider.dev/mcp', 'stdio'),
      { ...remote('https://new.test-provider.dev/mcp'), variables: { tenant: { default: 'CANDIDATE_SECRET' } } },
    ];
    const result = buildRegistryCandidateManifest([page(
      record('io.github.new/unsafe', '1.0', remotes),
      record('io.github.new/local', '1.0', undefined),
      record('../CANDIDATE_SECRET?bad', '1.0', remotes),
      record('io.github.new/invalid-version', 'latest', remotes),
    )], []);
    expect(result.coverage.invalidIdentityRows).toBe(2);
    expect(result.records.every(record => record.disposition === 'no-eligible-remote')).toBe(true);
    expect(result.records.flatMap(record => record.remotes).every(remote => !('url' in remote) && remote.disposition === 'unsupported')).toBe(true);
    expect(JSON.stringify(result)).not.toContain('CANDIDATE_SECRET');
  });

  it('withholds recognizable synthetic credential shapes in URL paths and record identity fields', () => {
    const fakeToken = 'ghp_' + 'S'.repeat(36);
    const valid = record('io.github.new/safe', '1.0', [
      remote(`https://new.test-provider.dev/mcp/${fakeToken}`),
      remote(`https://new.test-provider.dev/mcp/%67%68%70%5f${'S'.repeat(36)}`),
    ]);
    const result = buildRegistryCandidateManifest([page(
      valid,
      record(`io.github.new/${fakeToken}`, '1.0', [remote('https://new.test-provider.dev/mcp')]),
      record('io.github.new/bad-version', fakeToken, [remote('https://new.test-provider.dev/mcp')]),
    )], []);
    expect(result.coverage.invalidIdentityRows).toBe(2);
    expect(result.records).toHaveLength(1);
    expect(result.records[0].disposition).toBe('no-eligible-remote');
    expect(JSON.stringify(result)).not.toContain(fakeToken);
    expect(JSON.stringify(result)).not.toContain('S'.repeat(36));

    const competing = buildRegistryCandidateManifest([page(
      record('io.github.new/held', '1.0', [remote('https://new.test-provider.dev/mcp')]),
      record('io.github.new/held', fakeToken, [], 'deleted', true),
    )], []);
    expect(competing.coverage.invalidIdentityRows).toBe(1);
    expect(competing.records).toHaveLength(1);
    expect(competing.records[0].disposition).toBe('conflicting-latest');
    expect(JSON.stringify(competing)).not.toContain(fakeToken);
  });

  it('bounds duplicate fan-out without hiding the full matching count', () => {
    const rows = Array.from({ length: 25 }, (_, i) =>
      record(`io.github.new/alias-${i}`, '1.0', [remote('https://alias.test-provider.dev/mcp')]));
    const result = buildRegistryCandidateManifest([page(...rows)], []);
    expect(result.records[0].remotes[0]).toMatchObject({ disposition: 'possible-registry-duplicate', otherRegistryCount: 24 });
    expect((result.records[0].remotes[0] as any).otherRegistryRecords).toHaveLength(20);
  });

  it('runs the documented npm command against the synthetic saved API page', () => {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const result = spawnSync(npm, ['run', '--silent', 'catalog-registry-candidates', '--', 'scripts/fixtures/registry-candidates/page.json'], {
      cwd: join(import.meta.dirname, '..'), encoding: 'utf8', timeout: 20_000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('SYNTHETIC_OMIT_ME');
    expect((JSON.parse(result.stdout) as ReturnType<typeof buildRegistryCandidateManifest>).records.map(record => record.disposition)).toEqual(['inactive', 'no-eligible-remote', 'review']);
  }, 30_000);

  it('does not echo malformed source contents when the actual command fails', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mcptest-registry-input-'));
    try {
      const fixture = join(dir, 'malformed.json');
      writeFileSync(fixture, '{CANDIDATE_SECRET');
      const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      const result = spawnSync(npm, ['run', '--silent', 'catalog-registry-candidates', '--', fixture], {
        cwd: join(import.meta.dirname, '..'), encoding: 'utf8', timeout: 20_000,
      });
      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain('Page 1 must be a readable JSON file');
      expect(result.stderr).not.toContain('CANDIDATE_SECRET');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 30_000);

  it('fails closed on malformed or excessive page input without backtracking or printing raw input', () => {
    for (const pages of [[], Array(MAX_REGISTRY_PAGES + 1).fill(page()), [{ servers: [], metadata: { count: 1 } }], [page(...Array(101).fill({}))]]) {
      expect(() => buildRegistryCandidateManifest(pages, [])).toThrow(/pages|bounded/);
    }
  });
});
