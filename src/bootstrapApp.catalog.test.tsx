import { afterEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  getRouteView: vi.fn(), preload: vi.fn(), capture: vi.fn(),
}));
vi.mock('./views/deferredViews', () => ({ getRouteView: mocks.getRouteView, preloadViewsForPath: mocks.preload }));
vi.mock('./App', () => ({ default: () => null }));
vi.mock('./context/AuthContext', () => ({ AuthProvider: ({ children }: { children: unknown }) => children }));
vi.mock('./content/prerenderedArticle', () => ({ capturePrerenderedArticle: mocks.capture }));
import { prepareApp } from './bootstrapApp';

afterEach(() => {
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('catalog/profile preload failure', () => {
  it.each([['catalog', '/catalog?page=2'], ['server-profile', '/servers/context7/']])(
    'preserves genuine static %s instead of committing rejected route chunk', async (route, path) => {
      document.body.innerHTML = '<div id="root"><main data-deferred-mount><a href="/catalog">Working static content</a></main></div>';
      history.replaceState(null, '', path);
      mocks.getRouteView.mockReturnValue(route);
      mocks.preload.mockRejectedValue(new Error('offline inventory chunk'));
      const original = document.querySelector('#root > main');
      await expect(prepareApp(true)).rejects.toThrow('offline inventory chunk');
      expect(document.querySelector('#root > main')).toBe(original);
      expect(original?.textContent).toContain('Working static content');
      expect(mocks.preload).toHaveBeenCalledWith(location.pathname, location.search);
    },
  );

  it.each(['catalog', 'server-profile', 'article'])('still allows the app shell to mount when appropriate after %s rejection', async route => {
    document.body.innerHTML = '<div id="root"></div>';
    mocks.getRouteView.mockReturnValue(route);
    mocks.preload.mockRejectedValue(new Error('offline chunk'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Catalog/profile app-only entries need the shell and route error boundary;
    // other views retain the existing preload-failure behavior.
    await expect(prepareApp(route === 'article')).resolves.toBeTypeOf('function');
  });
});
