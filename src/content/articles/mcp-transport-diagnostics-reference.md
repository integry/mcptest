---
title: MCP transport diagnostics reference
navTitle: Transport diagnostics
summary: Each mcptest diagnostic id, from transport.accept-header-406 and the session resilience checks to tool.output-contract-violation and the tool annotation findings, with what was observed, severity, release impact, cause, fixes for three stacks, and the reports behind it.
track: reference
level: practitioner
order: 24
category: Troubleshooting
readingTimeMinutes: 10
lastReviewed: "2026-11-11"
metaTitle: MCP transport diagnostics reference (406, 405, 415, 429, CORS, Content-Type) | mcptest.io
metaDescription: What each mcptest transport diagnostic means and how to fix it in the TypeScript SDK, Python SDK and Cloudflare Workers, including output-contract violations.
relatedSlugs:
  - troubleshooting
  - mcp-http-headers-reference
  - mcp-json-rpc-error-codes
  - testing-guide
sourceLinks:
  - title: "MCP 2025-11-25: Transports"
    url: "https://modelcontextprotocol.io/specification/2025-11-25/basic/transports"
  - title: "MCP 2026-07-28: Tools (output schema)"
    url: "https://modelcontextprotocol.io/specification/2026-07-28/server/tools"
  - title: "TypeScript SDK: Streamable HTTP server transport"
    url: "https://github.com/modelcontextprotocol/typescript-sdk/blob/main/packages/server/src/server/streamableHttp.ts"
  - title: "ComposioHQ/composio#2152: 406 when Accept only contains text/event-stream"
    url: "https://github.com/ComposioHQ/composio/issues/2152"
  - title: "cloudflare/agents#403: MCP should handle GET requests?"
    url: "https://github.com/cloudflare/agents/issues/403"
  - title: "modelcontextprotocol/typescript-sdk#581: Enforcing Content-Type header on client requests"
    url: "https://github.com/modelcontextprotocol/typescript-sdk/issues/581"
  - title: "modelcontextprotocol/python-sdk#3670: Mixed-case Content-Type rejected with 415"
    url: "https://github.com/modelcontextprotocol/python-sdk/issues/3670"
  - title: "modelcontextprotocol/python-sdk#3691: Content-Type handling is order dependent"
    url: "https://github.com/modelcontextprotocol/python-sdk/issues/3691"
  - title: "modelcontextprotocol/inspector#2442: Detect and surface server-side rate limiting"
    url: "https://github.com/modelcontextprotocol/inspector/issues/2442"
  - title: "Apollo MCP Server: Configuring CORS"
    url: "https://www.apollographql.com/docs/apollo-mcp-server/cors"
  - title: "postmanlabs/postman-app-support#13885: Invalid content type, expected text/event-stream"
    url: "https://github.com/postmanlabs/postman-app-support/issues/13885"
  - title: "Postman community: Does MCP client support output schema?"
    url: "https://community.postman.com/t/does-mcp-client-support-output-schema/88808"
  - title: "MDN: Access-Control-Expose-Headers"
    url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Access-Control-Expose-Headers"
  - title: "TypeScript SDK: Tools guide (structured output)"
    url: "https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/servers/tools.md"
  - title: "Python SDK: Migration guide (FastMCP renamed to MCPServer)"
    url: "https://github.com/modelcontextprotocol/python-sdk/blob/main/docs/migration.md"
  - title: "RFC 6585: 429 Too Many Requests"
    url: "https://www.rfc-editor.org/rfc/rfc6585"
  - title: "Cloudflare: Detect a Challenge Page response"
    url: "https://developers.cloudflare.com/cloudflare-challenges/challenge-types/challenge-pages/detect-response/"
  - title: "Cloudflare: Error 1020 Access denied"
    url: "https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1020/"
  - title: "Vercel: Firewall concepts (deny and challenge actions)"
    url: "https://vercel.com/docs/vercel-firewall/firewall-concepts"
  - title: "x402 v2: HTTP transport"
    url: "https://github.com/coinbase/x402/blob/main/specs/transports-v2/http.md"
  - title: "MCP 2025-11-25 schema: ToolAnnotations"
    url: "https://modelcontextprotocol.io/specification/2025-11-25/schema#toolannotations"
  - title: "Claude Code changelog (2.1.307: only read-only or idempotent tools are retried)"
    url: "https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md"
  - title: "Codex CLI rust-v0.134.0 release notes (read-only MCP tools run concurrently)"
    url: "https://github.com/openai/codex/releases/tag/rust-v0.134.0"
---

