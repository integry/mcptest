---
title: "Long-running MCP tools: timeouts, progress, cancellation and tasks"
navTitle: Long-running tools
summary: Where MCP tool calls time out in SDKs and clients, how progress notifications can reset a timeout, how cancellation works over HTTP and stdio, what the Tasks extension changes and who supports it, and a job-ID and status-tool fallback for ordinary tool clients.
track: build
level: practitioner
order: 36
category: Production engineering
readingTimeMinutes: 7
lastReviewed: "2026-11-11"
metaTitle: "Long-Running MCP Tools: Timeouts, Progress, Tasks | mcptest.io"
metaDescription: "Build MCP tools that take minutes: SDK and client timeouts, progress notifications and timeout reset, cancellation, the Tasks extension and its client support, and the portable job-ID and status-tool pattern."
relatedSlugs:
  - mcp-error-request-timed-out
  - designing-production-mcp-server
  - mcp-tool-annotations-and-client-retries
  - mcp-tool-errors-agents-can-act-on
sourceLinks:
  - title: "MCP extension stages"
    url: "https://modelcontextprotocol.io/extensions/overview"
  - title: "Claude Code task eligibility"
    url: "https://code.claude.com/docs/en/mcp#what-a-call-needs-to-become-an-mcp-task"
  - title: "Tasks wire format and state transitions"
    url: "https://tasks.extensions.modelcontextprotocol.io/specification/2026-07-28/tasks"
  - title: "MCP 2026-07-28 specification: progress"
    url: "https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/progress"
  - title: "MCP 2026-07-28 specification: cancellation and timeouts"
    url: "https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/cancellation"
  - title: "MCP 2026-07-28 changelog (tasks moved to an extension)"
    url: "https://modelcontextprotocol.io/specification/2026-07-28/changelog"
  - title: "MCP Tasks extension overview"
    url: "https://modelcontextprotocol.io/extensions/tasks/overview"
  - title: "MCP extension support matrix"
    url: "https://modelcontextprotocol.io/extensions/client-matrix"
  - title: "TypeScript SDK v2: logging, progress, and cancellation"
    url: "https://ts.sdk.modelcontextprotocol.io/v2/servers/logging-progress-cancellation"
  - title: "Claude Code: MCP time limits and MCP tasks"
    url: "https://code.claude.com/docs/en/mcp#time-limits-on-mcp-tool-calls"
  - title: "Claude: build an MCP server (size and timeout limits)"
    url: "https://claude.com/docs/connectors/building"
  - title: "Codex: Model Context Protocol"
    url: "https://learn.chatgpt.com/docs/extend/mcp"
  - title: "Gemini CLI: MCP servers"
    url: "https://geminicli.com/docs/tools/mcp-server/"
---

A five-minute export can finish on the server after the client has stopped waiting. Before you increase a timeout, find out which timer expired. If the work needs to outlive the connection, return a task handle or a job ID instead of holding the request open.

## Where the time limits are

The specification says senders **should** set timeouts on every request and SDKs **should** let callers configure them per request. It does not set a number. The documented values in common SDKs and clients:

