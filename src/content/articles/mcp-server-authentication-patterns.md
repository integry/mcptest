---
title: "MCP server authentication patterns: API keys, bearer tokens, and OAuth with a hosted identity provider"
navTitle: Authentication patterns
summary: The three ways to protect a remote MCP server, tested code for an API key gate and an OAuth resource server, the settings WorkOS AuthKit, Auth0, Clerk, and Stytch need, and which clients can use each pattern.
track: build
level: practitioner
order: 35
category: Authorization
readingTimeMinutes: 8
lastReviewed: "2026-11-11"
metaTitle: MCP Server Authentication Patterns (API Key, Bearer, OAuth) | mcptest.io
metaDescription: How to authenticate a remote MCP server. API key and static bearer gates, OAuth 2.1 with WorkOS AuthKit, Auth0, Clerk, or Stytch, audience validation, CIMD versus DCR, and which MCP clients support each.
relatedSlugs:
  - oauth-for-mcp-explained
  - mcp-oauth-2-1-reference
  - remote-mcp-server-401-unauthorized
  - remote-mcp-server-with-express
  - mcp-client-support-matrix
sourceLinks:
  - title: "MCP authorization server discovery"
    url: "https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/authorization-server-discovery"
  - title: MCP 2026-07-28 authorization
    url: "https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization"
  - title: MCP 2026-07-28 client registration
    url: "https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration"
  - title: "TypeScript SDK v2: require authorization"
    url: "https://ts.sdk.modelcontextprotocol.io/v2/serving/authorization"
  - title: "WorkOS: AuthKit for MCP"
    url: "https://workos.com/docs/authkit/mcp"
  - title: "Auth0 for AI Agents: register your MCP client application"
    url: "https://auth0.com/ai/docs/mcp/guides/registering-your-mcp-client-application"
  - title: "Auth0 for AI Agents: Resource Parameter Compatibility Profile"
    url: "https://auth0.com/ai/docs/mcp/guides/resource-param-compatibility-profile"
  - title: "Clerk: build an MCP server"
    url: "https://clerk.com/docs/nextjs/guides/ai/mcp/build-mcp-server"
  - title: "Stytch: MCP authorization overview"
    url: "https://stytch.com/docs/connected-apps/guides/mcp-auth-overview"
  - title: "Stytch: Connected Apps FAQ (issuer and RFC 9207)"
    url: "https://stytch.com/docs/connected-apps/resources/faq"
  - title: "GitHub Docs: configure MCP servers for Copilot cloud agent"
    url: "https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/configure-mcp-servers"
---

