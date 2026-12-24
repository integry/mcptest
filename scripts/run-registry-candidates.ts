import { openSync, fstatSync, readSync, closeSync, constants } from 'node:fs';
import serverCatalog from '../src/data/serverCatalog.json';
import type { CatalogServerSeed } from '../src/types/catalog';
import { buildRegistryCandidateManifest, MAX_REGISTRY_PAGES, MAX_REGISTRY_PAGE_BYTES } from './registry-candidates';

function readPage(file: string, index: number): unknown {
  let fd: number | undefined;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_REGISTRY_PAGE_BYTES) throw new Error('Invalid input file.');
    const contents = Buffer.alloc(stat.size + 1);
    let read = 0;
    while (read < contents.length) {
      const count = readSync(fd, contents, read, contents.length - read, null);
      if (count === 0) break;
      read += count;
    }
    if (read !== stat.size) throw new Error('Input changed while being read.');
    return JSON.parse(contents.subarray(0, read).toString('utf8'));
  } catch {
    // Don't print raw registry data, URLs containing credentials or JSON parse
    // excerpts. The operator already knows which saved files were supplied.
    throw new Error(`Page ${index + 1} must be a readable JSON file no larger than ${MAX_REGISTRY_PAGE_BYTES} bytes.`);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

try {
  const files = process.argv.slice(2);
  if (!files.length || files.length > MAX_REGISTRY_PAGES || files.some(file => file.startsWith('-'))) {
    throw new Error(`Usage: npm run catalog-registry-candidates -- page1.json [page2.json ...] (${MAX_REGISTRY_PAGES} pages maximum).`);
  }
  const manifest = buildRegistryCandidateManifest(files.map(readPage), serverCatalog as CatalogServerSeed[]);
  process.stdout.write(JSON.stringify(manifest, null, 2) + '\n');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Registry candidate input could not be processed.');
  process.exitCode = 1;
}
