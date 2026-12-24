import fs from 'node:fs';

// Identify the real content chunks from the exact production visualizer data;
// do not merely assert a filename convention or skip when it changes. CI
// transfers this single file outside the public dist; local builds use it
// directly. A configured but missing path must fail rather than fall back.
export const inventoryAssets = () => {
  const statsPath = process.env.MCPTEST_E2E_BUNDLE_STATS ?? 'dist/.vite/bundle-stats.json';
  const stats = JSON.parse(fs.readFileSync(statsPath, 'utf8')) as {
    nodeMetas: Record<string, { id: string; moduleParts: Record<string, string> }>;
  };
  const assets = Object.values(stats.nodeMetas)
    .filter(module => /\/src\/data\/catalogCapabilities\.json$/.test(module.id))
    .flatMap(module => Object.keys(module.moduleParts).map(path => `/${path}`));
  if (!assets.length) throw new Error(`Catalog capabilities chunk was not found in build stats: ${statsPath}`);
  return new Set(assets);
};
