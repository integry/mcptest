import { describe, expect, it } from 'vitest';
import { catalogPageWindow, readCatalogPage } from './catalogPagination';

describe('catalog page bounds', () => {
  it.each(['', '0', '-1', '1.2', 'Infinity', '9007199254740992'])('defaults malformed page %s to 1', page => {
    expect(readCatalogPage(new URLSearchParams({ page }))).toBe(1);
  });
  it('preserves valid shared pages and caps the displayed window', () => {
    expect(readCatalogPage(new URLSearchParams('page=3'))).toBe(3);
    expect(catalogPageWindow(101, 2)).toMatchObject({ start: 50, end: 100, page: 2, pages: 3 });
    expect(catalogPageWindow(101, 999)).toMatchObject({ start: 100, end: 101, page: 3, pages: 3 });
    expect(catalogPageWindow(0, 3)).toMatchObject({ start: 0, end: 0, page: 1, pages: 1 });
  });
});