A remote MCP server needs to know who is calling before it runs a tool. The MCP specification standardizes one way to find out: [OAuth 2.1](/learn/mcp-glossary#oauth-21), with the MCP server acting as the resource server. In practice three patterns are in use. Which one fits depends less on security preference than on which clients have to connect. This page compares them, gives tested code for an API key gate and the core of an OAuth resource server, lists the settings each hosted identity provider needs, and shows which clients support which pattern.

## The three patterns

![Use an API key for controlled automation, a static bearer token if the client can send an Authorization header, or OAuth for interactive sign-in.](../figures/mcp-server-authentication-patterns/choose-credential.webp "Choose credentials the client can actually send: a configured key or bearer token for static access, or OAuth for interactive sign-in.")

| Pattern | Who issues the credential | Per-user identity | Clients that can use it |
| --- | --- | --- | --- |
| **API key** in `Authorization: Bearer` or a custom header | You, once, out of band | Per key, not per user | Any client that lets you set a header: Claude Code, Cursor, VS Code, Codex, Gemini CLI, Windsurf, Zed, Copilot CLI and cloud agent. Not ChatGPT. |
| **Static bearer token**, such as a personal access token from your product | Your product, per user | Yes, if the token maps to a user | The same as API keys; the user pastes a token |
| **OAuth 2.1 with a hosted identity provider** | The identity provider, after the user signs in | Yes, with scopes | Every major client with a browser sign-in: Claude, ChatGPT, Cursor, VS Code, Codex, Gemini CLI, Windsurf, Zed, Copilot CLI. Not JetBrains AI Assistant or Copilot cloud agent. |

The specification makes authorization optional, and says a local stdio server should take credentials from its environment instead. For a remote server used by more than one person, OAuth is the only pattern that every chat-style client can complete without the user handling a secret. API keys remain the right choice for automation, CI, and agents that run without a person present.

## Pattern 1: an API key gate

An API key gate is a few lines in front of the MCP handler. This version runs on any web-standard runtime and stores only SHA-256 digests of the keys you issue. It accepts the key as a bearer token or as `X-API-Key`. That covers clients that let you set only `Authorization`, and tools such as mcptest's CLI that send `X-API-Key`. It was type-checked with `@modelcontextprotocol/server` 2.4.0 and run on Node.js 22, including a `tools/call` with a valid key.

```typescript
// server.ts
import { createMcpHandler, McpServer, type AuthInfo } from '@modelcontextprotocol/server';
import { z } from 'zod';

// SHA-256 hex digests of the keys you issued; the keys themselves are never stored.
const KEY_DIGESTS = new Map<string, string>([
  [process.env.ACME_KEY_SHA256 ?? '', 'acme-ci'],
]);

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function authenticateApiKey(request: Request): Promise<AuthInfo | Response> {
  const header = request.headers.get('Authorization');
  const key = header?.match(/^Bearer (.+)$/i)?.[1] ?? request.headers.get('X-API-Key');
  const clientId = key ? KEY_DIGESTS.get(await sha256Hex(key)) : undefined;
  if (!key || !clientId) {
    return Response.json(
      { jsonrpc: '2.0', error: { code: -32001, message: 'A valid API key is required' }, id: null },
      { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="orders-mcp"' } }
    );
  }
  return { token: key, clientId, scopes: ['orders:read'] };
}

function buildServer() {
  const server = new McpServer({ name: 'orders', version: '1.0.0' });
  server.registerTool(
    'get-order',
    {
      description: 'Look up one order by its id and return its shipping status',
      inputSchema: z.strictObject({
        id: z.string().regex(/^ord_[a-z0-9]{1,32}$/).describe('Order id, for example ord_123'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ id }, ctx) => ({
      content: [{ type: 'text', text: `Order ${id} for ${ctx.http?.authInfo?.clientId}: shipped` }],
    })
  );
  return server;
}

const handler = createMcpHandler(buildServer);

export default {
  async fetch(request: Request): Promise<Response> {
    const auth = await authenticateApiKey(request);
    if (auth instanceof Response) return auth;
    return handler.fetch(request, { authInfo: auth });
  },
};
```

Hashing first means the lookup never compares raw secrets, and a leaked key list contains no usable keys. Passing `authInfo` to `handler.fetch` gives tools the caller's identity as `ctx.http.authInfo`. Add the CORS headers from the [CORS reference](/learn/mcp-cors-headers-for-browser-clients) if browser clients will connect, and list `X-API-Key` in `Access-Control-Allow-Headers`.

**What the 401 should not contain.** This challenge has no `resource_metadata`, and the server publishes no OAuth metadata, because there is no OAuth. Some clients probe for it anyway. Copilot CLI 1.0.101, configured with a static `Authorization` header, answered a `401` by requesting `/.well-known/oauth-protected-resource/mcp`, `/.well-known/oauth-protected-resource`, and `/mcp/.well-known/oauth-protected-resource` before giving up, which is why a wrong key can look like an OAuth failure in client logs. Return `401` only when the key is missing or wrong, never for a valid key.

**What mcptest reports.** Without a key, the headless gate stops at **authorization-required** and exits with code 2. With the key in an environment variable, `npm run mcptest -- --api-key-env MCPTEST_API_KEY https://mcp.example.com/mcp` sends it as `X-API-Key`; the run scored 49 out of 55, because Security Posture is only scored when OAuth metadata exists.

## Pattern 2: static bearer tokens

A personal access token is an API key bound to a user. Generate it in your product, show it once, store its digest with the user id, and look it up exactly as above; the only change is that `clientId` becomes the user. Give tokens an expiry and a revocation path, because nothing in MCP refreshes them.

Do not confuse this with OAuth bearer tokens. A static token is opaque to the client. An OAuth access token is obtained by the client through a flow, is short-lived, and must be validated for its audience.

## Pattern 3: OAuth with a hosted identity provider

In this pattern the MCP server never issues tokens. It is an OAuth 2.1 resource server, and the hosted provider is the authorization server. The 2026-07-28 specification gives the server four jobs:

1. **Publish [protected resource metadata](/learn/mcp-glossary#protected-resource-metadata)** naming the resource and authorization server. The [discovery rules](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/authorization-server-discovery) allow a URL in the challenge, a well-known path, or both.
2. **Challenge with `401`** when a token is missing or invalid. Clients use the `resource_metadata` URL in `WWW-Authenticate` when present. For an endpoint at `/mcp`, the fallback paths are `/.well-known/oauth-protected-resource/mcp` and then `/.well-known/oauth-protected-resource`.
3. **Validate every token** for this resource. For a signed JWT, verify the signature, issuer, expiry and audience. Reject tokens meant for other services and never forward the caller’s token to an upstream API.
4. **Enforce scopes** per operation, answering `403` with `error="insufficient_scope"` and the scopes needed.

The SDKs do most of this. Tested, complete servers: [Express](/learn/remote-mcp-server-with-express) with `requireBearerAuth` and `mcpAuthMetadataRouter`, [Hono](/learn/remote-mcp-server-with-hono) and [Cloudflare Workers](/learn/remote-mcp-server-with-cloudflare-workers-agents) with the fetch-level `requireBearerAuth`, [FastAPI](/learn/remote-mcp-server-with-fastapi) with `TokenVerifier` and `AuthSettings`, and [Next.js](/learn/remote-mcp-server-with-nextjs) with `withMcpAuth`. The core of every one is the same JWT check:

```typescript
const { payload } = await jwtVerify(token, jwks, { issuer: ISSUER, audience: 'https://mcp.example.com/mcp' });
```

Copy `ISSUER` exactly from the provider's discovery document; `jose` compares it as a string, so a missing or extra trailing slash fails every token.

### Client registration: CIMD first, DCR for compatibility

Before signing in, a client needs a client ID at the provider. The 2026-07-28 specification says authorization servers and clients **should** support Client ID Metadata Documents (CIMD), where the client ID is an HTTPS URL that serves the client's metadata. [Dynamic Client Registration](/learn/mcp-glossary#dynamic-client-registration) (DCR) is deprecated and kept for backward compatibility. Clients try a pre-registered ID first, then CIMD when the provider advertises `client_id_metadata_document_supported`, then DCR, and finally ask the user.

Enable DCR only if the clients you need cannot use pre-registration or CIMD and your provider permits it. The [registration rules](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration) make it an optional fallback, not a requirement.

### Provider settings

| Provider | `authorization_servers` and issuer | JWKS |
| --- | --- | --- |
| WorkOS AuthKit | Your AuthKit domain, such as `https://<name>.authkit.app` | `https://<authkit domain>/oauth2/jwks` |
| Auth0 | Your tenant's custom or canonical domain, with a trailing slash | `https://<domain>/.well-known/jwks.json` |
| Clerk | Your Frontend API URL | Verified for you by `authenticateRequest` in `@clerk/backend` |
| Stytch Connected Apps | Your project domain; use a custom auth domain so the authorization response's `iss` matches | `<project domain>/.well-known/jwks.json` |

| Provider | Audience | Registration |
| --- | --- | --- |
| WorkOS AuthKit | Add the MCP server URL as a Resource Indicator; tokens carry it in `aud`. With no indicators configured, `aud` is the environment's client ID | CIMD is off by default; enable it under Connect → Configuration. DCR can also be enabled in the dashboard for older clients |
| Auth0 | Create an API whose identifier is the MCP server URL, and enable the **Resource Parameter Compatibility Profile** under Settings → Advanced so the client's `resource` parameter selects it | Auth0 recommends CIMD over DCR for production; dynamic CIMD registration is Early Access. DCR is a tenant setting under Settings → Advanced |
| Clerk | Add the MCP server URL under Agents → MCP servers, which turns on `aud` claims; pass it as `audience` when verifying | **Publish CIMD support** and **Publish DCR support** under OAuth applications → Settings → Client onboarding; CIMD is off by default |
| Stytch Connected Apps | `aud` always contains the project ID, which every service in the project shares. Set the MCP server URL as `access_token_custom_audience` on a pre-registered client and require that value | Pre-register each client. CIMD (Beta) and opt-in DCR clients cannot get a custom audience, so serve them through an MCP-facing authorization server in front of Stytch |

Three provider details change your code. Stytch's authorization endpoint is a page you host with Stytch's components, so the sign-in screen lives in your app. Without a custom domain, Stytch's authorization response `iss` does not match its issuer, and clients that check RFC 9207 reject the callback. And Stytch's project-ID audience does not name your MCP server, so never accept it on its own. Require the custom audience of a pre-registered client, or put an authorization server that issues resource-bound tokens in front of Stytch for CIMD and DCR clients. Step-by-step guides: [WorkOS AuthKit](/learn/secure-remote-mcp-server-with-workos-authkit), [Auth0](/learn/secure-remote-mcp-server-with-auth0), [Clerk](/learn/secure-remote-mcp-server-with-clerk) and [Stytch](/learn/secure-remote-mcp-server-with-stytch).

### OAuth versus the clients that cannot do it

JetBrains AI Assistant does not implement OAuth for MCP servers; the request is open as LLM-25012. GitHub's Copilot cloud agent explicitly does not support remote servers that use OAuth. For those, either accept a second credential type, such as a personal access token next to OAuth, or point users at a local bridge such as `mcp-remote`. Accepting both is common: try the JWT check, fall back to a token lookup, and return the OAuth challenge only when both fail.

## What each client supports

<!-- compat-matrix clients="claude-ai,claude-code,chatgpt,codex-cli,cursor,vscode-copilot,windsurf,gemini-cli" -->

Four clients are not in that dataset yet. Their current documentation says:

| Client | Custom headers | OAuth | Guide |
| --- | --- | --- | --- |
| Zed | `headers` in `context_servers` | Yes, since v0.230.0; registers with CIMD or DCR, pre-registered client ID since v1.4.2 | [Zed](/learn/connect-mcp-server-to-zed) |
| JetBrains AI Assistant | Not documented | No (LLM-25012) | [JetBrains AI Assistant](/learn/connect-mcp-server-to-jetbrains-ai-assistant) |
| GitHub Copilot CLI | `headers`, with `${VAR}` expanded from the shell | Yes, with an optional pre-registered `oauthClientId` | [Copilot CLI and cloud agent](/learn/connect-mcp-server-to-github-copilot-cli-and-coding-agent) |
| GitHub Copilot cloud agent | `headers`, with `COPILOT_MCP_` secrets | No | [Copilot CLI and cloud agent](/learn/connect-mcp-server-to-github-copilot-cli-and-coding-agent) |

## Choosing

- **A public server for chat clients:** OAuth with a hosted provider. ChatGPT and claude.ai cannot send your API key in practice.
- **An internal server used from IDEs and CI:** API keys or personal access tokens, issued per person or per pipeline.
- **Both audiences:** OAuth plus personal access tokens on the same endpoint, with the OAuth challenge as the `401` response.

Whatever you choose, test the failure paths as well as the happy path: no credential, a wrong one, a token for another audience, and a token without the needed scope.

## Check your auth in the playground

Paste your endpoint into the [MCP Playground](/) and connect. The OAuth flight recorder shows each discovery request, the registration method the provider accepted, and the token exchange; for an API key server, add the key as a header and confirm the tool list loads. When it passes, gate deploys on it with `--bearer-token-env` or `--api-key-env` as described in [How to test an MCP server before you deploy it](/learn/test-mcp-server-before-deploying#run-the-same-checks-in-ci).
