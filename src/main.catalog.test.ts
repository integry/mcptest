import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DeferredMountOptions } from './staticPage/deferredMount';

const mocks = vi.hoisted(() => {
  const mountNow = vi.fn();
  return { mountNow, enhanceStaticPage: vi.fn(), deferMount: vi.fn((_options: DeferredMountOptions) => mountNow) };
});
vi.mock('./firebase', () => ({
  shouldRestoreAuthSession: () => false,
  loadFirebase: vi.fn(),
  scheduleAnalyticsLoad: vi.fn(),
}));
vi.mock('./staticPage/deferredMount', () => ({
  deferMountUntilInput: mocks.deferMount,
}));
vi.mock('./staticPage/staticPage', () => ({
  getDeferredStaticPage: (root: HTMLElement) => root,
  enhanceStaticPage: mocks.enhanceStaticPage,
  isHandledByStaticPage: vi.fn(),
}));

afterEach(() => {
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
  vi.clearAllMocks();
  vi.doUnmock('./bootstrapApp');
  vi.doUnmock('./staticPage/snapshotState');
});

describe('catalog startup', () => {
  it.each(['app', 'handoff', 'success'])('marks a direct page link honestly while preparing %s', async mode => {
    vi.resetModules();
    const render = vi.fn(async () => {});
    const prepareApp = mode === 'app' ? vi.fn().mockRejectedValue(new Error('offline app')) : vi.fn().mockResolvedValue(render);
    vi.doMock('./bootstrapApp', () => ({ prepareApp }));
    vi.doMock('./staticPage/snapshotState', () => {
      if (mode === 'handoff') throw new Error('offline handoff');
      return { snapshotStaticPageState: () => () => {} };
    });
    document.body.innerHTML = '<div id="root"><div data-catalog-mount="ready"></div></div>';
    window.history.replaceState(null, '', '/catalog?page=2');
    const view = document.querySelector('[data-catalog-mount]')!;
    const failed = vi.fn();
    view.addEventListener('catalog-mount-failed', failed);
    await import('./main');
    expect(view.getAttribute('data-catalog-mount')).toBe('loading');
    expect(mocks.mountNow).toHaveBeenCalledOnce();
    const calls = mocks.deferMount.mock.calls;
    const { prepare } = calls[calls.length - 1]![0];
    if (mode === 'success') {
      await expect(prepare()).resolves.toBe(render);
      expect(view.getAttribute('data-catalog-mount')).toBe('loading');
      expect(failed).not.toHaveBeenCalled();
    } else {
      await expect(prepare()).rejects.toThrow();
      expect(view.getAttribute('data-catalog-mount')).toBe('failed');
      expect(failed).toHaveBeenCalledOnce();
    }
    expect(prepareApp).toHaveBeenCalledWith(true);
  });

  it.each([
    '', '?q=', '?q=%20%20', '?auth=', '?auth=all', '?category=',
    '?category=all', '?sort=', '?sort=catalog-order',
    '?q=&auth=all&category=all&sort=catalog-order', '?utm_source=example', '?page=1',
  ])('keeps default query %s deferred on canonical and alias paths', async (query) => {
    for (const pathname of ['/catalog', '/catalog.html', '/catalog/index.html']) {
      vi.resetModules();
      document.body.innerHTML = '<div id="root"></div>';
      window.history.replaceState(null, '', pathname + query);
      await import('./main');
      expect(mocks.mountNow).not.toHaveBeenCalled();
      expect(mocks.enhanceStaticPage).toHaveBeenLastCalledWith(expect.any(HTMLElement), mocks.mountNow, false);
    }
  });

  it.each(['?q=github', '?auth=oauth', '?category=Developer%20Tools', '?sort=name', '?q=&auth=oauth', '?page=2']) (
    'mounts non-default query %s immediately on canonical and alias paths', async (query) => {
      for (const pathname of ['/catalog', '/catalog.html', '/catalog/index.html']) {
        vi.resetModules();
        mocks.mountNow.mockClear();
        document.body.innerHTML = '<div id="root"></div>';
        window.history.replaceState(null, '', pathname + query);
        await import('./main');
        expect(mocks.mountNow).toHaveBeenCalledOnce();
        expect(mocks.enhanceStaticPage).toHaveBeenLastCalledWith(expect.any(HTMLElement), mocks.mountNow, true);
      }
    }
  );
});
