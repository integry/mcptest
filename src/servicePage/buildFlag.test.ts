import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalAliasPath, SERVICE_PAGE_PATH } from '../utils/appRoutes';

afterEach(() => {
  vi.doUnmock('./config.mts');
  vi.unstubAllEnvs();
  vi.resetModules();
});

const stubBuild = (flag: string) => {
  vi.resetModules();
  vi.stubEnv('VITE_SERVICE_PAGE_ENABLED', flag);
  vi.stubEnv('VITE_SERVICE_API', 'https://service.example.invalid/base/');
  vi.stubEnv('VITE_SOLV_ENDPOINT', 'https://chat.example.invalid/');
  vi.stubEnv('VITE_SOLV_QUOTE_ASSISTANT_KEY', 'pk_quote');
};

describe('the lightweight browser service route flag', () => {
  it('resolves route aliases without evaluating the lazy service config', async () => {
    stubBuild(' true ');
    vi.doMock('./config.mts', () => { throw new Error('Service configuration must not run on the initial route check'); });
    const { SERVICE_PAGE_ENABLED, APP_ROUTE_OPTIONS } = await import('./buildFlag');
    expect(SERVICE_PAGE_ENABLED).toBe(true);
    expect(canonicalAliasPath(`${SERVICE_PAGE_PATH}/`, APP_ROUTE_OPTIONS)).toBe(SERVICE_PAGE_PATH);
  });

  it.each(['true', ' true ', '', 'false', 'TRUE', '1'])('agrees with normalized lazy config for flag %j', async flag => {
    stubBuild(flag);
    const { SERVICE_PAGE_ENABLED, APP_ROUTE_OPTIONS } = await import('./buildFlag');
    const { SERVICE_PAGE } = await import('./runtimeConfig');
    const enabled = flag.trim() === 'true';
    expect(SERVICE_PAGE_ENABLED).toBe(enabled);
    expect(APP_ROUTE_OPTIONS.servicePage).toBe(enabled);
    expect(SERVICE_PAGE).toEqual(enabled ? {
      enabled: true,
      serviceApi: 'https://service.example.invalid/base',
      quoteAssistant: { endpoint: 'https://chat.example.invalid', assistantKey: 'pk_quote' },
    } : { enabled: false, serviceApi: null, quoteAssistant: null });
    expect(canonicalAliasPath(`${SERVICE_PAGE_PATH}/`, APP_ROUTE_OPTIONS)).toBe(enabled ? SERVICE_PAGE_PATH : null);
  });
});
