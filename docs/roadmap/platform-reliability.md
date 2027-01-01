# Platform trust, latency and operational reliability

Goal: keep the fast, no-account native test workflow trustworthy as adoption grows. Invest in bounded resource usage, privacy by default and performance measured at the actual entry point, not vanity scores.

## Stacked increments
1. Privacy-safe proxy/Worker diagnostics: inventory auth and target-bearing paths, replace raw token/header/UID/URL/error logging with bounded outcome codes, exclude sensitive invocation URLs from logging through supported configuration where feasible, retain necessary anonymous operational counts. Fixtures must prove sensitive sentinels do not appear in logs; no credentials, deployment or production traffic tests.
2. Define evidence and cost boundaries for expensive checks, proxy concurrency and provider failure; use existing bounded controls and document which are approximate rather than promising hard spend caps. Design any quota/abuse protection independently from monetization, preserving core free feature availability.
3. Performance scaling coordinated with catalog epic (not duplicate implementation): observed /catalog production response was ~402 KB gzipped / 4.26 MB HTML, with 1,580 initial rows and ~39,094 tags. Target bounded, crawlable pages and progressive full-search index with accessibility, SEO and deterministic budgets; avoid regressing direct navigation, filters or evidence.
4. Review safe CI efficiency using actual timings while retaining unit, full E2E, first paint, chunk graph, links/SEO, axe and Lighthouse coverage; no cutting tests or lowering budgets to pass CI.

## Acceptance
- Existing CI is extensive; show concrete before/after measurements, synthetic regressions and expected compatibility. Never run public-target load tests or leak auth/target metadata. Keep aggregate service diagnostics helpful without collecting more user data.
- Fresh exact-head independent Astra and Opus review, all applicable hosted CI green. Draft epic remains pending until all included changes are integrated and reviewed; no deployment or merges by Dot.
