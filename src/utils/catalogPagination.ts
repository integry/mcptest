/** Keep the all-server directory bounded. Category pages remain complete native-link indexes. */
export const CATALOG_PAGE_SIZE = 50;

/** These filters need the mounted catalog, not its public q/page row index. */
export const hasCatalogAppFilters = (params: URLSearchParams): boolean => ['auth', 'category', 'sort'].some(key => {
  const value = params.get(key);
  return Boolean(value) && value !== (key === 'sort' ? 'catalog-order' : 'all');
});

export const readCatalogPage = (params: URLSearchParams): number => {
  const raw = params.get('page');
  if (!raw || !/^\d+$/.test(raw)) return 1;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 1 ? value : 1;
};

export const catalogPageWindow = (count: number, requestedPage = 1) => {
  const pages = Math.max(1, Math.ceil(count / CATALOG_PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, requestedPage));
  const start = (page - 1) * CATALOG_PAGE_SIZE;
  const end = Math.min(count, start + CATALOG_PAGE_SIZE);
  return { page, pages, start, end, label: count ? `Results ${start + 1}–${end} · Page ${page} of ${pages}` : 'No results' };
};
