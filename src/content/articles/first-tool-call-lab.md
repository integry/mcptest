---
title: "Your first MCP tool call: a hands-on lab"
navTitle: First tool call lab
summary: "Discover a real MCP tool contract, predict what a number or string argument will do, and inspect two live JSON-RPC responses from a safe, fixed mcptest.io fixture."
track: build
level: newcomer
order: 4
category: Testing
readingTimeMinutes: 5
lastReviewed: "2026-12-24"
component: ToolCallLab
relatedSlugs:
  - mcp-explained-for-everyone
  - testing-guide
  - mcp-tool-output-schemas-and-structured-content
  - test-remote-mcp-server-in-ci
sourceLinks:
  - title: "MCP 2026-07-28 specification: tools"
    url: "https://modelcontextprotocol.io/specification/2026-07-28/server/tools"
  - title: "mcptest.io public test servers"
    url: "https://mcptest.io/mcp-test-servers"
  - title: "Echo fixture implementation"
    url: "https://github.com/integry/mcptest/blob/master/cloudflare-worker/src/fixtureServers.js"
---

The quickest way to understand an MCP tool is to call one. In this experiment,
you are the client: no AI model, API key, account or local installation needed.
You will inspect the tool contract first, predict what the server will return
and test that prediction with two fixed requests.

## Try it live

This lab uses the [public echo fixture](/mcp-test-servers) in stateless
2026-07-28 mode. Its `add` tool accepts two JSON numbers and returns their
sum; it has no side effects or stored test data. All requests are explicit and
go to this site's fixture only. If JavaScript or the live fixture is
unavailable, follow the expected results below.

<!-- component -->

## What just happened?

1. **Discovery** (`server/discover` and `tools/list`) tells you the server's
   protocol capabilities and advertised tool contract. It does not execute tools
   or prove they work.
2. **Valid arguments**: `{"a":2,"b":3}` matches the input schema. The fixture
   returns text content `"5"` and machine-readable
   `structuredContent: {"sum":5}`.
3. **Invalid arguments**: `{"a":"2","b":3}` uses a JSON string where the schema
   requires a number. This fixture returns JSON-RPC error `-32602` (invalid
   params) with validation detail rather than silently coercing the string.
   HTTP 200 alone does not mean a tool succeeded. Tool execution errors
   (`isError: true`) are another possible failure surface on real servers.

The modern stateless transport carries the version in the HTTP header and
request metadata instead of creating a persistent session during an
`initialize` handshake. See [protocol versions explained](/learn/mcp-protocol-versions-explained)
for the older stateful flow.

## Use the same idea in a real test

List the tool before exercising it, use harmless test data, and write down the
expected output instead of accepting any successful HTTP response. In the
[playground](/) you can also turn a known successful call into a deterministic
test plan and export its JSON. Use the fixed sum result as an assertion on
`$.structuredContent.sum`.

The [MCP testing guide](/docs/testing-guide) walks through repeating such checks
on your own server. A [CI release gate](/learn/test-remote-mcp-server-in-ci)
can catch changes before users encounter them. This small lab verifies only
two calls on a controlled fixture, not full protocol conformance or a
production server's safety.
