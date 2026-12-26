import { MemoryRouter } from 'react-router-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import NextStepsStrip from './NextStepsStrip';
import { completeNextStep, readCompletedSteps, readDismissedHints, resetOnboardingMemory } from '../utils/nextStepsProgress';
import { trackEvent } from '../utils/analytics';

vi.mock('../utils/analytics', () => ({ trackEvent: vi.fn() }));

let root: Root | undefined;
const endpoint = 'https://example.com/mcp';
const reportHref = `/report/${encodeURIComponent(endpoint)}`;
const mount = async (path = '/') => {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<MemoryRouter initialEntries={[path]}>
    <div className="result-region" tabIndex={-1}>
      <NextStepsStrip endpoint={endpoint} reportHref={reportHref} />
    </div>
  </MemoryRouter>));
  return host;
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetOnboardingMemory();
  vi.clearAllMocks();
});
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
  localStorage.clear();
  sessionStorage.clear();
  resetOnboardingMemory();
  vi.restoreAllMocks();
});

it('offers one optional readiness action and keeps all other actions collapsed', async () => {
  const host = await mount();
  const aside = host.querySelector('aside')!;
  expect(aside.getAttribute('aria-label')).toBe('Optional release checks');
  expect(aside.querySelector('p:not(.onboarding-hint-title)')?.textContent).toBe(
    'Checks protocol, authorization, CORS and tools. Shared report artifacts redact known credential patterns and values under recognized sensitive URL query keys. Other query values can remain; review the report and link before sharing.'
  );
  const mainLink = aside.querySelector('a')!;
  expect(mainLink.textContent?.trim()).toBe('Run readiness report');
  expect(mainLink.getAttribute('href')).toBe(reportHref);
  expect(aside.querySelector('details')?.open).toBe(false);
  expect(Array.from(aside.querySelectorAll('details a'), a => a.getAttribute('href'))).toEqual([
    `${reportHref}#report-badge-embed-title`,
    `/tools/breaking-changes?endpoint=${encodeURIComponent(endpoint)}`,
    '/ci',
  ]);
  await act(async () => mainLink.click());
  expect(trackEvent).toHaveBeenCalledWith('next_steps_click', { step: 'report' });
  // Clicking the link is not evidence that the report was generated.
  expect(readCompletedSteps()).not.toContain('report');
});

it('dismisses the single hint, restores result focus and remembers both older formats', async () => {
  const host = await mount();
  const dismiss = host.querySelector<HTMLButtonElement>('[aria-label="Dismiss optional release checks"]')!;
  dismiss.focus();
  await act(async () => dismiss.click());
  expect(host.querySelector('aside')).toBeNull();
  expect(document.activeElement).toBe(host.querySelector('.result-region'));
  expect(readDismissedHints()).toContain('share-report');
  expect(localStorage.getItem('mcptest-next-steps-dismissed')).toBe('true');
  expect(trackEvent).toHaveBeenCalledWith('next_steps_dismiss');
  await act(async () => root!.unmount());
  host.remove();
  expect((await mount()).querySelector('aside')).toBeNull();
});

it.each([
  ['mcptest-next-steps-dismissed', 'true'],
  ['mcptest-onboarding-dismissed', JSON.stringify(['share-report'])],
  ['mcptest-next-steps-completed', JSON.stringify(['tool', 'report'])],
])('honors existing browser state %s', async (key, value) => {
  localStorage.setItem(key, value);
  expect((await mount()).querySelector('aside')).toBeNull();
});

it('updates when a report is generated and honors older session progress', async () => {
  const host = await mount();
  expect(host.querySelector('aside')).not.toBeNull();
  await act(async () => completeNextStep('report'));
  expect(host.querySelector('aside')).toBeNull();
  await act(async () => root!.unmount());
  host.remove();
  localStorage.clear();
  sessionStorage.setItem('mcptest-next-steps-completed', JSON.stringify(['report']));
  expect((await mount()).querySelector('aside')).toBeNull();
});

it('can be dismissed when browser storage is blocked', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage disabled'); });
  const host = await mount();
  await act(async () => host.querySelector<HTMLButtonElement>('button')!.click());
  expect(host.querySelector('aside')).toBeNull();
});

it('never appears on shared call results', async () => {
  expect((await mount('/call/example.com/tool/test')).querySelector('aside')).toBeNull();
});
