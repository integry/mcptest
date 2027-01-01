# Portable release handoffs and optional managed team evidence

Goal: make MCPTest useful for release signoff across maintainers and teams without charging for the core inspector, CLI, readiness report, monitoring, public catalog, security analysis or trust signals promised in #254. Start with a free local utility; validate demand before building billing, hosted retention or generic server hosting.

## Stacked increments
1. Free local release handoff: import existing redacted report artifacts, synthesize a bounded review record with observation source, timestamp, target identity, change summary and explicit untested/inferred evidence. Export Markdown or validated JSON locally. No new target network calls, accounts, secret entry or paid vendor API.
2. Before/after review flow with redacted provenance and a clearly operator-selected baseline, shareable private file; distinguish browser, proxy, headless and model/host inference. Don't call external host behavior verified when no observation exists.
3. Optional OpenAPI-to-test-design prototype as a separate slice: offline file input, audited op selection, schema-derived expectations and explicit unsupported methods, no invocation or arbitrary deployment. Reuse deterministic contracts rather than generate opaque scripts or unsafe endpoints.
4. Market validation only before paid implementation. Test demand for opt-in managed workspace retention, approvals and handoffs, or one-time vendor release dossier. Do not collect customer secrets or personal data, promise SLA, alter free capabilities or add checkout without explicit authorization. If no demand, stop.

## Evidence and economics
[MCPJam](https://www.mcpjam.com/pricing) advertises free inspector/CI and paid retention/credits ($24/month on annual billing at research time); [MCP Canary](https://mcpcanary.com/) offers paid synthetic monitoring; [FastMCP](https://www.prefect.io/fastmcp/hosting) and [Speakeasy](https://www.speakeasy.com/product/hosted-mcp-server) already sell hosted and API-to-MCP solutions. These are supply signals, not demonstrated willingness to pay on MCPTest. Generic hosting, pay-per-badge or paywalled inspector are weak first bets. A $49 workspace plan with 10 endpoints, two regions and 96 daily checks would imply 57,600 region-checks/month; at 80% gross margin ≤$9.80 total direct cost, or less than $0.000171/check before storage/payment/support. Never substitute paid model inference invisibly for deterministic checks. Prices and pilot thresholds are hypotheses, not commitments.

## Boundaries
Private local-by-default artifacts and no raw tool results, secrets, private endpoint URLs or trust certification claims. Use bounded schema validation and fake fixtures. No paid gating of #249–#253, no hosting arbitrary code or live third-party testing, no payments or deployment. Child PRs require independent exact-head Astra/Opus and applicable hosted CI; draft aggregate only becomes ready after integrated verification.
