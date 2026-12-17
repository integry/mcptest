import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LogEntry, ToolCallDetails } from '../types';
import ResponsePanel from './ResponsePanel';

const log = (type: string, data: unknown, fields: Partial<LogEntry> = {}): LogEntry => ({
  type, data, timestamp: '01:02:03', ...fields,
});

const toolResult = (name: string, status: ToolCallDetails['contract']['status']): LogEntry =>
  log('tool_result', [{ type: 'text', text: `Result for ${name}` }], {
    callContext: { serverUrl: 'https://example.com/mcp', type: 'tool', name, params: {} },
    toolCall: {
      result: { isError: status === 'not-checked' },
      contract: {
        toolName: name, status, violations: [], hasStructuredContent: true,
        isError: status === 'not-checked',
      },
    },
  });

describe('Playground Logs & Events filters', () => {
  let host: HTMLDivElement;
  let root: Root;
  const clearLogs = vi.fn();
  const runAgain = vi.fn();

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    clearLogs.mockClear();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const show = (responses: LogEntry[], isConnected = true) => act(() => root.render(
    <ResponsePanel
      responses={responses}
      autoScroll={false}
      setAutoScroll={vi.fn()}
      handleClearResponse={clearLogs}
      onRunAgain={runAgain}
      isConnected={isConnected}
      spaces={[]}
      onAddCardToSpace={vi.fn()}
      serverUrl="https://example.com/mcp"
      selectedTool={null}
      selectedResourceTemplate={null}
      toolParams={{}}
      resourceArgs={{}}
    />,
  ));
  const search = () => host.querySelector<HTMLInputElement>('input[type=search]')!;
  const errors = () => host.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  const rows = () => Array.from(host.querySelectorAll('.response-entry'));
  const buttons = (text: string) => Array.from(host.querySelectorAll('button')).find(node => node.textContent?.trim() === text);
  const filter = (value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search(), value);
    search().dispatchEvent(new Event('input', { bubbles: true }));
  });

  it('finds methods and tool names case-insensitively without reading argument values or output text', () => {
    show([
      log('info', 'Discovered four tools', { method: 'tools/list' }),
      log('request', { method: 'tools/call', params: { name: 'LookupWeather', arguments: { city: 'Oslo' } } }),
      toolResult('LookupWeather', 'pass'),
      toolResult('DifferentTool', 'pass'),
      log('error', 'Weather request failed', { method: 'tools/call', params: { name: 'LookupWeather' } }),
      log('info', 'Executing tool: LookupWeather...'),
      log('info', 'Unrelated note also mentioning LookupWeather'),
    ]);

    expect(rows()).toHaveLength(6);
    filter('  TOOLS/LIST ');
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('Discovered four tools');
    filter('loOKupWeaTHer');
    expect(rows()).toHaveLength(3);
    expect(rows()[2].textContent).toContain('Weather request failed');
    filter('Oslo');
    expect(rows()).toHaveLength(0);
    expect(host.querySelector('[role=status]')?.textContent).toBe('No logs match these filters.');
  });

  it('shows only real faults, labels structured faults, and intersects with search', () => {
    show([
      log('warning', 'Slow response'),
      log('error', 'Transport disconnected'),
      log('response', '{"jsonrpc":"2.0","id":1,"error":{"code":-32602,"message":"Bad request"}}'),
      log('sse_parsed', { jsonrpc: '2.0', id: 2, result: { isError: true } }),
      log('sse_event', { data: { error: { message: 'A successful event contains this business field' } } }),
      log('response', { jsonrpc: '2.0', result: { error: 'Normal result data' } }),
      toolResult('AlwaysFails', 'not-checked'),
      toolResult('InvalidSchema', 'fail'),
      toolResult('Successful', 'pass'),
    ]);

    act(() => errors().click());
    expect(rows()).toHaveLength(5);
    expect(rows().map(row => row.querySelector('.badge')?.textContent)).toEqual([
      'error', 'response · error', 'sse_parsed · error', 'tool_result · error', 'tool_result · error',
    ]);
    expect(rows().every(row => row.querySelector('.badge.bg-danger'))).toBe(true);
    filter(' alwaysFAILS ');
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('Result for AlwaysFails');
    expect(host.querySelector('[role=status]')?.textContent).toBe('Showing 1 of 9 log entries.');
  });

  it('can filter recorded connection failures without enabling replay while disconnected', () => {
    const entries = [log('error', 'Connection refused'), toolResult('LastSuccessful', 'pass')];
    show(entries);
    expect(buttons('Run again')).toBeDefined();
    show(entries, false);
    expect(buttons('Run again')).toBeUndefined();
    expect(host.querySelector('.panel-deactivated')).toBeNull();
    act(() => errors().click());
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('Connection refused');
    expect(buttons('Run again')).toBeUndefined();
  });

  it('distinguishes no logs from no matches and reset restores focus without clearing captured logs', () => {
    show([]);
    expect(host.textContent).toContain('Logs and events will appear here.');
    expect(buttons('Clear Logs')?.disabled).toBe(true);
    show([log('error', 'Connection refused')]);
    filter('unknown method');
    expect(host.textContent).toContain('No logs match these filters.');
    expect(buttons('Clear Logs')?.disabled).toBe(false);
    act(() => errors().click());
    act(() => buttons('Reset filters')!.click());
    expect(document.activeElement).toBe(search());
    expect(search().value).toBe('');
    expect(errors().checked).toBe(false);
    expect(rows()).toHaveLength(1);
    expect(clearLogs).not.toHaveBeenCalled();
    act(() => buttons('Clear Logs')!.click());
    expect(clearLogs).toHaveBeenCalledTimes(1);
  });
});
