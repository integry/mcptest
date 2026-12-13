---
title: "What changed in MCP, November 2026"
navTitle: "MCP changes, Nov 2026"
summary: "MCP changes from 2026-10-20 to 2026-11-20: the Events extension SEP is final, specification releases move to March and September, and the C# SDK fixes a session hijacking vulnerability."
track: reference
level: practitioner
order: 61
category: Monthly digest
readingTimeMinutes: 9
lastReviewed: "2026-12-03"
metaTitle: "What changed in MCP, November 2026 | mcptest.io"
metaDescription: "MCP changes from 2026-10-20 to 2026-11-20: Events extension, release cycle, SDK releases and security fixes, client updates, and remote servers."
relatedSlugs:
  - mcp-changes-2026-10
  - mcp-protocol-versions-explained
  - mcp-clients-compared
  - mcp-protocol-timeline
sourceLinks:
  - title: "MCP draft specification changelog"
    url: "https://modelcontextprotocol.io/specification/draft/changelog"
  - title: "Update OAuth Client ID Metadata Document references (PR #3521)"
    url: "https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3521"
  - title: "OAuth Client ID Metadata Document, draft 03"
    url: "https://datatracker.ietf.org/doc/html/draft-ietf-oauth-client-id-metadata-document-03"
  - title: "Restore optional _meta on input requests and responses (PR #3469)"
    url: "https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3469"
  - title: "SEP-3415: Events Extension (PR #3415)"
    url: "https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3415"
  - title: "SEP-3415: Events Extension"
    url: "https://modelcontextprotocol.io/seps/3415-events-extension"
  - title: "Events extension repository"
    url: "https://github.com/modelcontextprotocol/ext-events"
  - title: "Register the Events extension (PR #3568)"
    url: "https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3568"
  - title: "SEP-3392: Extension Lifecycle (PR #3392)"
    url: "https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3392"
  - title: "SEP-3392: Extension Lifecycle"
    url: "https://modelcontextprotocol.io/seps/3392-extension-lifecycle"
  - title: "SEP-3398: Release Cycle Updates (PR #3398)"
    url: "https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3398"
  - title: "MCP blog: A More Predictable Release Cycle for MCP (2026-11-11)"
    url: "https://blog.modelcontextprotocol.io/posts/mcp-release-cycle/"
  - title: "SEP-3398: Release Cycle Updates"
    url: "https://modelcontextprotocol.io/seps/3398-release-cycle-updates"
  - title: "Working-group sponsored SEP process (PR #3529)"
    url: "https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3529"
  - title: "Close oneOf type-check bypass and render SEP-2106 Tool examples (PR #3185)"
    url: "https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3185"
  - title: "Correct 2026-07-28 and draft content (PR #3516)"
    url: "https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3516"
  - title: "Rework the authorization guide for the 2026-07-28 specification (PR #3518)"
    url: "https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3518"
  - title: "Clarify extension negotiation for initialization-based versions (PR #3364)"
    url: "https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3364"
  - title: "Stop presenting deprecated features as current (PR #3552)"
    url: "https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3552"
  - title: "TypeScript SDK v2.4.0"
    url: "https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.4.0"
  - title: "TypeScript SDK 1.32.2"
    url: "https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/1.32.2"
  - title: "C# SDK v2.3.0"
    url: "https://github.com/modelcontextprotocol/csharp-sdk/releases/tag/v2.3.0"
  - title: "C# SDK v2.3.1"
    url: "https://github.com/modelcontextprotocol/csharp-sdk/releases/tag/v2.3.1"
  - title: "C# SDK v1.4.2"
    url: "https://github.com/modelcontextprotocol/csharp-sdk/releases/tag/v1.4.2"
  - title: "C# SDK advisory GHSA-x863-g495-4cjc"
    url: "https://github.com/modelcontextprotocol/csharp-sdk/security/advisories/GHSA-x863-g495-4cjc"
  - title: "C# SDK v2.4.0"
    url: "https://github.com/modelcontextprotocol/csharp-sdk/releases/tag/v2.4.0"
  - title: "Java SDK v2.2.0-M2"
    url: "https://github.com/modelcontextprotocol/java-sdk/releases/tag/v2.2.0-M2"
  - title: "Java SDK v2.2.0"
    url: "https://github.com/modelcontextprotocol/java-sdk/releases/tag/v2.2.0"
  - title: "Kotlin SDK 0.16.0"
    url: "https://github.com/modelcontextprotocol/kotlin-sdk/releases/tag/0.16.0"
  - title: "Go SDK v1.9.0-pre.1"
    url: "https://github.com/modelcontextprotocol/go-sdk/releases/tag/v1.9.0-pre.1"
  - title: "Rust SDK rmcp-v3.7.0"
    url: "https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.7.0"
  - title: "Rust SDK rmcp-v3.8.0"
    url: "https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.8.0"
  - title: "Rust SDK advisory GHSA-5p52-q7pq-9fq2"
    url: "https://github.com/modelcontextprotocol/rust-sdk/security/advisories/GHSA-5p52-q7pq-9fq2"
  - title: "Rust SDK rmcp-v3.9.0"
    url: "https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.9.0"
  - title: "Rust SDK rmcp-v3.10.0"
    url: "https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.10.0"
  - title: "Rust SDK rmcp-v3.11.0"
    url: "https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.11.0"
  - title: "Rust SDK advisory GHSA-c9f9-cp8h-jcj5"
    url: "https://github.com/modelcontextprotocol/rust-sdk/security/advisories/GHSA-c9f9-cp8h-jcj5"
  - title: "Ruby SDK v1.8.1"
    url: "https://github.com/modelcontextprotocol/ruby-sdk/releases/tag/v1.8.1"
  - title: "Ruby SDK v1.8.2"
    url: "https://github.com/modelcontextprotocol/ruby-sdk/releases/tag/v1.8.2"
  - title: "Ruby SDK v1.9.0"
    url: "https://github.com/modelcontextprotocol/ruby-sdk/releases/tag/v1.9.0"
  - title: "Ruby SDK v1.10.0"
    url: "https://github.com/modelcontextprotocol/ruby-sdk/releases/tag/v1.10.0"
  - title: "Ruby SDK v1.11.0"
    url: "https://github.com/modelcontextprotocol/ruby-sdk/releases/tag/v1.11.0"
  - title: "PHP SDK v0.10.0"
    url: "https://github.com/modelcontextprotocol/php-sdk/releases/tag/v0.10.0"
  - title: "Java SDK advisory GHSA-hp8w-r5wh-cw9q"
    url: "https://github.com/modelcontextprotocol/java-sdk/security/advisories/GHSA-hp8w-r5wh-cw9q"
  - title: "Java SDK advisory GHSA-2hm9-qff2-hrpj"
    url: "https://github.com/modelcontextprotocol/java-sdk/security/advisories/GHSA-2hm9-qff2-hrpj"
  - title: "Java SDK advisory GHSA-w83x-jw8h-w4rj"
    url: "https://github.com/modelcontextprotocol/java-sdk/security/advisories/GHSA-w83x-jw8h-w4rj"
  - title: "Rust SDK advisory GHSA-4432-vg92-fqh6"
    url: "https://github.com/modelcontextprotocol/rust-sdk/security/advisories/GHSA-4432-vg92-fqh6"
  - title: "Python SDK releases"
    url: "https://github.com/modelcontextprotocol/python-sdk/releases"
  - title: "Swift SDK releases"
    url: "https://github.com/modelcontextprotocol/swift-sdk/releases"
  - title: "MCP Inspector 2.12.0"
    url: "https://github.com/modelcontextprotocol/inspector/releases/tag/2.12.0"
  - title: "MCP Inspector 2.16.0"
    url: "https://github.com/modelcontextprotocol/inspector/releases/tag/2.16.0"
  - title: "MCP Inspector advisory GHSA-q978-78c7-phqw"
    url: "https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-q978-78c7-phqw"
  - title: "MCP Inspector advisory GHSA-vcc9-3xgm-p9v4"
    url: "https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-vcc9-3xgm-p9v4"
  - title: "MCP Inspector 1.0.3"
    url: "https://github.com/modelcontextprotocol/inspector/releases/tag/1.0.3"
  - title: "MCP Inspector advisory GHSA-4fc4-wcmh-4g86"
    url: "https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-4fc4-wcmh-4g86"
  - title: "MCP Inspector advisory GHSA-6x67-4w4w-9f3w"
    url: "https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-6x67-4w4w-9f3w"
  - title: "Claude Code changelog"
    url: "https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md"
  - title: "Claude release notes"
    url: "https://support.claude.com/en/articles/12138966-release-notes"
  - title: "OpenAI Apps SDK changelog"
    url: "https://developers.openai.com/apps-sdk/changelog"
  - title: "ChatGPT release notes"
    url: "https://help.openai.com/en/articles/6825453-chatgpt-release-notes"
  - title: "Cursor changelog"
    url: "https://cursor.com/changelog"
  - title: "VS Code 1.144 release notes"
    url: "https://code.visualstudio.com/updates/v1_144#_connect-services-with-copilot-connectors-preview"
  - title: "VS Code 1.145 release notes: tools provided by MCP Apps"
    url: "https://code.visualstudio.com/updates/v1_145#_support-for-tools-provided-by-mcp-apps"
  - title: "VS Code 1.145 release notes: managed MCP allowlists"
    url: "https://code.visualstudio.com/updates/v1_145#_managed-mcp-allowlists-take-precedence-over-registry-only-access"
  - title: "VS Code 1.146 release notes"
    url: "https://code.visualstudio.com/updates/v1_146#_skills-over-mcp-preview"
  - title: "VS Code 1.147 release notes"
    url: "https://code.visualstudio.com/updates/v1_147#_skills-over-mcp"
  - title: "Devin Desktop (formerly Windsurf) changelog"
    url: "https://docs.devin.ai/desktop/changelog"
  - title: "Gemini CLI v0.66.0"
    url: "https://github.com/google-gemini/gemini-cli/releases/tag/v0.66.0"
  - title: "Gemini CLI: opt-in private network endpoints for MCP OAuth (PR #29844)"
    url: "https://github.com/google-gemini/gemini-cli/pull/29844"
  - title: "Codex rust-v0.164.0"
    url: "https://github.com/openai/codex/releases/tag/rust-v0.164.0"
  - title: "Codex rust-v0.165.0"
    url: "https://github.com/openai/codex/releases/tag/rust-v0.165.0"
  - title: "Codex rust-v0.170.0"
    url: "https://github.com/openai/codex/releases/tag/rust-v0.170.0"
  - title: "Codex rust-v0.171.0"
    url: "https://github.com/openai/codex/releases/tag/rust-v0.171.0"
  - title: "Cloudflare changelog: Cloudflare MCP servers no longer serve /sse (2026-10-22)"
    url: "https://developers.cloudflare.com/changelog/post/2026-10-22-cloudflare-mcp-servers-retire-sse/"
  - title: "Atlassian Rovo MCP Server changelog"
    url: "https://developer.atlassian.com/cloud/rovo-mcp/changelog/"
  - title: "Figma release notes: Figma Weave models via the Figma MCP (2026-10-26)"
    url: "https://www.figma.com/release-notes/?title=access-video-and-image-models-from-figma-weave-via-the-figma-mcp"
  - title: "Figma release notes: allowlist of approved OAuth apps, including MCP clients (2026-11-17)"
    url: "https://www.figma.com/release-notes/?title=manage-an-allowlist-of-approved-oauth-apps-including-mcp-clients"
  - title: "Google Cloud: API Keys release notes (2026-11-12)"
    url: "https://docs.cloud.google.com/api-keys/docs/release-notes"
  - title: "Google Cloud: Dataflow release notes (2026-11-18)"
    url: "https://docs.cloud.google.com/dataflow/docs/release-notes"
