---
title: Preview MCP tool designs from an OpenAPI file
navTitle: OpenAPI tool design
summary: Choose the operations in a local OpenAPI 3.0 or 3.1 JSON file and review candidate MCP tool names and input schemas before implementing.
track: build
level: practitioner
order: 459
category: Production engineering
readingTimeMinutes: 4
lastReviewed: "2026-12-24"
component: OpenApiToolDesign
relatedSlugs:
  - designing-production-mcp-server
  - mcp-vs-api-vs-function-calling
  - which-mcp-tool-changes-break-clients
sourceLinks:
  - title: OpenAPI 3.0.4 specification
    url: "https://spec.openapis.org/oas/v3.0.4.html"
  - title: OpenAPI 3.1.1 specification
    url: "https://spec.openapis.org/oas/v3.1.1.html"
  - title: MCP tools specification
    url: "https://modelcontextprotocol.io/specification/2026-07-28/server/tools"
---

Wrapping an HTTP API as MCP is a design job as well as an implementation job. Start by choosing the smallest set of operations that an agent actually needs, then examine their argument contracts. This free preview does the first part locally; it does not generate, host, or call a server.

<!-- component -->

## What the preview supports

- OpenAPI 3.0 or 3.1 JSON, with a paths object, up to 1 MiB, 200 operation or unresolved path entries, and at most 50 effective parameters per operation. YAML and larger or complex documents are unsupported. OpenAPI 3.1 can use its default/base dialect or JSON Schema draft 2020-12; custom dialects are not interpreted.
- Explicitly selected GET operations with unique, safe-format operation IDs and inline primitive string, integer, number or boolean path/query arguments. Path-level parameters are inherited and operation-level parameters override matching name/location pairs.
- Default primitive serialization and unambiguous required flags. Candidate input schemas contain only names, scalar types, required properties and a closed object shape. The binding locations are shown separately.

Any unresolved reference in a path item, operation or input parameter, validation constraint (including enums, formats or patterns), credential-like identifier, conflicting name, non-GET method, declared security requirement, body, callback, or unsupported serialization prevents that operation from producing a draft. Schema descriptions, examples, defaults, responses, server addresses and auth details are deliberately not copied; only identifiers that pass the conservative local format and credential-name checks are shown. Never store secret values in identifiers. No file contents are persisted or sent by the tool.

This is not a full OpenAPI validator. It does not interpret response schemas, request encoding, extensions or deployment requirements. GET is not proof of read-only behavior. Do not treat the output as a safety or compatibility assertion.

## From preview to a real MCP server

1. Choose a few task-shaped operations, give their tools useful descriptions, and design exact request binding, access checks, error handling and result schemas. See [production MCP server design](/learn/designing-production-mcp-server).
2. Implement those tools using your SDK and the actual API contract. Do not blindly create a tool for every endpoint.
3. Run a server with non-production test data. Use the [MCP playground](/) and [release report](/report) to test the real implementation.
4. Compare the actual tool interface across releases with the [breaking-change checker](/tools/breaking-changes). Candidate definitions are only a design aid.
