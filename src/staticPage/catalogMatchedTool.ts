/** Reflect a tool match in an existing prerendered row without parsing inventory text as markup. */
export function syncCatalogMatchedTool(row: HTMLElement, tool?: string): void {
  if (!tool && !row.hasAttribute('data-matched-tool')) return;
  if (row.dataset.matchedTool === tool) return;
  const previous = row.querySelector('.catalog-matched-tool');
  if (!tool) {
    previous?.remove();
    delete row.dataset.matchedTool;
    return;
  }
  const heading = row.querySelector('.catalog-server-heading');
  if (!heading) return;
  const note = previous ?? document.createElement('p');
  note.className = 'catalog-matched-tool small text-muted mb-0';
  const code = document.createElement('code');
  code.textContent = tool;
  note.replaceChildren('Observed tool: ', code);
  if (!previous) heading.append(note);
  row.dataset.matchedTool = tool;
}
