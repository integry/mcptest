import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { getCatalogServerById } from '../utils/catalogUtils';
import ServerComparisonPanel from './ServerComparisonPanel';

describe('catalog comparison panel', () => {
  it('sanitizes shared links, adds/removes exact catalog servers and preserves keyboard focus', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const server = getCatalogServerById('context7')!;
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no target requests'));
    const cards = () => [...host.querySelectorAll('.server-comparison-card')].map(card => card.getAttribute('aria-label'));
    const link = () => host.querySelector<HTMLInputElement>('#server-comparison-link')!;
    const search = () => host.querySelector<HTMLInputElement>('#server-comparison-search')!;
    try {
      await act(async () => root.render(<MemoryRouter initialEntries={['/servers/context7/?compare=context7&compare=github&compare=https%3A%2F%2FSECRET.invalid&token=SECRET']}><ServerComparisonPanel server={server} /></MemoryRouter>));
      expect(cards()).toEqual(['Context7', 'GitHub']);
      expect(link().value).toBe('https://mcptest.io/servers/context7/?compare=context7&compare=github');
      expect(host.textContent).not.toContain('SECRET');
      expect(host.textContent).toContain('No live requests are sent');
      expect(host.textContent).toContain('Listing-declared connection');
      expect(host.textContent).toContain('Listing source: Publisher source');
      expect(host.textContent).not.toContain('Publisher-declared connection');
      expect(host.textContent).toContain('No retained capability snapshot');
      expect(host.querySelectorAll('a[href^="/report/"]').length).toBe(2);

      // Select a third server by typing through the controlled input, then
      // invoke the actual keyboard-accessible native Add button.
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search(), 'web_search_exa');
        search().dispatchEvent(new Event('input', { bubbles: true }));
      });
      const add = [...host.querySelectorAll<HTMLButtonElement>('.server-comparison-suggestions button')].find(button => button.textContent === 'Add Exa')!;
      expect(add).toBeDefined();
      await act(async () => add.click());
      expect(cards()).toEqual(['Context7', 'GitHub', 'Exa']);
      expect(host.textContent).toContain('3 of 3 selected');
      expect(host.querySelector('.server-comparison-suggestions')).toBeNull();
      expect(document.activeElement).toBe(search());
      expect(link().value).toContain('compare=exa');

      await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Remove GitHub from comparison"]')!.click());
      expect(cards()).toEqual(['Context7', 'Exa']);
      expect(link().value).not.toContain('github');
      expect(document.activeElement).toBe(search());
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      host.remove();
      fetch.mockRestore();
    }
  }, 30_000);
});
