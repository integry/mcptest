# Evidence-led MCP catalog discovery

Goal: make mcptest.io the fastest accurate route from finding a server to understanding what it can do, comparing alternatives, and testing it. Build on the existing catalog, public MCP discovery endpoint, submission workflow and #251 trust roadmap.

## Stacked increments
1. Improve query relevance: search terms rather than only contiguous substrings, include observed tool names via compact lazy/static evidence, explain why a server matched, preserve existing filters and keyboard accessibility. Keep web/Worker matching aligned where practical and explicitly label observed evidence vs publisher claims.
2. Add meaningful comparisons and evidence-filtered discovery (auth, transport, protocol, freshness, unknown/stale; never conflate readiness with popularity). Direct handoff to playground/report without leaking credential-bearing URLs. Preserve SEO/pre-render and deep-link behavior.
3. Improve listing updates and publisher evidence/provenance; reviewable ingestion from licensed/authorized official sources with normalized dedupe, per-source timestamps, no automatic unreviewed catalog writes or arbitrary endpoint execution. Keep community submission flow intact.
4. Add per-server evidence and update workflows coordinated with #250/#251; support clear unknowns and multi-endpoint evidence. Never sell rank, trust labels, or a score.

## Acceptance
- Use actual, relevant data from the catalog, and verify representative queries on desktop/mobile, both observed and unknown capability cases. No catalog JSON/logo batch conflicts with #859/#886/#888 or community submissions. Measure bundle/payload costs and retain first-paint/Lighthouse budgets.
- Keep existing discovery free and accessible; no paid search, coverage, or security gating. Test on local fixtures; no mass production probes.
- Child PRs must independently pass exact-head Astra/Opus reviews and hosted CI. Aggregate epic remains draft until integration and all children review complete.

## Evidence
At b6c5caca the catalog lists 1,580 servers, with observed capabilities for 679. The web search uses a contiguous text match and omits observed tool names, whereas the catalog Worker search tokenizes and ranks terms including tools. This is a high-impact opportunity without adding unverified listings or endpoint traffic.
