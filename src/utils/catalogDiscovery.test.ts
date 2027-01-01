import { describe, expect, it } from 'vitest';
import { makeCatalogSearchRecord as doc, observedToolNames, rankCatalogSearch } from './catalogDiscovery';

const rows = [
  doc('docs', 'Résumé index', 'Résumé index search public records API-token 財務', ['get_report', 'list_invoices']),
  doc('other', 'Another', 'get_report listed in notes', []),
  doc('get_report', 'Get report', 'Get report reporting server', []),
];
const search = (query: string) => rankCatalogSearch(rows, query, row => row);

describe('local catalog discovery', () => {
  it('ranks an exact server, then an exact observed tool, then incidental mentions', () => {
    expect(search('get_report').map(({ item, matchedTool }) => [item.id, matchedTool])).toEqual([
      ['get_report', undefined], ['docs', 'get_report'], ['other', undefined],
    ]);
  });
  it('allows words in different fields but does not invent a tool from unrelated names', () => {
    expect(search('résumé invoice').map(hit => hit.matchedTool)).toEqual(['list_invoices']);
    expect(search('report invoice')).toEqual([]);
    expect(search('résumé-invoice')).toEqual([]);
  });
  it('supports accents, non-Latin scripts and existing auth/tag/URL-style terms', () => {
    for (const query of ['resume records', '財務', 'api token']) expect(search(query)[0]?.item.id).toBe('docs');
    expect(search('нет')).toEqual([]);
    expect(search('()')).toEqual([]);
    expect(search('a'.repeat(201))).toEqual([]);
    expect(search(' ').map(hit => hit.item)).toEqual(rows);
  });
  it('projects only canonical public tool identifiers, never descriptions, config, or malformed names', () => {
    expect(observedToolNames({ tools: { items: [
      { name: 'scope/read.v2', description: 'omit this' }, { name: 'contains whitespace' },
      { name: '<img>' }, null, { name: 'x'.repeat(129) },
    ] }, prompts: { items: [{ name: 'not_a_tool' }] } })).toEqual(['scope/read.v2']);
    expect(observedToolNames(null)).toEqual([]);
  });
});
