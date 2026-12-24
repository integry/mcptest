// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inventoryAssets } from './catalogInventoryAssets';

let directory: string | undefined;
const statsFile = (data?: unknown) => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mcptest-e2e-metadata-'));
  const file = path.join(directory, 'bundle-stats.json');
  if (data !== undefined) fs.writeFileSync(file, JSON.stringify(data));
  vi.stubEnv('MCPTEST_E2E_BUNDLE_STATS', file);
};

afterEach(() => {
  vi.unstubAllEnvs();
  if (directory) fs.rmSync(directory, { recursive: true, force: true });
  directory = undefined;
});

describe('E2E inventory asset metadata transfer', () => {
  it('uses the exact transferred module mapping from outside dist, not a filename convention', () => {
    statsFile({ nodeMetas: {
      unrelated: { id: '/src/data/catalogCapabilities.json.old', moduleParts: { 'assets/not-the-inventory.js': 'u' } },
      inventory: { id: '/home/runner/work/mcptest/mcptest/src/data/catalogCapabilities.json', moduleParts: {
        'assets/hashed-part-Xyz.js': 'p', 'assets/shared-part-Abc.js': 'q',
      } },
    } });
    expect(inventoryAssets()).toEqual(new Set(['/assets/hashed-part-Xyz.js', '/assets/shared-part-Abc.js']));
  });

  it('fails when the configured artifact is missing rather than using local build stats', () => {
    statsFile();
    const reads = vi.spyOn(fs, 'readFileSync');
    try {
      expect(inventoryAssets).toThrow(/ENOENT/);
      expect(reads).toHaveBeenCalledWith(path.join(directory!, 'bundle-stats.json'), 'utf8');
      expect(reads).not.toHaveBeenCalledWith('dist/.vite/bundle-stats.json', 'utf8');
    } finally { reads.mockRestore(); }
  });

  it('keeps the existing local-build stats location when no CI path is configured', () => {
    vi.stubEnv('MCPTEST_E2E_BUNDLE_STATS', undefined);
    const reads = vi.spyOn(fs, 'readFileSync').mockReturnValue(JSON.stringify({ nodeMetas: {
      inventory: { id: '/src/data/catalogCapabilities.json', moduleParts: { 'assets/any-hash.js': 'p' } },
    } }));
    try {
      expect(inventoryAssets()).toEqual(new Set(['/assets/any-hash.js']));
      expect(reads).toHaveBeenCalledWith('dist/.vite/bundle-stats.json', 'utf8');
    } finally { reads.mockRestore(); }
  });

  it('fails if the build metadata has no catalog capability module', () => {
    statsFile({ nodeMetas: {} });
    expect(inventoryAssets).toThrow('Catalog capabilities chunk was not found in build stats');
  });
});