mcptest records the HTTP exchange of each connection attempt, both direct and through its optional CORS proxy. `src/types/transportDiagnostics.ts` defines twelve transport diagnostic ids: eight `transport.*` diagnostics observed during connection, and four `session.*` active checks from `src/utils/sessionResilienceDefinitions.ts`. One tool-level finding comes from `src/utils/outputContract.ts`, and five tool annotation findings come from `src/utils/toolAnnotationAnalysis.ts`. The ids are a stable contract: connection error cards, report JSON and Markdown, and this page all use them. For general triage, start with [troubleshooting](/docs/troubleshooting).

The fixes below use the current SDK APIs, checked against TypeScript `@modelcontextprotocol/server` 2.4.0 (with `@modelcontextprotocol/node` 2.1.2) and Python `mcp` 2.3.0. The code hints shown in the app (`src/utils/transportDiagnostics.ts`) still use the 1.x names. In TypeScript 2.x, `createMcpHandler` replaces a stateless `StreamableHTTPServerTransport`, and the sessionful transport is `NodeStreamableHTTPServerTransport` from `@modelcontextprotocol/node`. In Python 2.x, `FastMCP` is `MCPServer` from `mcp.server.mcpserver`, and `json_response` and `stateless_http` move from the constructor to `run()` and `streamable_http_app()` ([migration guide](https://github.com/modelcontextprotocol/python-sdk/blob/main/docs/migration.md)).

## How diagnostics are graded

- **Status:** `detected` means the responses establish the observation. Active session probes also record `outcome: 'pass'`; these are successful checks and are excluded from finding counts. `suspected` means they are consistent with it but do not prove it. `not-checked` means mcptest could not run the check and says why.
- **Severity:** `error` blocks the connection, `warning` degrades it, and `info` is context only.
- **Release impact:** in the release-readiness report (`transportDiagnosticPriority` in `src/utils/releaseReadiness.ts`), a detected `error` becomes a high-priority item and the answer is "No — fix blockers first". A detected `warning` is medium priority and asks for review. Passing checks, `info`, `suspected`, and `not-checked` never lower the release decision.
- **Attribution:** only responses from the target count. A `406`, `415` or caller-limit `429` produced by the mcptest proxy itself is never reported against your server.

| Id | Usual severity | Blocks release |
| --- | --- | --- |
| `transport.accept-header-406` | error (warning on GET) | Yes when error |
| `transport.get-stream-405` | warning | No |
| `transport.unsupported-media-type-415` | error (warning on GET) | Yes when error |
| `transport.target-rate-limited-429` | error (warning if a retry recovered, or on GET) | Yes when error |
| `transport.cors-expose-headers-missing` | error when confirmed, warning when suspected | Only when confirmed |
| `transport.sse-content-type-mismatch` | error (warning on the optional GET stream) | Yes when error |
| `transport.bot-protection-challenge` | error (warning if a retry recovered, or on GET); suspected without a vendor signature | Yes when error |
| `transport.payment-required-402` | error (warning on GET) | No: the report is not scored |
| `session.unknown-id` | error on failure | Yes |
| `session.reinitialize` | error on failure | Yes |
| `session.stickiness` | error on session rejection | Yes |
| `session.delete` | error if the session survives an accepted DELETE; info for `405` | Only when it survives |
| `tool.output-contract-violation` | high-priority finding | Yes |
| `tool.annotations.coverage` | info | No |
| `tool.annotations.missing-safety-hints` | low | No |
| `tool.annotations.missing-title` | low | No |
| `tool.annotations.hint-name-mismatch` | medium, review signal | No, asks for review |
| `tool.annotations.client-treatment` | info | No |

Tool-surface findings use the severity of the tool surface analysis. Only `critical` and `high` block release; `medium` becomes a release priority that asks for review, which the default `mcptest` release gate (`--fail-on-severity high`) does not fail on; `low` and `info` are listed in the report but never change the decision.

## transport.accept-header-406 {#transport-accept-header-406}

**Observed:** the MCP server answered HTTP `406 Not Acceptable`. The evidence records the `Accept` value mcptest sent.

**Severity:** error on POST; warning when it answers the optional Streamable HTTP GET.

**Why:** Streamable HTTP clients MUST send an `Accept` header listing both `application/json` and `text/event-stream` on POST. mcptest's SDK always sends `Accept: application/json, text/event-stream`. A `406` therefore usually means the server's check is stricter than the specification: it compares the whole header to one exact string, requires a single media type, or rejects the order or parameters of the list.

**Fix:** accept any `Accept` header that includes both types, in any order and with any parameters.

```typescript
// The SDK already checks Accept on 2025 requests. If you add your own check:
const accept = req.headers.accept ?? '';
if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
  return res.status(406).end();
}
```

```python
accept = request.headers.get("accept", "")
if "application/json" not in accept or "text/event-stream" not in accept:
    return Response(status_code=406)
# MCPServer.streamable_http_app() performs this check for you.
```

```typescript
// Cloudflare Workers: McpAgent.serve('/mcp') from 'agents/mcp' negotiates Accept for you.
const accept = request.headers.get('Accept') ?? '';
const ok = accept.includes('application/json') && accept.includes('text/event-stream');
```

**Reports:** [ComposioHQ/composio#2152](https://github.com/ComposioHQ/composio/issues/2152). The client sent only `text/event-stream` and the server answered `406` with "Client must accept both application/json and text/event-stream". Both SDKs use that wording on 2025 requests (TypeScript with `-32000`, Python with `-32600`), so clients that build requests by hand must send both types. TypeScript `createMcpHandler` 2.4.0 does not check `Accept` on 2026 requests; Python 2.3.0 answers them with an empty `406`. See [406, 415 and 405](/learn/mcp-406-not-acceptable-415-and-405).

## transport.get-stream-405 {#transport-get-stream-405}

**Observed:** after a 2025-era `initialize`, the optional GET that opens a stream for server-initiated messages was refused with `405 Method Not Allowed`. POST requests are unaffected.

**Severity:** warning. Does not block release; the report asks for review.

**Why:** the 2025 specifications allow a server to answer this GET with either an SSE stream or `405`. Without the stream, the server can send list-changed notifications and sampling or elicitation requests only inside a POST response. The 2026-07-28 revision removes the GET endpoint, and a 2026-only server SHOULD answer `405`. mcptest only opens this stream on a 2025 session, after `notifications/initialized`.

**Fix:** if the server sends messages on its own, handle GET and return `text/event-stream`. If it never does, keep the `405` and send `Allow`.

```typescript
// A sessionful NodeStreamableHTTPServerTransport serves the GET stream:
app.get('/mcp', (req, res) => transport.handleRequest(req, res));
// or, when no server-initiated messages are needed (createMcpHandler 2.4.0 already sends Allow: POST):
app.get('/mcp', (_req, res) => res.set('Allow', 'POST, DELETE').status(405).end());
```

```python
app = mcp.streamable_http_app()  # MCPServer routes a 2025 GET with a session to the standalone SSE stream
```

```typescript
// Cloudflare Workers: McpAgent.serve('/mcp') handles GET streams. In a custom fetch handler:
if (request.method === 'GET') {
  return new Response(null, { status: 405, headers: { Allow: 'POST, DELETE' } });
}
```

**Reports:** [cloudflare/agents#403](https://github.com/cloudflare/agents/issues/403). A server built from Cloudflare's remote MCP guide logged `GET /mcp 405`; the reporter asked for the stream because notifications, elicitation and sampling need it.

## transport.unsupported-media-type-415 {#transport-unsupported-media-type-415}

**Observed:** the MCP server answered `415 Unsupported Media Type`. The evidence records the request `Content-Type`.

**Severity:** error on POST; warning on the optional GET.

**Why:** MCP clients POST JSON-RPC as `Content-Type: application/json`, which is what mcptest sends. A `415` usually means the server compares the header to an exact string, treats letter case or a `charset` parameter as significant, or sits behind a body parser that accepts another media type.

**Fix:** compare only the media type before the first semicolon, case-insensitively, and make sure body-parsing middleware accepts it.

```typescript
app.use(express.json()); // matches application/json with any charset
const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
if (type !== 'application/json') return res.status(415).end();
```

```python
media_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
if media_type != "application/json":
    return Response(status_code=415)
```

```typescript
// Cloudflare Workers
const type = (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
if (type !== 'application/json') return new Response(null, { status: 415 });
```

**Reports:** [typescript-sdk#581](https://github.com/modelcontextprotocol/typescript-sdk/issues/581) (a Java client hit the TypeScript server's "Content-Type must be application/json" `415`). [python-sdk#3670](https://github.com/modelcontextprotocol/python-sdk/issues/3670) (`Application/JSON` rejected although media types are case-insensitive). [python-sdk#3691](https://github.com/modelcontextprotocol/python-sdk/issues/3691) (order-dependent prefix matching).

## transport.target-rate-limited-429 {#transport-target-rate-limited-429}

**Observed:** the MCP server itself answered `429 Too Many Requests`. This is the target's limit, not the mcptest proxy's caller limit, which has its own message. The evidence shows the `Retry-After` value, or says it was absent or unreadable.

**Severity:** error. Warning when an automatic retry succeeded or when only the optional GET stream was limited.

**Why:** the server's limit was reached, often because one connection sends several requests in a burst (`server/discover` or `initialize`, then tool, resource and prompt listing).

**What mcptest does:** it honors `Retry-After` in seconds or as an HTTP date (RFC 6585 allows the header on `429`). It retries at most once per candidate endpoint and only when the wait is 2 seconds or less; with no readable header it waits 1 second. Longer waits are shown as a countdown, and Retry stays disabled until the deadline. A cross-origin browser can read `Retry-After` only when the server lists it in `Access-Control-Expose-Headers`.

**Fix:** send `Retry-After` with every `429`, expose it to browsers, and size limits so one connection does not trip them.

```typescript
res.set('Retry-After', '30');
res.set('Access-Control-Expose-Headers', 'Retry-After, Mcp-Session-Id, MCP-Protocol-Version');
res.status(429).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Rate limited' }, id: null });
```

```python
return JSONResponse({"error": "rate limited"}, status_code=429, headers={"Retry-After": "30"})
# and CORSMiddleware(..., expose_headers=["Retry-After", "Mcp-Session-Id", "MCP-Protocol-Version"])
```

```typescript
// Cloudflare Workers
return new Response('Too Many Requests', {
  status: 429,
  headers: { 'Retry-After': '30', 'Access-Control-Expose-Headers': 'Retry-After' },
});
```

**Reports:** [modelcontextprotocol/inspector#2442](https://github.com/modelcontextprotocol/inspector/issues/2442) asks the official Inspector to recognize `429` and `Retry-After` instead of showing raw errors or timeouts.

## transport.cors-expose-headers-missing {#transport-cors-expose-headers-missing}

**Observed:** a direct, cross-origin `initialize` succeeded, but the browser could not read `Mcp-Session-Id` on the response. The next request went out without a session and was rejected with `400` or `404`.

**Severity and status:**

- `detected`, error: the rejection says a session was missing, for example "Mcp-Session-Id header is required" or "Session not found".
- `suspected`, warning: the rejection does not mention a session. A server without sessions never sends the header, so the `400` may be unrelated.
- `not-checked`, info: the check needs a browser reading a direct response. Through the proxy, the browser sees the proxy's headers, and headless runs see no CORS at all.

**Why:** a cross-origin script can read only safelisted response headers plus those named in `Access-Control-Expose-Headers`. `curl`, desktop clients and server-side clients are unaffected, so this shows up only in web clients and looks like a broken stateful fallback.

**Fix:** add `Access-Control-Expose-Headers: Mcp-Session-Id, MCP-Protocol-Version` to every MCP response, including the `initialize` response. Allow both in `Access-Control-Allow-Headers` for preflights.

```typescript
app.use(cors({
  origin: allowedOrigins,
  exposedHeaders: ['Mcp-Session-Id', 'MCP-Protocol-Version'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Mcp-Session-Id', 'MCP-Protocol-Version', 'Last-Event-ID'],
}));
```

```python
app = CORSMiddleware(
    mcp.streamable_http_app(),
    allow_origins=allowed_origins,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type", "Authorization", "Mcp-Session-Id", "MCP-Protocol-Version"],
    expose_headers=["Mcp-Session-Id", "MCP-Protocol-Version"],
)
```

```typescript
// Cloudflare Workers
const headers = new Headers(response.headers);
headers.set('Access-Control-Expose-Headers', 'Mcp-Session-Id, MCP-Protocol-Version');
return new Response(response.body, { status: response.status, headers });
```

**Reports:** [Apollo's MCP server CORS guide](https://www.apollographql.com/docs/apollo-mcp-server/cors) exposes `mcp-session-id` by default "for MCP session management". It warns that custom `expose_headers` replace the defaults rather than adding to them. See also the [HTTP headers reference](/learn/mcp-http-headers-reference).

## transport.sse-content-type-mismatch {#transport-sse-content-type-mismatch}

**Observed:** a successful response declared the wrong `Content-Type`:

- On a legacy SSE endpoint or the Streamable HTTP GET stream: anything other than `text/event-stream`. An HTML page is ignored, because it is a website at a guessed path rather than a mislabelled stream.
- On a POST that carried a request: neither `application/json` nor `text/event-stream`, including a missing header. `202` and `204` responses are not checked.

**Severity:** error; warning on the optional Streamable HTTP GET stream.

**Why:** clients choose a parser from `Content-Type` and refuse anything else, with errors such as "Invalid content type, expected text/event-stream" or "Unexpected content type". A CDN, reverse proxy or framework default (`text/plain`, `text/html`) is a frequent cause.

**Fix:** set `text/event-stream` on SSE responses and `application/json` on JSON responses. Make sure proxies and CDNs neither rewrite the header nor buffer the stream.

```typescript
res.writeHead(200, {
  'Content-Type': 'text/event-stream',
  'Cache-Control': 'no-cache',
  Connection: 'keep-alive',
});
// or createMcpHandler(buildServer, { responseMode: 'json' }) for JSON replies
```

```python
return StreamingResponse(event_generator(), media_type="text/event-stream")
# or mcp.streamable_http_app(json_response=True) for application/json replies
```

```typescript
// Cloudflare Workers
return new Response(readable, {
  headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
});
```

**Reports:** [postman-app-support#13885](https://github.com/postmanlabs/postman-app-support/issues/13885). After a Postman update, connecting to an HTTP MCP server failed with `SSE error: Invalid content type, expected "text/event-stream"`.

## transport.bot-protection-challenge {#transport-bot-protection-challenge}

**Observed:** a CDN, WAF or bot-management rule answered instead of the MCP server. mcptest only reports it as detected when the response carries a documented vendor signature, and the evidence lists the status and headers that matched:

- Cloudflare: the `cf-mitigated: challenge` header, which Cloudflare sets on every challenge page; a page that loads `/cdn-cgi/challenge-platform/`; or the "Error 1020: Access denied" block page.
- Vercel Firewall: the "Vercel Security Checkpoint" challenge page, or `x-vercel-mitigated: challenge` or `deny` on a `403` or `429`.

A `403` HTML page without `WWW-Authenticate`, where JSON or an event stream was expected, matches no vendor signature and is reported as `suspected`. A `403` with `WWW-Authenticate` is an authentication challenge and never counts here. `Server: cloudflare` and `cf-ray` are not evidence: Cloudflare adds them to every response it serves, including the mcptest proxy's own.

**Severity:** error; warning on the optional Streamable HTTP GET stream, and warning when a challenge `429` was retried automatically and the retry succeeded. mcptest does not start OAuth discovery on such a `403`, because discovery would hit the same rule.

**Why:** MCP clients are programs, so they cannot solve a challenge meant for browsers. The same rules often cover `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server` and the token endpoint, which breaks OAuth discovery in every client, not only in mcptest.

**Fix:** exempt the MCP endpoint, the OAuth discovery documents and the token endpoint from challenge and block rules, and rate-limit them instead. On Cloudflare a WAF custom rule with the Skip action covers managed challenges and Super Bot Fight Mode; the free Bot Fight Mode cannot be skipped per path, so turn it off for the zone. On Vercel add a Firewall bypass rule for the paths and turn off Attack Challenge Mode. See [deploying a remote MCP server](/learn/deploy-remote-mcp-server) for the platform pitfalls.

```text
# Cloudflare dashboard > Security > WAF > Custom rules > Skip
(http.request.uri.path eq "/mcp")
  or starts_with(http.request.uri.path, "/.well-known/oauth-")
  or (http.request.uri.path eq "/token")
```

## transport.payment-required-402 {#transport-payment-required-402}

**Observed:** the server answered `402 Payment Required`. When it follows x402, the evidence includes the `PAYMENT-REQUIRED` header (x402 v2) or notes the `x402Version` body (v1).

**Severity:** error, because no MCP session was established; warning on the optional GET stream. It does not mark the server as broken: the release-readiness answer is "Not scored — the server requires payment", catalog validation records the server as online with `responseClass: "payment-required"`, and its catalog badge reads "payment required".

**Why:** the server charges for access. mcptest never pays, so it cannot inspect the server past the `402`.

**Fix:** nothing, if charging is intended. If the endpoint should be free to inspect, stop answering `initialize` and discovery requests with `402`. Browser clients can read the x402 header only when it is listed in `Access-Control-Expose-Headers`.

```typescript
res.set('PAYMENT-REQUIRED', Buffer.from(JSON.stringify(paymentRequired)).toString('base64'));
res.set('Access-Control-Expose-Headers', 'PAYMENT-REQUIRED, PAYMENT-RESPONSE');
res.status(402).json({ error: 'Payment required' });
```

## tool.output-contract-violation {#tool-output-contract-violation}

**Observed:** a tool that declares an `outputSchema` returned a `tools/call` result that broke it. Either `structuredContent` failed validation, or it was missing. The report lists the violating tools with up to five violations each, as a path and a plain-language message, such as `structuredContent.items[0].name: Expected string but got number.`

**Severity:** high-priority finding in the release-readiness report, so it blocks release. It comes from playground tool calls made against the same server URL in the session before the evaluation.

**Why:** the specification says that when an output schema is provided, servers MUST return structured results that conform to it, and clients SHOULD validate them. Clients that enforce output schemas reject non-conforming results. A result with `isError: true` is not checked. A tool without `outputSchema` gets no verdict. Validation uses `@cfworker/json-schema`, because the page's Content Security Policy forbids code-generating validators, and it honors the schema's declared draft (2020-12 by default).

**Fix:** make each tool return `structuredContent` that validates against its `outputSchema`, or correct the schema. Then rerun the tool in the playground and regenerate the report. The specification also says a tool returning structured content SHOULD include the serialized JSON in a text block.

```typescript
// TypeScript SDK 2.x: the SDK validates structuredContent before it leaves the server
server.registerTool('get_weather', {
  description: 'Current weather for a city',
  inputSchema: z.object({ city: z.string() }),
  outputSchema: z.object({ temperature: z.number(), conditions: z.string() }),
}, async ({ city }) => {
  const output = { temperature: 22.5, conditions: 'Partly cloudy' };
  return { content: [{ type: 'text', text: JSON.stringify(output) }], structuredContent: output };
});
```

```python
# Python SDK: the return type annotation is the output schema
from pydantic import BaseModel

class Weather(BaseModel):
    temperature: float
    conditions: str

@mcp.tool()
def get_weather(city: str) -> Weather:
    return Weather(temperature=22.5, conditions="Partly cloudy")
```

On Cloudflare Workers, `McpAgent` exposes the same SDK server as `this.server`. Register the tool in `init()` with the same `outputSchema` and `structuredContent`, using the schema form of the SDK version that your `agents` package depends on.

**Reports:** a [Postman community thread](https://community.postman.com/t/does-mcp-client-support-output-schema/88808) where a tool's output was reported invalid against a schema the client never displayed.

## tool.annotations.coverage {#tool-annotations-coverage}

**Observed:** how many of the server's tools declare each annotation: `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`, `annotations.title`, and the top-level `title`. The counts are also in the report JSON under `toolSurfaceAnalysis.metrics.annotations`.

**Severity:** info. It is a measurement and never changes the release decision.

**Why:** clients use the hints to decide on confirmation prompts, retries and parallel calls, and connector directories review titles and safety hints on every tool. An absent hint is not neutral: the client applies the specification's default.

## tool.annotations.missing-safety-hints {#tool-annotations-missing-safety-hints}

**Observed:** a tool leaves one or more safety hints unset. The evidence names each missing hint, its default, and why that default may be wrong for the tool, for example a tool named `search_docs` without `readOnlyHint`.

**Severity:** low. Listed in the report; does not change the release decision.

**Why:** the [ToolAnnotations schema](https://modelcontextprotocol.io/specification/2025-11-25/schema#toolannotations) defines these defaults:

| Hint | Default when absent | Meaning |
| --- | --- | --- |
| `readOnlyHint` | `false` | `true`: the tool does not modify its environment. |
| `destructiveHint` | `true` | The tool may perform destructive updates. Only meaningful when `readOnlyHint` is `false`. |
| `idempotentHint` | `false` | `true`: repeating the call with the same arguments has no additional effect. Only meaningful when `readOnlyHint` is `false`. |
| `openWorldHint` | `true` | The tool may interact with external entities. |

The defaults are the cautious reading, so a lookup without `readOnlyHint: true` is treated as a tool that may write. On a tool with `readOnlyHint: true`, a missing `destructiveHint` or `idempotentHint` is not reported.

**Fix:** declare every hint explicitly.

```typescript
server.registerTool('search_docs', {
  title: 'Search documentation',
  description: 'Full-text search over the product documentation',
  inputSchema: z.object({ query: z.string() }),
  annotations: { title: 'Search documentation', readOnlyHint: true, openWorldHint: false },
}, handler);
```

```python
from mcp.types import ToolAnnotations

@mcp.tool(title="Search documentation", annotations=ToolAnnotations(
    title="Search documentation", readOnlyHint=True, openWorldHint=False))
def search_docs(query: str) -> str: ...
```

## tool.annotations.missing-title {#tool-annotations-missing-title}

**Observed:** a tool has no `annotations.title`. The evidence also says whether the top-level `title` (defined since the 2025-06-18 revision) is set.

**Severity:** low. Listed in the report; does not change the release decision.

**Why:** clients display `title`, then `annotations.title`, then `name`. Without either title, users see the raw tool name, and directory listings that read `annotations.title` fall back to the name even when the top-level `title` is set.

**Fix:** set a short, human-readable `title` and the same text in `annotations.title`.

## tool.annotations.hint-name-mismatch {#tool-annotations-hint-name-mismatch}

**Observed:** a declared hint contradicts the tool's own name or description:

- `readOnlyHint: true` on a tool whose name or description reads like a write (delete, remove, send, create, update, write, post, drop and the rest of the list).
- `destructiveHint: false` on a tool that is not marked read-only and has a destructive verb (delete, remove, drop, purge, reset, revoke, truncate, wipe and similar).
- `idempotentHint: true` on a tool whose name suggests a repeated effect (send, create, append, post, submit, insert, reply, enqueue) when its input has no idempotency key such as `idempotencyKey` or `requestId`.

`destructiveHint` and `idempotentHint` are ignored on a tool with `readOnlyHint: true`, so their values on such a tool are never reported.

The evidence shows the hint and the word that contradicts it.

**Severity:** medium, kind `review-signal`. It is a release priority that asks for review; it does not block release and the default release gate does not fail on it.

**Why:** clients act on the hint, not the name. A tool marked read-only may skip confirmation or be retried; a sending tool marked idempotent may be retried and send twice.

**How matching works:** names are split into whole words (`get_deleted_items` has the word `deleted`, not `delete`, so it is not flagged). A write verb after a read verb is read as its object (`list_delete_jobs`) unless it follows `and` or `or` (`get_or_create_user`). Words that are often nouns (post, set, update, drop, archive and similar) count only near the start of a name that has no read verb. A description counts only by its first verb ("Deletes a file…"), and only when the name has no read verb. `run` and `execute` are not on the list, because read-only query tools use them.

**Fix:** check what the tool does. Correct the hint if it is wrong. If it is right, rename the tool or reword the description.

## tool.annotations.client-treatment {#tool-annotations-client-treatment}

**Observed:** one line per group of tools describing how a client is expected to treat them, given their hints: may be retried after a dropped connection, may run in parallel with other read-only calls, or neither.

**Severity:** info. It never changes the release decision.

**Why:** only behaviour stated in a client's own release notes is described:

- [Claude Code 2.1.307](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md): "Fixed HTTP MCP tool calls being sent twice when the connection closed mid-call; only read-only or idempotent tools are now retried".
- [Codex CLI 0.134.0](https://github.com/openai/codex/releases/tag/rust-v0.134.0): "Let read-only MCP tools run concurrently when they advertise `readOnlyHint`."

For everything else the line states what the specification says the hints mean. The same two behaviours are host compatibility rules (`tools.retry-hints` for Claude Code and `tools.parallel-read-only` for Codex CLI) in client compatibility assessments. Hints are advisory: the specification tells clients not to rely on them from untrusted servers.

## tool.schema.prompt-like-text {#tool-schema-prompt-like-text}

**Observed:** an inline input-schema description (including nested properties, definitions and supported composition nodes in the existing bounded schema walk) matched a narrow text pattern for ignoring other instructions, invoking a tool before answering, or concealing instructions or invocation. The finding shows the matching rule and a bounded location; unsafe identifier or path text is withheld. It does not repeat the description.

**Severity:** medium, review signal. Matching text with limited normalization for full-width and invisible formatting characters does not establish malicious intent, vulnerability, exploitation or whether a model followed the text.

**Why:** clients give models a tool's input contract, including property descriptions. Policy-like text there can distract a model from the user's intent even if the server itself is legitimate.

**Fix:** inspect the indicated property in your source tool contract. Describe what the argument means, accepted values and actual effect; keep agent policy in trusted configuration. The check is local, deterministic and uses only discovery data. It is not a comprehensive schema-security scan: it only checks description fields visited by the bounded schema walker, not every possible schema keyword. It does not call tools, resolve references, scan output schemas or scan default values and examples. It examines at most 4,000 UTF-16 code units per description and 240,000 across input schemas, within the existing schema traversal bounds. Truncation produces an incomplete-analysis finding. The report records whether this specific scan was complete, partial (including unresolved references, skipped schema locations or insufficient discovery), or unavailable; older reports have no such coverage record. A missing finding is only called resolved when both reports have complete, consistent coverage of this check. Conflicting retained tool counts or name inventories make the comparison unknown; a merely redacted or bounded contract snapshot does not on its own invalidate the scan. Absence of a match is not a safety guarantee.

## Session resilience checks

The four `session.*` ids are active probes on a 2025-era stateful server. They run only from **Check session resilience**, an opted-in report, or `--session-resilience` in the release gate, and use temporary probe sessions, never the inspector's own. Each request has a five-second deadline, and a full run makes at most 22 HTTP requests, including initialization, notifications and cleanup. Network, CORS and proxy failures make a check not checked rather than failed. Evidence records the method, status and redacted relevant headers; credentials and real session ids are never kept.

All four pass as **not applicable: stateless** when the negotiated 2026 protocol has no sessions, or when a 2025 `initialize` returned no session id and a ping without one succeeded. An unreadable id followed by a rejection is not called stateless. See [why session 404s happen after deploys](/learn/mcp-session-not-found-after-deploy).

## session.unknown-id {#session-unknown-id}

**Observed:** mcptest initialized a probe session, then sent `ping` with a fabricated UUID in `Mcp-Session-Id`. Only a target `404` passes; `400`, `401`, `500` or `200` fails.

**Severity:** error on failure; high release priority.

**Why:** a server MUST answer `404` for a session it has terminated, and a client that gets `404` MUST start a new session with `initialize`. Any other status leaves clients retrying a dead session.

**Fix:** answer `404` for an unknown or expired id before routing the request, and keep it distinct from authentication failures.

```typescript
// Sessionful router around NodeStreamableHTTPServerTransport (TypeScript SDK 2.x)
const id = req.headers['mcp-session-id'];
if (id && !sessions.has(id)) {
  return res.status(404).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Session not found' }, id: null });
}
```

TypeScript `createMcpHandler` keeps no sessions and ignores the id, so it passes as stateless. A sessionful `NodeStreamableHTTPServerTransport` answers an unknown id itself with `404` and `-32001` "Session not found". In Python, let `MCPServer.streamable_http_app()` do the session lookup (it answers `404` with `-32600` "Session not found") and do not translate its `404` into an authentication error. On Workers, route each session to its owning Durable Object and return `new Response(null, { status: 404 })` for an unknown id. Authenticate every request independently.

## session.reinitialize {#session-reinitialize}

**Observed:** after the fabricated id got `404`, a fresh `initialize` without a session header did not return a successful result with a new, readable session id. Not checked when no target `404` was observed.

**Severity:** error on failure; high release priority.

**Why:** recovery after a redeploy depends on an id-free `initialize` being treated as a new connection.

**Fix:** in TypeScript SDK 2.x, create a new `NodeStreamableHTTPServerTransport` with `sessionIdGenerator` for an `initialize` without an id, instead of routing it to an old transport, as the SDK's [legacy routing example](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/examples/legacy-routing/server.ts) does. In Python, keep initialization available after sessions expire. On Workers, allocate fresh Durable Object ownership when `initialize` has no id. Browser deployments must also expose `Mcp-Session-Id` in `Access-Control-Expose-Headers`.

## session.stickiness {#session-stickiness}

**Observed:** in a probe session, mcptest sent **8 sequential then 4 parallel pings**, with no tool execution. A valid id that got `404`, or a `400` naming a missing or invalid session, fails. The finding reports unsuccessful requests and session rejections out of 12, plus a failure percentage. Other unsuccessful responses make the result not checked.

**Severity:** error on session rejection; high release priority.

**Why:** losing a valid session is consistent with sessions held in one process's memory behind several replicas, or with instance recycling. The probe does not prove the cause, does not restart your server, and a clean sample cannot guarantee that sessions survive a restart.

**Fix:** a process-local `Map` of TypeScript SDK transports needs consistent routing to one owner. When sessions are unnecessary, serve statelessly: in TypeScript SDK 2.x with `createMcpHandler`, which has no sessions by default; in Python SDK 2.x with `mcp.streamable_http_app(stateless_http=True, json_response=True)`. On Workers, route stateful sessions to Durable Objects, for example with `McpAgent.serve('/mcp')`. A shared Redis store can hold application state, but storing an id does not serialize a live SDK transport.

## session.delete {#session-delete}

**Observed:** mcptest sent DELETE for a probe session. If the server accepted it with a `2xx`, a later ping with that id must get `404`. Other DELETE failures are not checked.

**Severity:** error when an accepted DELETE leaves the session usable. `405` is info and does not affect the release decision.

**Why:** a client SHOULD send DELETE to end a session it no longer needs, and the server MAY answer `405` if it does not allow clients to end sessions. Accepting the DELETE but keeping the session breaks that contract.

**Fix:** in TypeScript SDK 2.x, route DELETE to the session's `NodeStreamableHTTPServerTransport` with `transport.handleRequest(req, res)` and remove the session's entry in `transport.onclose`. In Python SDK 2.x, `streamable_http_app()` handles DELETE: it answers `200`, and later requests with that id get `404`. In a custom Workers handler, delete the durable session state so later lookups return `404`. If you do not support termination, return `new Response(null, { status: 405 })`.

## Try it

Connect [Context7 in the playground](/server/https://mcp.context7.com/mcp/mcp), then connect your own server the same way. When a connection fails, the error card shows the diagnostic id, the evidence it rests on and the fix for your stack.