---

This digest covers 2026-10-20 to 2026-11-20. It lists changes to the MCP specification, the official SDKs, the major clients and notable remote servers. Each item links its source. Anything that could not be verified from a primary source dated in the window is left out.

## Specification

The window has no new specification revision. 2026-07-28 is still current. The [draft changelog](https://modelcontextprotocol.io/specification/draft/changelog) has its first two entries since that release, both listed here.

- **Draft: newer Client ID Metadata Document reference** ([PR #3521](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3521), merged 2026-11-09). The draft moves from version 00 to [version 03](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-client-id-metadata-document-03) of the IETF document, and implementations that support these documents must follow it. Published revisions keep their reference.
- **Draft: `_meta` restored on input requests and responses** ([PR #3469](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3469), merged 2026-11-06). `CreateMessageRequestParams`, `ElicitRequestFormParams`, `ElicitRequestURLParams`, `ElicitResult` and `ListRootsResult` get back the optional `_meta` that 2026-07-28 dropped by accident. The published 2026-07-28 schema is unchanged.
- **SEP-3415, Events Extension, is Final** ([PR #3415](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3415), merged 2026-11-19). An Extensions Track SEP with the identifier `io.modelcontextprotocol/events`. A client lists event types with `events/list` and receives events by polling (`events/poll`), on a stream (`events/stream`) or at a webhook (`events/subscribe`). An opaque cursor lets it resume after a disconnect. The [SEP page](https://modelcontextprotocol.io/seps/3415-events-extension) has the rationale; the specification is in [ext-events](https://github.com/modelcontextprotocol/ext-events) at the Beta stage ([PR #3568](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3568), merged 2026-11-20).
- **SEP-3392, Extension Lifecycle, is Final** ([PR #3392](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3392), merged 2026-10-29). A Process SEP. Extensions are Experimental, Beta or Stable, and may be promoted to core. Experimental and Beta extensions may make breaking changes under the same identifier. Stable extensions change only with a new core revision. The [SEP](https://modelcontextprotocol.io/seps/3392-extension-lifecycle) classifies `ext-apps` and `ext-auth` as Stable, and `ext-skills`, `ext-tasks` and `ext-server-card` as Beta.
- **SEP-3398, Release Cycle Updates, merged as Accepted** ([PR #3398](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3398), merged 2026-10-27). A Process SEP: specification releases come on the last Tuesday of March and September. The [2026-11-11 announcement](https://blog.modelcontextprotocol.io/posts/mcp-release-cycle/) targets 2027-03-30 for the next one, which the [SEP](https://modelcontextprotocol.io/seps/3398-release-cycle-updates) says was previously targeted for December 2026.
- **Working groups sponsor SEPs** ([PR #3529](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3529), merged 2026-11-12). Governance: the contributing guide and SEP guidelines now follow the sponsorship rules of SEP-3398.
- **2026-07-28 schema text clarified, no new fields.** Schema comments now advise declaring `properties` at the schema root and using `oneOf` branches only for presence checks such as `required` ([PR #3185](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3185), merged 2026-11-06). The `InvalidParamsError` text now says that invalid tool arguments are reported as tool execution errors with `isError` set to true, not as `-32602` ([PR #3516](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3516), merged 2026-11-16). Both changes also apply to the draft.
- **Documentation.** The authorization guide makes Client ID Metadata Documents the main registration path and marks Dynamic Client Registration deprecated ([PR #3518](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3518), merged 2026-11-08). The extensions overview describes how extensions are negotiated through `initialize` on 2025-11-25 ([PR #3364](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3364), merged 2026-10-28). The architecture and base protocol overview pages no longer present sampling, roots and logging as current features ([PR #3552](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3552), merged 2026-11-16).

## SDK releases

| SDK, version (date) | Changes you will notice |
| --- | --- |
| **TypeScript** [v2.4.0](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.4.0) (2026-10-23) | `x-mcp-header` on a `number` parameter is rejected: the client does not list the tool and the server answers a call with `-32020`. Adds Skills over MCP (SEP-2640) and an opt-in `scopeForRefresh`. `createMcpHandler` sends `Allow: POST` on every `405`. |
| **TypeScript 1.x** [1.32.2](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/1.32.2) (2026-10-23) | Tools, resources and prompts can be registered after `connect()` when the capability was declared. |
| **C#** [v2.3.0](https://github.com/modelcontextprotocol/csharp-sdk/releases/tag/v2.3.0) (2026-10-20) | `McpClient.ServerInfo` is nullable. On Streamable HTTP, 2026-07-28 responses wait for the first protocol message before sending headers. OAuth no longer counts toward the discovery probe timeout. |
| **C#** [v2.3.1](https://github.com/modelcontextprotocol/csharp-sdk/releases/tag/v2.3.1) and [v1.4.2](https://github.com/modelcontextprotocol/csharp-sdk/releases/tag/v1.4.2) (2026-11-03) | Security: authenticated users without an ID claim could share a stateful session ([GHSA-x863-g495-4cjc](https://github.com/modelcontextprotocol/csharp-sdk/security/advisories/GHSA-x863-g495-4cjc), high). 1.4.2 also validates PKCE support and the metadata issuer. |
| **C#** [v2.4.0](https://github.com/modelcontextprotocol/csharp-sdk/releases/tag/v2.4.0) (2026-11-07) | Adds an experimental Skills package. The legacy OAuth metadata fallback needs an explicit opt-in. Refresh tokens are kept when a refresh response omits them. |
| **Java** [v2.2.0-M2](https://github.com/modelcontextprotocol/java-sdk/releases/tag/v2.2.0-M2) (2026-11-13, milestone), [v2.2.0](https://github.com/modelcontextprotocol/java-sdk/releases/tag/v2.2.0) (2026-11-16) | A 2026-07-28 server and client in `io.modelcontextprotocol.modern`, next to the existing ones. The new server rejects `initialize` and lists its supported versions. `McpTransportContext` loses content-based `equals`. Roots, sampling and logging APIs are deprecated. |
| **Kotlin** [0.16.0](https://github.com/modelcontextprotocol/kotlin-sdk/releases/tag/0.16.0) (2026-10-27) | Streamable HTTP sessions expire after 30 idle minutes (then `404`) and are capped at 10,000 (then `503`). `GET` without a session ID answers `400`. The SSE transport is deprecated. WebSocket messages are capped at 16 MiB. |
| **Go** [v1.9.0-pre.1](https://github.com/modelcontextprotocol/go-sdk/releases/tag/v1.9.0-pre.1) (2026-11-17, pre-release) | HTTP clients do not follow cross-origin redirects unless the `http.Client` sets `CheckRedirect`. SSE keep-alive comments every 30 seconds on idle POST streams. Seven `MCPGODEBUG` flags are removed and eight added. |
| **Rust (`rmcp`)** [rmcp-v3.7.0](https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.7.0) (2026-10-22), [rmcp-v3.8.0](https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.8.0) (2026-10-26) | 3.7.0 fixes a metadata SSRF filter ([GHSA-5p52-q7pq-9fq2](https://github.com/modelcontextprotocol/rust-sdk/security/advisories/GHSA-5p52-q7pq-9fq2), medium), allows cross-origin `resource_metadata` URLs and keeps `401`/`403` when the body is a JSON-RPC error. 3.8.0 stops SSE reconnects on permanent `GET` errors. |
| **Rust (`rmcp`)** [rmcp-v3.9.0](https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.9.0) (2026-11-05), [rmcp-v3.10.0](https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.10.0) (2026-11-12), [rmcp-v3.11.0](https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.11.0) (2026-11-17) | 3.9.0 fixes unbounded response buffering in clients ([GHSA-c9f9-cp8h-jcj5](https://github.com/modelcontextprotocol/rust-sdk/security/advisories/GHSA-c9f9-cp8h-jcj5), medium) and adds Skills. 3.10.0 loads skills from a directory tree. 3.11.0 rejects methods of unadvertised capabilities by default and omits `scope` on refresh unless set. |
| **Ruby** [v1.8.1](https://github.com/modelcontextprotocol/ruby-sdk/releases/tag/v1.8.1) (2026-10-21), [v1.8.2](https://github.com/modelcontextprotocol/ruby-sdk/releases/tag/v1.8.2) (2026-10-27), [v1.9.0](https://github.com/modelcontextprotocol/ruby-sdk/releases/tag/v1.9.0) (2026-11-03) | 1.8.1 refuses null request IDs and answers methods of undeclared capabilities with Method not found. 1.8.2 runs `resources_subscribe_handler` for `subscriptions/listen` streams. 1.9.0 adds Skills and refuses a `_meta` that is not an object. |
| **Ruby** [v1.10.0](https://github.com/modelcontextprotocol/ruby-sdk/releases/tag/v1.10.0) (2026-11-11), [v1.11.0](https://github.com/modelcontextprotocol/ruby-sdk/releases/tag/v1.11.0) (2026-11-19) | 1.10.0 validates `Mcp-Param-*` headers against the body and closes stalled SSE streams. 1.11.0 resumes handshake-era SSE streams from `Last-Event-ID` when given an `event_store:`. |
| **PHP** [v0.10.0](https://github.com/modelcontextprotocol/php-sdk/releases/tag/v0.10.0) (2026-11-10) | Breaking: classes move to `Mcp\Schema`, `Mcp\Client` and `Mcp\Server`; PHP 8.2 is required; JSON-RPC batches are gone; handshake-era HTTP servers run without sessions unless `setSession()` is called, and sessions belong to the principal that opened them. The client gains OAuth. |

Advisories published on 2026-10-20 cover versions in the previous digest: Java [GHSA-hp8w-r5wh-cw9q](https://github.com/modelcontextprotocol/java-sdk/security/advisories/GHSA-hp8w-r5wh-cw9q) and [GHSA-2hm9-qff2-hrpj](https://github.com/modelcontextprotocol/java-sdk/security/advisories/GHSA-2hm9-qff2-hrpj) (both high) and [GHSA-w83x-jw8h-w4rj](https://github.com/modelcontextprotocol/java-sdk/security/advisories/GHSA-w83x-jw8h-w4rj) (medium), fixed in 2.1.0, 1.1.5 and 0.18.5, and Rust [GHSA-4432-vg92-fqh6](https://github.com/modelcontextprotocol/rust-sdk/security/advisories/GHSA-4432-vg92-fqh6) (high), fixed in `rmcp` 3.6.0.

The [Python](https://github.com/modelcontextprotocol/python-sdk/releases) and [Swift](https://github.com/modelcontextprotocol/swift-sdk/releases) SDKs had no release in the window. The MCP Inspector shipped [2.12.0](https://github.com/modelcontextprotocol/inspector/releases/tag/2.12.0) (2026-10-21) through [2.16.0](https://github.com/modelcontextprotocol/inspector/releases/tag/2.16.0) (2026-11-18). 2.12.0 fixes three vulnerabilities, two of them high severity ([GHSA-q978-78c7-phqw](https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-q978-78c7-phqw), [GHSA-vcc9-3xgm-p9v4](https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-vcc9-3xgm-p9v4)). On the deprecated v1 line, [1.0.3](https://github.com/modelcontextprotocol/inspector/releases/tag/1.0.3) (2026-10-21) fixes two critical ones ([GHSA-4fc4-wcmh-4g86](https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-4fc4-wcmh-4g86), [GHSA-6x67-4w4w-9f3w](https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-6x67-4w4w-9f3w)).

## Client changes

Only documented changes that affect remote servers are listed.

- **Claude.** In the [Claude Code changelog](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md) (dates are the GitHub release dates):
  - 2.1.307 (2026-10-21) stops sending HTTP tool calls twice when the connection closes mid-call. Only read-only or idempotent tools are retried.
  - 2.1.314 (2026-10-30) uses servers that also work without sign-in signed out when their stored sign-in stops working.
  - 2.1.319 (2026-11-06) adds MCP tasks in the terminal: a tool call that the server runs as a task moves to the background. It also fixes failed connections and empty results on servers that use the older handshake.
  - 2.1.321 (2026-11-09) fixes OAuth requests sending secrets, such as refresh tokens, to another host after a redirect.
  - 2.1.323 (2026-11-12) removes the v1 MCP client. `MCP_SDK_GENERATION=v1` now runs the v2 client in a compatibility mode with the earlier handshake.
  - 2.1.327 (2026-11-17) retries most remote https servers reached by hostname in the background for about a day after a longer outage.
  - 2.1.328 (2026-11-19) fixes tools whose input schema starts with `anyOf`, `oneOf` or `allOf` going missing on third-party providers or with telemetry or feature flags turned off.
  - 2.1.329 (2026-11-19) shows, on a server's page in `/mcp`, the JSON-RPC error message of a remote server that refuses the connection.

  The [Claude release notes](https://support.claude.com/en/articles/12138966-release-notes) have no documented connector changes in the window.
- **ChatGPT.** No documented changes to remote server handling. The [Apps SDK changelog](https://developers.openai.com/apps-sdk/changelog) has no entries in the window, and the [ChatGPT release notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes) list none.
- **Cursor.** No documented changes in the [Cursor changelog](https://cursor.com/changelog).
- **VS Code.**
  - [1.144](https://code.visualstudio.com/updates/v1_144#_connect-services-with-copilot-connectors-preview) (2026-10-28, preview) adds Copilot connectors, GitHub-managed MCP servers for services such as Slack and Notion. They work only with the Copilot harness.
  - [1.145](https://code.visualstudio.com/updates/v1_145#_support-for-tools-provided-by-mcp-apps) (2026-11-04) lets MCP Apps register tools that the model can call. A managed `allowedMcpServers` list now [takes precedence over registry-only access](https://code.visualstudio.com/updates/v1_145#_managed-mcp-allowlists-take-precedence-over-registry-only-access) for servers that VS Code starts.
  - [1.146](https://code.visualstudio.com/updates/v1_146#_skills-over-mcp-preview) (2026-11-11, preview) adds Skills over MCP (SEP-2640), and [1.147](https://code.visualstudio.com/updates/v1_147#_skills-over-mcp) (2026-11-18) enables it by default. Users are asked before a server's skills are used.
- **Windsurf** (now Devin Desktop). In the [changelog](https://docs.devin.ai/desktop/changelog), 3.11.212 (2026-10-23) installs MCP servers from every configured registry, not only the first. 3.12.32 (2026-11-08) can turn a session's servers on or off and re-authenticate them from the session header.
- **Gemini CLI.** [v0.66.0](https://github.com/google-gemini/gemini-cli/releases/tag/v0.66.0) (2026-10-27) adds [`oauth.allowPrivateNetwork`](https://github.com/google-gemini/gemini-cli/pull/29844), a per-server opt-in for MCP and OAuth endpoints on private networks.
- **Codex.**
  - [rust-v0.164.0](https://github.com/openai/codex/releases/tag/rust-v0.164.0) (2026-10-23) authenticates enterprise MCP connections with eligible Codex account grants or a dedicated sign-in, including OAuth clients that need a secret.
  - [rust-v0.165.0](https://github.com/openai/codex/releases/tag/rust-v0.165.0) (2026-10-27) cancels a remote tool request when its local call is dropped.
  - [rust-v0.170.0](https://github.com/openai/codex/releases/tag/rust-v0.170.0) (2026-11-18) fixes OAuth credential races during cancellation, login and logout.
  - [rust-v0.171.0](https://github.com/openai/codex/releases/tag/rust-v0.171.0) (2026-11-20) fixes enterprise sign-in for identity providers that issue ID tokens without refresh tokens.

## Remote servers

- **Cloudflare product servers.** Since 2026-10-22 they [serve only `/mcp`](https://developers.cloudflare.com/changelog/post/2026-10-22-cloudflare-mcp-servers-retire-sse/). A request to `/sse` returns `410 Gone` with the `/mcp` URL. Cloudflare's product servers in the catalog, such as Cloudflare Docs (`https://docs.mcp.cloudflare.com/mcp`), are listed with `/mcp` URLs. Our last validation negotiated 2026-07-28 with Cloudflare Docs.
- **Atlassian MCP.** The [changelog](https://developer.atlassian.com/cloud/rovo-mcp/changelog/) records Jira Service Management tools on V2 (2026-10-20), Loom recording tools replaced by consolidated ones (2026-10-23), Jira Align tools (2026-11-02), Claude-issued Managed Auth (2026-11-03), and OAuth 2.0 client credentials for service accounts (2026-11-12). Both `https://mcp.atlassian.com/v2/mcp` and `https://mcp.atlassian.com/v1/mcp/authv2` are in the catalog. Our last validation got an OAuth `401` from each, so no protocol version was recorded.
- **Figma** (`https://mcp.figma.com/mcp`). Figma Weave video and image models are [available through the Figma MCP](https://www.figma.com/release-notes/?title=access-video-and-image-models-from-figma-weave-via-the-figma-mcp) (2026-10-26). Admins can [keep an allowlist of OAuth apps](https://www.figma.com/release-notes/?title=manage-an-allowlist-of-approved-oauth-apps-including-mcp-clients), including MCP clients (2026-11-17). It is in the catalog; our last validation got an OAuth `401`.
- **Google Cloud API Keys server** (`https://apikeys.googleapis.com/mcp`). It became [generally available](https://docs.cloud.google.com/api-keys/docs/release-notes) on 2026-11-12 and manages API keys in Google Cloud projects. It is not in the catalog.
- **Google Cloud Dataflow server.** Google [released it in preview](https://docs.cloud.google.com/dataflow/docs/release-notes) on 2026-11-18. Its tools include `get_job`, `list_jobs` and `list_job_steps`. It is not in the catalog.

## What to do about it

- Update C# servers with authenticated stateful sessions to 2.3.1 or 1.4.2, or later, and Java servers to 2.1.0, 1.1.5 or 0.18.5, or later. Update `rmcp` clients to 3.9.0 or later. Update the MCP Inspector to 2.16.0.
- Return invalid tool arguments as a tool result with `isError: true`, as the clarified 2026-07-28 text says.
- Use `integer`, not `number`, for any parameter with `x-mcp-header`. TypeScript SDK 2.4.0 rejects the rest.
- Set `readOnlyHint` and `idempotentHint` only where they are true. Claude Code 2.1.307 uses read-only and idempotent status to decide what to retry.
- With a root `oneOf`, `anyOf` or `allOf`, declare `properties` at the schema root and keep the branches to checks such as `required`, as the schema text now advises.
- If you still serve `/sse`, plan its removal and answer old URLs with the new one, as Cloudflare did with `410 Gone`.
- If you support Client ID Metadata Documents, compare your implementation with version 03, which the draft now references.

## Try it

To see which protocol version your server negotiates and what each revision changed, read [MCP protocol versions explained](/learn/mcp-protocol-versions-explained).
