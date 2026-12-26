import { isServicePageFlagOn } from './flag.mts';

/* The browser route flag is needed even before the app loads. Do not import
 * the API or quote-assistant configuration from this entry-point dependency;
 * those are only needed by the lazy service page (runtimeConfig.ts). */
export const SERVICE_PAGE_ENABLED = isServicePageFlagOn(import.meta.env.VITE_SERVICE_PAGE_ENABLED);

/** For src/utils/appRoutes.ts and src/content/navigationLinks.ts, which Node scripts share. */
export const APP_ROUTE_OPTIONS = { servicePage: SERVICE_PAGE_ENABLED } as const;
