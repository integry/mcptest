# Portable MCP test contracts

Goal: make it possible to define a deterministic MCP test contract in the browser, validate and replay the same contract in CI, and produce trustworthy release evidence. Build on existing v1 tool test plans, headless release gates and report artifacts, not parallel versions of them.

## Stacked increments
1. Offline CLI plan validation and execution preview, using the existing plan schema. No network, credentials or invocation in validation mode. Clear diagnostics, stable exit codes and fixtures.
2. Explicit opt-in local/headless execution against an operator-supplied, canonical-matching endpoint; discover tools at runtime, fail closed for absent/unsafe/redacted fixtures, no implicit writes, credential or target authority taken from imported data.
3. GitHub Action/CI and machine-readable aggregate evidence (including JUnit where appropriate), versioned semantics, redacted output; distinguish not run, blocked, failed and verified.
4. Improve browser authoring/handoff, reproducible artifact links, and documentation (after contract semantics are settled).

## Guardrails
- Support stateful/stateless Streamable HTTP and the existing legacy SSE path. Keep default release checks read-only. Plan execution is explicit; never send credentials to an imported destination. Do not copy arguments, results or secrets into public artifacts.
- Contract testing is free and does not require user accounts or LLM spend. Reuse #254 and #249; modern opt-in behavior fixtures are tracked by #868/#873, not reimplemented here.
- Each child has exact-head focused regressions, full applicable checks, separate Astra and Opus review; draft umbrella stays unmergeable until its children are ready.

## Evidence
Current base b6c5caca already includes browser tool plans (#248), CLI report artifacts (#246) and semantic drift (#247), but the CLI and Action have no reusable plan input. Compare official [Inspector](https://github.com/modelcontextprotocol/inspector), [Postman MCP client](https://www.postman.com/product/mcp-client/), and [MCPJam conformance](https://docs.mcpjam.com/conformance/overview). Focus on portable deterministic release evidence rather than generic chat or a second model-eval suite.
