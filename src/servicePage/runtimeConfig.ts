import { resolveServicePageConfig, type ServicePageConfig } from './config.mts';

/* Read each build-time variable by name, keeping all service-only API and
 * widget configuration behind the lazy service-page route. Node build scripts
 * continue passing their own environment to resolveServicePageConfig. */
export const SERVICE_PAGE: ServicePageConfig = resolveServicePageConfig({
  VITE_SERVICE_PAGE_ENABLED: import.meta.env.VITE_SERVICE_PAGE_ENABLED,
  VITE_SERVICE_API: import.meta.env.VITE_SERVICE_API,
  VITE_SOLV_ENDPOINT: import.meta.env.VITE_SOLV_ENDPOINT,
  VITE_SOLV_QUOTE_ASSISTANT_KEY: import.meta.env.VITE_SOLV_QUOTE_ASSISTANT_KEY,
});