| Layer | Documented limit |
| --- | --- |
| TypeScript SDK v2 client | `DEFAULT_REQUEST_TIMEOUT_MSEC` is 60,000 ms per request, overridable per call with `timeout` ([`protocol.ts`](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/packages/core-internal/src/shared/protocol.ts)) |
| Python SDK client | `ClientSession` sets no deadline unless you pass `read_timeout_seconds`; the default HTTP client waits up to 300 seconds for data on a stream ([`_httpx_utils.py`](https://github.com/modelcontextprotocol/python-sdk/blob/main/src/mcp/shared/_httpx_utils.py)) |
| claude.ai and Claude Desktop | 240 seconds per tool call ([Claude connector limits](https://claude.com/docs/connectors/building)) |
| Claude Code | `MCP_TOOL_TIMEOUT` or a per-server `timeout` sets a wall-clock limit. HTTP servers also have a per-request timer of at least 60 seconds to the first response byte, and an idle timeout, five minutes by default for HTTP, that ends a call with no response and no progress ([Claude Code docs](https://code.claude.com/docs/en/mcp#time-limits-on-mcp-tool-calls)) |
| Codex | `tool_timeout_sec`, default 60 ([Codex MCP docs](https://learn.chatgpt.com/docs/extend/mcp)) |
| Gemini CLI | `timeout` in the server config, default 600,000 ms ([Gemini CLI docs](https://geminicli.com/docs/tools/mcp-server/)) |

A hosting platform or load balancer can close the connection before the client gives up. Measure the shortest limit on the actual path, including any proxy.

![A fixed deadline ends at the original hard stop. In a separate timeline, received progress can refresh an idle timer when the client supports it, but never moves that fixed stop.](../figures/mcp-long-running-tools/deadline-versus-idle.webp "Where supported, progress can refresh an idle timer. It cannot extend a fixed wall-clock deadline.")

## Progress notifications

A client that wants progress puts a `progressToken` in the request's `_meta`. The server **may** then send `notifications/progress` with that token, a `progress` value that **must** increase with each notification, an optional `total` and an optional `message`. Over Streamable HTTP these notifications travel on the response stream of the request they belong to.

Progress keeps a call alive only where the client allows it: the [cancellation page](https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/cancellation) says implementations **may** reset the timeout clock on a progress notification, and **should** still enforce a maximum timeout regardless. Clients differ:

- The TypeScript SDK resets the timer only when the caller sets `resetTimeoutOnProgress: true`, which defaults to `false`, and stops at `maxTotalTimeout` if set.
- In Claude Code, progress counts as activity for the idle timer. It does not extend an explicit wall-clock limit.

The TypeScript SDK sends a `progressToken` only when the caller passes `onprogress`, so a server must check for the token before sending anything:

```typescript
import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

declare function buildSection(month: string, index: number, signal: AbortSignal): Promise<void>;

export function buildReportServer(): McpServer {
  const server = new McpServer({ name: 'reports', version: '1.0.0' });
  server.registerTool(
    'build-report',
    {
      description: 'Build the monthly report. Takes up to two minutes.',
      inputSchema: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }),
    },
    async ({ month }, ctx) => {
      const progressToken = ctx.mcpReq._meta?.progressToken;
      const sections = 12;
      for (let i = 0; i < sections; i++) {
        if (ctx.mcpReq.signal.aborted) {
          return { content: [{ type: 'text', text: `Cancelled after ${i} of ${sections} sections` }], isError: true };
        }
        await buildSection(month, i, ctx.mcpReq.signal);
        if (progressToken !== undefined) {
          await ctx.mcpReq.notify({
            method: 'notifications/progress',
            params: { progressToken, progress: i + 1, total: sections, message: `Built section ${i + 1} of ${sections}` },
          });
        }
      }
      return { content: [{ type: 'text', text: `Report for ${month} is ready` }] };
    }
  );
  return server;
}
```

A TypeScript client opts in to progress and to the timeout reset per call:

```typescript
const result = await client.callTool(
  { name: 'build-report', arguments: { month: '2026-10' } },
  {
    onprogress: ({ progress, total, message }) => console.log(`${progress}/${total ?? '?'} ${message ?? ''}`),
    timeout: 60_000,
    resetTimeoutOnProgress: true,
    maxTotalTimeout: 300_000,
  }
);
```

In the Python SDK, a tool that takes a `ctx: Context` parameter calls `await ctx.report_progress(progress, total, message)`.

Send progress when real work completes; notifications on a timer keep a stuck call open.

## Cancellation

Under 2026-07-28, how a client cancels depends on the transport. Over Streamable HTTP, closing the request's response stream is the cancellation, and the server **must** treat the disconnect that way. Over stdio, the client sends `notifications/cancelled` with the request ID. A server **should** stop work and free resources, and the client **should** ignore any response that still arrives.

In the TypeScript SDK, `ctx.mcpReq.signal` aborts on cancellation and disconnect. Check it between units of work, as above, and pass it to `fetch`. A client cancels by aborting the `signal` it passed in the call options.

Cancellation races completion, so after cancelling a write the caller cannot tell whether it happened. That is the case for an idempotency key or the job pattern below.

## The Tasks extension

The 2025-11-25 revision added experimental tasks to the core protocol. The [2026-07-28 changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog) moved them into an official extension, `io.modelcontextprotocol/tasks`, which replaces the blocking `tasks/result` with polling through `tasks/get`, adds `tasks/update` for client input and removes `tasks/list`.

**Check the call, not the app name.** The server advertises Tasks in `server/discover`. Check for `io.modelcontextprotocol/tasks` under `params._meta["io.modelcontextprotocol/clientCapabilities"].extensions` on this call. Without it, do not return a task. With it, the server can still send an ordinary result.

When `resultType` is `"task"`, keep the task ID. The [Tasks specification](https://tasks.extensions.modelcontextprotocol.io/specification/2026-07-28/tasks) distinguishes the retention period (`ttlMs`, nullable) from the suggested delay between polls (`pollIntervalMs`, optional).

| Status from `tasks/get` | What to do |
| --- | --- |
| `working` | Poll again after the suggested delay, if supplied. |
| `input_required` | Read `inputRequests` and send the answers as `inputResponses` with `tasks/update`. Polling alone cannot supply the missing input. |
| `completed` | Read the tool result. It can still have `isError: true`. |
| `failed` or `cancelled` | Stop polling. Neither status proves that a write was rolled back. |

To ask the server to stop a task, use `tasks/cancel`. Closing one poll is not the same as cancelling the job.

**Client support, December 13, 2026.** The [extension matrix](https://modelcontextprotocol.io/extensions/client-matrix) lists Tasks for clients including Claude Code, MCPJam and Docker Agent, and partial support in Microsoft Agent Framework. Read the Tasks column separately from Skills and Events. [Tasks is still Beta](https://modelcontextprotocol.io/extensions/overview).

Even within one product, support varies. [Claude Code](https://code.claude.com/docs/en/mcp#what-a-call-needs-to-become-an-mcp-task) can use Tasks in eligible interactive sessions on `2026-07-28`, but a one-shot `claude -p "prompt"` call does not advertise Tasks. Test the fallback in the same execution mode your users run.

![With native Tasks, use a task ID to poll tasks/get and read the completed tool result. Without Tasks, start a job and use its job ID to poll a status tool.](../figures/mcp-long-running-tools/task-or-job.webp "Check the capability on the current call, not just the client’s name.")

## The portable fallback: a job ID and a status tool

Every client can call two ordinary tools. Split the work into a tool that starts a job and returns at once, and a tool that reports on it:

```typescript
import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

type Job = { status: 'running' | 'done' | 'failed'; month: string; url?: string };
const jobs = new Map<string, Job>(); // use a database or queue in production
declare function runExport(jobId: string): Promise<void>;

export function buildExportServer(): McpServer {
  const server = new McpServer({ name: 'exports', version: '1.0.0' });

  server.registerTool(
    'start-export',
    {
      description:
        'Start exporting a month of orders. Returns a job id at once. Call get-export-status with it; exports usually take 2 to 10 minutes.',
      inputSchema: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }),
      outputSchema: z.object({ jobId: z.string(), status: z.literal('running'), pollAfterSeconds: z.number() }),
    },
    async ({ month }) => {
      const jobId = `exp_${randomUUID()}`;
      jobs.set(jobId, { status: 'running', month });
      void runExport(jobId); // hand off to a worker; do not await
      const output = { jobId, status: 'running' as const, pollAfterSeconds: 30 };
      return { content: [{ type: 'text', text: JSON.stringify(output) }], structuredContent: output };
    }
  );

  server.registerTool(
    'get-export-status',
    {
      description: 'Check an export started with start-export. Safe to call repeatedly.',
      inputSchema: z.object({ jobId: z.string() }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ jobId }) => {
      const job = jobs.get(jobId);
      if (!job) {
        return {
          content: [{ type: 'text', text: `Unknown job ${jobId}. Jobs expire 24 hours after they finish; start a new export.` }],
          isError: true,
        };
      }
      return { content: [{ type: 'text', text: JSON.stringify(job) }] };
    }
  );

  return server;
}
```

What makes it work:

- **Durable state.** Any instance may serve the status call. Keep jobs in a database or queue under an unguessable ID, and authorize the caller on every status call.
- **Say how long and when to poll** in the description and result, so the model neither spins nor gives up.
- **Mark the status tool read-only**, so clients can call it without confirmation and retry it freely; see [tool annotations](/learn/mcp-tool-annotations-and-client-retries).
- **Make the start call safe to repeat** with an idempotency key, or by returning the existing job for identical arguments, because a dropped start response is the one ambiguous moment left.
- **State the expiry**, and make an expired or unknown ID an `isError` result that tells the model to start again.

It costs the model a few turns, but no call stays open, and a client that reconnects resumes with the job ID.

## FAQ

### Should I send progress notifications to stop a client timing out?

Send them to inform the user, not as a keep-alive. The TypeScript SDK resets its timer only with `resetTimeoutOnProgress`, and Claude Code's wall-clock limit ignores them.

### Does cancelling a call undo the work?

No. Cancellation asks the server to stop. Work that already committed stays committed, which is why long writes need an operation ID the caller can check.

### Should I use the Tasks extension or the job pattern?

Both, if you can. Return a task to clients that declare `io.modelcontextprotocol/tasks`, and expose the start and status tools for everyone else. If you only build one, the job pattern needs ordinary tool calls rather than Tasks support. The caller must still keep the job ID and check the status.

### How do I test a long-running tool?

Call it with your target clients' shortest timeout, cut the connection mid-call and repeat the start call; then check in the [playground](/) that the status tool reports one job. For the timeout error itself, see [request timed out](/learn/mcp-error-request-timed-out).
