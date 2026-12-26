// Catalog badge route: GET /badge/server/<catalog id>.svg
//
// Validation data is bundled at build time from src/data/catalogValidation.json,
// so a badge request is a pure lookup. It never contacts the MCP server, which keeps
// badges cheap and prevents the route from being used to scan arbitrary endpoints.
// Redeploy the worker after `npm run validate-catalog` to publish fresh results.
import catalogValidation from "../../src/data/catalogValidation.json";
import { getCatalogBadgePresentation, renderCatalogBadgeSvg } from "../../src/utils/badges.ts";

const BADGE_PATH_PREFIX = "/badge/server/";

// These defaults are shared with published-report badges. Catalog-specific
// freshness caps are computed below; undated responses are cached briefly.
export const KNOWN_BADGE_CACHE_CONTROL = "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400";
export const UNKNOWN_BADGE_CACHE_CONTROL = "public, max-age=300, s-maxage=300";

const validationById = new Map(
  (Array.isArray(catalogValidation) ? catalogValidation : [])
    .filter((entry) => entry && typeof entry.serverId === "string")
    .map((entry) => [entry.serverId, entry])
);

// A catalog badge can expire while a Worker isolate or intermediary remains
// alive. Unlike published-report badges, do not permit stale-while-revalidate,
// and cap cache lifetimes at the exact freshness boundary.
const catalogCacheControl = ({ checkedAt, freshForMs }) => {
  if (!checkedAt) return UNKNOWN_BADGE_CACHE_CONTROL;
  const seconds = freshForMs > 0 ? Math.min(3600, Math.floor(freshForMs / 1000)) : 3600;
  return `public, max-age=${seconds}, s-maxage=${seconds}, must-revalidate`;
};

const catalogIdFromPath = (pathname) => {
  const segment = pathname.slice(BADGE_PATH_PREFIX.length);
  if (!segment.endsWith(".svg") || segment.includes("/")) return undefined;
  try {
    return decodeURIComponent(segment.slice(0, -".svg".length));
  } catch {
    return undefined;
  }
};

/** Returns a badge response for /badge/server/* requests, or undefined for any other route. */
export function handleBadgeRequest(request) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(BADGE_PATH_PREFIX)) return undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  const serverId = catalogIdFromPath(url.pathname);
  const validation = serverId === undefined ? undefined : validationById.get(serverId);
  // Unknown ids still return 200 and never create entries in an isolate cache.
  const badge = getCatalogBadgePresentation(validation);
  return new Response(request.method === "HEAD" ? null : renderCatalogBadgeSvg(badge), {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": catalogCacheControl(badge),
      "Access-Control-Allow-Origin": "*",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      "X-Content-Type-Options": "nosniff",
      "X-Badge-Result": badge.variant,
      "X-Badge-Scope": "catalog-connection-probe",
      ...(badge.checkedAt ? { "X-Catalog-Checked-At": badge.checkedAt } : {}),
      "Access-Control-Expose-Headers": "X-Badge-Result, X-Badge-Scope, X-Catalog-Checked-At",
    },
  });
}
