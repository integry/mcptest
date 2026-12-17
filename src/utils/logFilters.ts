import type { LogEntry } from '../types';

interface LogRow {
  entry: LogEntry;
  index: number;
  searchText: string;
  isFault: boolean;
}

const object = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;

const readWireMessage = (data: unknown): Record<string, unknown> | undefined => {
  if (typeof data !== 'string') return object(data);
  if (!data.trimStart().startsWith('{')) return undefined;
  try { return object(JSON.parse(data)); } catch { return undefined; }
};

const matchesWireType = (type: string): boolean =>
  type === 'request' || type === 'response' || type === 'sse_parsed' || type === 'sse_event';

const isRedundantToolInfo = (entry: LogEntry, type: string): boolean =>
  type === 'info' && /Executing tool:|Tool "|--- End Tool/.test(
    typeof entry.data === 'string' ? entry.data : JSON.stringify(entry.data) ?? '',
  );

const text = (value: unknown): string => typeof value === 'string' ? value : '';

/** Index only method and capability metadata, not request arguments or response content. */
export function indexLogRows(entries: readonly LogEntry[]): LogRow[] {
  return entries.flatMap((entry, index) => {
    const type = entry.type.toLowerCase();
    if (isRedundantToolInfo(entry, type)) return [];
    const payload = matchesWireType(type) ? readWireMessage(entry.data) : undefined;
    const method = entry.method || text(payload?.method) || (
      type === 'tool_result' ? 'tools/call' : type === 'resource_result' ? 'resources/read' : ''
    );
    const name = entry.callContext?.name || entry.toolCall?.contract.toolName || (
      method === 'tools/call' || method === 'prompts/get'
        ? text(object(entry.params)?.name ?? object(payload?.params)?.name)
        : ''
    );
    const isWireResponse = type === 'response' || ((type === 'sse_parsed' || type === 'sse_event') && payload?.jsonrpc === '2.0');
    const isFault = type === 'error'
      || (type === 'tool_result' && (entry.toolCall?.result.isError === true || entry.toolCall?.contract.status === 'fail'))
      || (isWireResponse && (Boolean(object(payload?.error)) || object(payload?.result)?.isError === true));
    return [{ entry, index, isFault, searchText: `${method} ${name}`.toLowerCase() }];
  });
}

export function filterLogRows(rows: readonly LogRow[], search: string, errorsOnly: boolean): readonly LogRow[] {
  const query = search.trim().toLowerCase();
  if (!query && !errorsOnly) return rows;
  return rows.filter(row => (!errorsOnly || row.isFault) && row.searchText.includes(query));
}
