---
title: Build a private MCP release handoff
navTitle: Release handoff
summary: Combine a baseline and candidate JSON report into a redacted, shareable release record without uploading files or contacting either server.
track: build
level: practitioner
order: 458
category: Testing
readingTimeMinutes: 3
lastReviewed: "2026-12-24"
component: ReleaseHandoff
relatedSlugs:
  - test-mcp-server-before-deploying
  - test-remote-mcp-server-in-ci
  - which-mcp-tool-changes-break-clients
sourceLinks:
  - title: mcptest headless release gate
    url: "https://github.com/integry/mcptest/blob/master/docs/headless-release-gate.md"
  - title: mcptest v2 report schema
    url: "https://mcptest.io/schemas/report/v2.schema.json"
---

Handoff a release to another maintainer by collecting the evidence from two reports instead of sending screenshots, raw server logs or access tokens. The handoff is a local Markdown file you can open, print, attach to a pull request or keep private. It contains fixed status fields and counts, not report text, endpoint URLs or tool payloads.

<!-- component -->

## How to get the reports

1. On the [MCP report page](/report), test a server and download the JSON report. Keep this as your baseline.
2. After changing your implementation, export a second report as the candidate. You can also use the JSON artifacts from the [headless CI gate](/learn/test-remote-mcp-server-in-ci). Choose the baseline yourself rather than assuming the latest public report was the last release.
3. Build the handoff, review the evidence and download Markdown. Confirm you are comfortable sharing the resulting file before forwarding it.

For meaningful change counts, use the same recorded endpoint (without query or fragment), runtime, route and capability access mode in both runs. The recorded capability observation must also match each report's negotiated endpoint (or entered endpoint if none was recorded), and show baseline-before-candidate observation times. Different or unknown conditions still produce a side-by-side record, but not a drift verdict. Use a fresh browser-direct report to check browser access: a successful headless or proxied run does not establish CORS.

This supports mcptest v2 JSON report files up to 1 MiB each with bounded nesting and collection sizes. Larger reports and older artifact formats are not supported. Client compatibility profiles are inferred from evidence, not tests of the client applications themselves. The handoff is not a certification or a replacement for actually running the release gate.
