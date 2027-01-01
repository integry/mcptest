/** A small, local search index shared by the static catalog and React. No endpoint calls. */
export interface CatalogSearchRecord {
  id: string;
  name: string;
  text: string;
  tools: readonly { label: string; key: string }[];
}

const normalize = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const words = (value: string) => value.match(/[\p{L}\p{N}]+/gu) ?? [];

/** Project names only from the public, bounded capability snapshot. Sections can be missing. */
export function observedToolNames(inventory: unknown): string[] {
  const items = (inventory as { tools?: { items?: unknown } } | undefined)?.tools?.items;
  if (!Array.isArray(items)) return [];
  return items.flatMap(item => typeof item?.name === 'string' && /^[a-z0-9][a-z0-9._/-]{0,127}$/i.test(item.name)
    ? [item.name] : []);
}

export function makeCatalogSearchRecord(id: string, name: string, text: string, tools: readonly string[]): CatalogSearchRecord {
  return {
    id: normalize(id), name: normalize(name), text: normalize(text),
    tools: tools.map(label => ({ label, key: normalize(label) })),
  };
}

export const MAX_CATALOG_QUERY_LENGTH = 200;
export const CATALOG_OBSERVED_TOOL_NOTE = 'Tool names come from observed public inventories, which may be incomplete.';
export const CATALOG_QUERY_TOO_LONG = 'Search is limited to 200 characters. Shorten your query and try again.';

export interface CatalogSearchHit<T> {
  item: T;
  score: number;
  matchedTool?: string;
}

/** Missing terms must be supplied by ONE observed tool, not stitched together across a tool list. */
export function rankCatalogSearch<T>(items: readonly T[], query: string, record: (item: T) => CatalogSearchRecord): CatalogSearchHit<T>[] {
  query = query.trim();
  if (!query) return items.map(item => ({ item, score: 0 }));
  if (query.length > MAX_CATALOG_QUERY_LENGTH) return [];
  const phrase = normalize(query);
  const tokens = words(phrase);
  if (!tokens.length) return [];
  // A pasted identifier, URL, or version is a literal: do not turn
  // web_search_exa into unrelated pages containing “web”, “search” and “example”.
  const identifier = !/\s/u.test(phrase) && /[-_./:]/.test(phrase);
  const terms = identifier ? [phrase] : [...new Set(tokens)];

  const hits: CatalogSearchHit<T>[] = [];
  for (const item of items) {
    const { id, name, text, tools } = record(item);
    const exactName = id === phrase || name === phrase;
    const exactTool = tools.find(tool => tool.key === phrase);
    const missing = terms.filter(term => !text.includes(term) && !id.includes(term));
    const matchedTool = exactTool ?? (missing.length
      ? tools.find(tool => missing.every(term => tool.key.includes(term)))
      : undefined);
    if (missing.length && !matchedTool) continue;
    const nameMatch = terms.every(term => name.includes(term) || id.includes(term));
    const score = exactName ? 5 : exactTool ? 4 : nameMatch ? 3 : text.includes(phrase) ? 2 : 1;
    hits.push({ item, score, matchedTool: matchedTool?.label });
  }
  // Input order is the curated catalog order; ties preserve it (stable sort).
  return hits.sort((a, b) => b.score - a.score);
}
