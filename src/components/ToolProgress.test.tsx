import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import ParamsPanel from './ParamsPanel';
import type { ToolCallProgress } from '../hooks/useToolCallProgress';

describe('inspector request progress', () => {
  it('updates a stable accessible status, shows reported numbers, and clears after the call', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const render = (running: boolean, progress?: ToolCallProgress) => act(() => root.render(
      <MemoryRouter>
        <ParamsPanel
          selectedTool={{ name: 'fixture', inputSchema: { type: 'object' } }}
          selectedResourceTemplate={null} selectedPrompt={null}
          toolParams={{}} resourceArgs={{}} promptParams={{}}
          isConnected isConnecting={false}
          handleParamChange={vi.fn()} handleResourceArgChange={vi.fn()}
          handleExecuteTool={vi.fn()} handleExecutePrompt={vi.fn()} handleAccessResource={vi.fn()}
          parseUriTemplateArgs={() => []}
          toolHistory={[]} resourceHistory={[]} setToolParams={vi.fn()} setResourceArgs={vi.fn()}
          isExecuting={running} executionStartTime={running ? Date.now() : null}
          toolCallProgress={progress}
        />
      </MemoryRouter>
    ));
    const status = () => host.querySelector('[role="status"][aria-label="Tool call progress"]');
    try {
      render(false);
      const region = status();
      expect(region?.textContent).toBe('');
      render(true, { toolName: 'fixture', progress: 1, total: 3, message: '<b>Preparing</b>' });
      expect(status()).toBe(region);
      expect(region?.textContent).toContain('1 / 3');
      expect(region?.textContent).toContain('<b>Preparing</b>');
      expect(region?.querySelector('b')).toBeNull();
      expect(host.querySelector<HTMLButtonElement>('#executeBtn')?.disabled).toBe(true);
      render(true, { toolName: 'fixture', progress: 2 });
      expect(region?.textContent).toBe('Server progress for fixture: 2');
      render(false);
      expect(region?.textContent).toBe('');
      expect(host.querySelector<HTMLButtonElement>('#executeBtn')?.disabled).toBe(false);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
