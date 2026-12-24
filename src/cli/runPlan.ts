import { isDeepStrictEqual } from 'node:util';
import { Client, type Tool } from '@modelcontextprotocol/client';
import { ToolSchema } from '@modelcontextprotocol/core';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { z } from 'zod';
import type { DeterministicTestCaseV1, DeterministicTestPlanV1, DeterministicToolPlanV1 } from '../types/deterministicTests';
import { redactStandaloneCredentials } from '../utils/capabilityInventory';
import { CorsAwareStreamableHTTPTransport } from '../utils/corsAwareTransport';
import { inferToolSafety, redactTestData, runDeterministicCase } from '../utils/deterministicTests';
import { withoutOutputSchema } from '../utils/outputContract';
import { containsRedaction } from '../utils/redactionMarker';
import { isLocalPlanPath, readValidatedPlan } from './validatePlan';

const HELP = 'Usage: mcptest plan run <local-plan.json> --endpoint <URL> --confirm-read-only\n'
  + 'Runs selected positive/assertion cases against an explicitly supplied, matching, trusted stateless 2026-07-28 JSON HTTP endpoint.\n'
  + 'HTTPS (or literal loopback HTTP) only. No credentials, redirects, SSE, write-capable or interactive tests. See plan validate for an offline preview.\n';
const PROTOCOL_VERSION = '2026-07-28';
const MAX_CASES = 20;
const MAX_CASE_MS = 30_000;
const MAX_RUN_MS = 120_000;
const DISCOVERY_TIMEOUT_MS = 10_000;
const MAX_PAGES = 10;
const MAX_TOOLS = 200;
const MAX_REQUESTS = 40;
const MAX_RESPONSE_BYTES = 512 * 1024;
const MAX_SCHEMA_BYTES = 64 * 1024;
const MAX_ARGUMENT_BYTES = 16 * 1024;
const MAX_ASSERTIONS_PER_CASE = 50;

type ExitCode = 0 | 1 | 2 | 3 | 4;
type TransportFailure = 'authorization required' | 'redirect refused' | 'unexpected transport request'
  | 'request budget exceeded' | 'unsupported response' | 'response size limit exceeded'
  | 'network request failed or timed out' | 'tool request did not complete';
type RecordValue = Record<string, unknown>;
const isRecord = (value: unknown): value is RecordValue => typeof value === 'object' && value !== null && !Array.isArray(value);

// Never accept embedded credentials, query tokens, fragments, ambiguous URL
// syntax, or a target inferred solely from an imported file. Normalization
// permits ordinary host case and default ports, not rewritten authorities.
function canonicalEndpoint(value: string): URL | undefined {
  if (!value || value.length > 2048 || /[\x00-\x20\x7f\s\\?#]/.test(value)) return undefined;
  const authority = /^https?:\/\/([^/]+)(?:\/|$)/i.exec(value)?.[1];
  if (!authority || !/^[\x21-\x7e]+$/.test(authority) || /[@%]/.test(authority)) return undefined;
  try {
    const url = new URL(value);
    const suppliedHost = authority.startsWith('[')
      ? authority.slice(0, authority.indexOf(']') + 1)
      : authority.split(':')[0];
    const suppliedPort = authority.slice(suppliedHost.length);
    if (url.username || url.password || suppliedHost.toLowerCase() !== url.hostname.toLowerCase()
      || url.hostname.endsWith('.') || (suppliedPort !== '' && !/^:[1-9]\d{0,4}$/.test(suppliedPort))) return undefined;
    if (url.protocol !== 'https:' && !(url.protocol === 'http:'
      && (url.hostname === '127.0.0.1' || url.hostname === '[::1]'))) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

interface SelectedCase {
  tool: DeterministicToolPlanV1;
  testCase: DeterministicTestCaseV1;
  ordinal: string;
}

const selectedCases = (plan: DeterministicTestPlanV1): SelectedCase[] => plan.tools.flatMap((tool, i) => (
  tool.cases.flatMap((testCase, j) => testCase.selected ? [{ tool, testCase, ordinal: `tool ${i + 1}, case ${j + 1}` }] : [])
));

async function staticBlock({ tool, testCase }: SelectedCase): Promise<string | undefined> {
  const inferred = inferToolSafety({ name: tool.toolName, description: tool.description, annotations: { readOnlyHint: true } });
  if (tool.safety.writeCapable || tool.safety.destructive || inferred.writeCapable || inferred.destructive) return 'saved or inferred write risk';
  if (!['happy-path', 'empty-result', 'output-shape'].includes(testCase.kind)
    || testCase.expectedError !== undefined || testCase.cancelAfterMs !== undefined) return 'unsupported error or cancellation fixture';
  if (!Number.isInteger(testCase.timeoutMs) || testCase.timeoutMs > MAX_CASE_MS) return 'unsupported case timeout';
  if (testCase.assertions.length === 0) return 'no selected assertions';
  if (testCase.assertions.length > MAX_ASSERTIONS_PER_CASE) return 'case assertion count limit exceeded';
  const argumentJson = JSON.stringify(testCase.arguments);
  if (Buffer.byteLength(argumentJson) > MAX_ARGUMENT_BYTES) return 'fixture argument size limit exceeded';
  if (containsRedaction(tool.toolName) || containsRedaction(testCase)
    || redactStandaloneCredentials(argumentJson) !== argumentJson
    || containsRedaction(redactTestData(testCase.arguments))) return 'redacted or credential-shaped fixture';
  // Saved-plan redaction additionally catches report/JWT/encoded-URL secrets.
  // Import it only for a valid candidate fixture (its report utilities are
  // heavier than the offline preview or help). A sanitizer change blocks
  // execution; never execute the redacted or normalized copy instead.
  const { redactArguments } = await import('../utils/callHistory');
  if (!isDeepStrictEqual(redactArguments(testCase.arguments), testCase.arguments)) return 'redacted or credential-shaped fixture';
  return undefined;
}

// This first headless slice uses bounded 2020-12 schemas. Block reference
// resolution, regex evaluation, pairwise uniqueness checks, and MCP
// argument-to-header mirroring rather
// than treating unsupported constraints as passing or forwarding args in headers.
const unsupportedKeywords = new Set(['$ref', '$dynamicRef', '$recursiveRef', 'pattern', 'patternProperties', 'x-mcp-header']);
const schemaMaps = new Set(['properties', '$defs', 'definitions', 'dependentSchemas', 'dependencies']);
const schemaArrays = new Set(['allOf', 'anyOf', 'oneOf', 'prefixItems']);
const schemaChildren = new Set(['items', 'contains', 'not', 'if', 'then', 'else', 'propertyNames',
  'additionalProperties', 'unevaluatedItems', 'unevaluatedProperties', 'additionalItems', 'contentSchema']);
function supportedSchema(schema: RecordValue): boolean {
  if (Buffer.byteLength(JSON.stringify(schema)) > MAX_SCHEMA_BYTES) return false;
  const todo: unknown[] = [schema];
  let seen = 0;
  while (todo.length > 0) {
    if (++seen > 5000) return false;
    const value = todo.pop();
    if (!isRecord(value)) continue;
    for (const [key, child] of Object.entries(value)) {
      // The shared cfworker output validator compares each pair of array
      // elements for uniqueItems. A byte cap alone cannot bound that CPU cost.
      if (unsupportedKeywords.has(key) || (key === 'uniqueItems' && child === true)) return false;
      if (schemaMaps.has(key) && isRecord(child)) todo.push(...Object.values(child));
      else if (schemaArrays.has(key) && Array.isArray(child)) todo.push(...child);
      else if (schemaChildren.has(key)) todo.push(child);
    }
  }
  return true;
}

function liveBlock(selected: SelectedCase, live: Tool | undefined, validator: Ajv2020): string | undefined {
  if (!live) return 'tool absent from complete live discovery';
  const safety = inferToolSafety(live);
  if (safety.writeCapable || safety.destructive || live.annotations?.openWorldHint !== false) return 'live read-only/closed-world hints absent or conflicting';
  if (live.execution?.taskSupport === 'required') return 'task-based tool is unsupported';
  if (!live.outputSchema && (selected.tool.outputSchema
    || selected.testCase.assertions.some(assertion => assertion.operator === 'matches-output-schema'))) {
    return 'live output schema absent';
  }
  try {
    if (!supportedSchema(live.inputSchema) || (live.outputSchema && !supportedSchema(live.outputSchema))) return 'unsupported live schema';
    if (live.outputSchema) validator.compile(live.outputSchema);
    if (!validator.compile(live.inputSchema)(selected.testCase.arguments)) return 'arguments do not satisfy live input schema';
  } catch {
    return 'unsupported live schema';
  }
  return undefined;
}

/** Exact endpoint, one authorized tools/call request per selected fixture, bounded
 * JSON transport. The SDK cannot follow redirects, forward credentials, retry a
 * tool call or open an SSE stream through this wrapper. */
class PlanTransportBoundary {
  private calls = 0;
  private active?: { testCase: DeterministicTestCaseV1; sent: boolean; completed: boolean };
  private phase: 'discover' | 'execute' = 'discover';
  failure?: TransportFailure;

  constructor(private readonly endpoint: URL, private readonly controller: AbortController) {}

  beginExecution(): void { this.phase = 'execute'; }

  beginCase(testCase: DeterministicTestCaseV1): void { this.active = { testCase, sent: false, completed: false }; }

  finishCase(): boolean {
    const complete = this.active?.sent === true && this.active.completed;
    this.active = undefined;
    if (!complete) {
      // The SDK may time out before its underlying request settles. Never
      // start another case while that request could still be active.
      this.failure ??= 'tool request did not complete';
      this.controller.abort();
    }
    return complete;
  }

  private reject(failure: TransportFailure): never {
    this.failure ??= failure;
    this.controller.abort();
    throw new Error('Headless plan transport refused a request or response.');
  }

  readonly fetch: typeof fetch = async (input, init) => {
    if (this.controller.signal.aborted) throw new Error('Headless plan transport stopped.');
    const source = new Request(input, init);
    if (source.url !== this.endpoint.href || source.method !== 'POST'
      || [...source.headers.keys()].some(name => ['authorization', 'proxy-authorization', 'cookie', 'x-api-key', 'api-key',
        'x-mcp-authorization', 'mcp-session-id'].includes(name) || name.startsWith('mcp-param-'))) {
      this.reject('unexpected transport request');
    }
    const message: unknown = await source.clone().json();
    if (!isRecord(message) || message.jsonrpc !== '2.0' || !Object.prototype.hasOwnProperty.call(message, 'id')) this.reject('unexpected transport request');
    const active = this.phase === 'execute' ? this.active : undefined;
    if (this.phase === 'discover') {
      if (message.method !== 'server/discover' && message.method !== 'tools/list') this.reject('unexpected transport request');
    } else {
      const params = message.params;
      if (message.method !== 'tools/call' || !active || active.sent || !isRecord(params)
        || params.name !== active.testCase.toolName
        || !isDeepStrictEqual(params.arguments, active.testCase.arguments)
        || Object.keys(params).some(key => !['name', 'arguments', '_meta'].includes(key))) this.reject('unexpected transport request');
      active.sent = true;
    }
    if (++this.calls > MAX_REQUESTS) this.reject('request budget exceeded');
    const deadline = AbortSignal.timeout(active?.testCase.timeoutMs ?? DISCOVERY_TIMEOUT_MS);
    const signal = AbortSignal.any([source.signal, this.controller.signal, deadline]);
    try {
      const response = await globalThis.fetch(new Request(source, { signal, redirect: 'manual', credentials: 'omit' }));
      const refuseResponse = async (why: TransportFailure): Promise<never> => {
        // Cancel the response body promptly without reading arbitrary error text.
        void response.body?.cancel().catch(() => undefined);
        return this.reject(why);
      };
      if ((response.status >= 300 && response.status < 400) || response.redirected) return refuseResponse('redirect refused');
      if (response.status === 401 || (response.status === 403 && response.headers.has('www-authenticate'))) return refuseResponse('authorization required');
      if (response.headers.get('mcp-session-id')) return refuseResponse('unsupported response');
      if (response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json' || !response.body) {
        return refuseResponse('unsupported response');
      }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_RESPONSE_BYTES) {
            void reader.cancel().catch(() => undefined);
            this.reject('response size limit exceeded');
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      return new Response(Buffer.concat(chunks, size), { status: response.status, headers: response.headers });
    } catch (error) {
      if (this.failure) throw error;
      return this.reject('network request failed or timed out');
    } finally {
      if (active) active.completed = true;
    }
  };
}

async function listLiveTools(client: Client, signal: AbortSignal): Promise<Map<string, Tool>> {
  const tools = new Map<string, Tool>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    // Explicit wire pages: the SDK's default listTools aggregates an unbounded
    // number of pages, and its cache is not suitable for live preflight.
    const result = await client.request({ method: 'tools/list', ...(cursor === undefined ? {} : { params: { cursor } }) },
      z.unknown(), { signal, timeout: DISCOVERY_TIMEOUT_MS, maxTotalTimeout: DISCOVERY_TIMEOUT_MS });
    if (!isRecord(result) || !Array.isArray(result.tools)) throw new Error('Invalid live discovery.');
    for (const item of result.tools) {
      const parsed = ToolSchema.safeParse(item);
      if (!parsed.success || !parsed.data.name || tools.has(parsed.data.name) || tools.size >= MAX_TOOLS) {
        throw new Error('Incomplete or ambiguous live discovery.');
      }
      tools.set(parsed.data.name, parsed.data);
    }
    if (result.nextCursor === undefined) return tools;
    if (typeof result.nextCursor !== 'string' || !result.nextCursor || result.nextCursor.length > 1024
      || cursors.has(result.nextCursor)) throw new Error('Invalid live discovery cursor.');
    cursor = result.nextCursor;
    cursors.add(cursor);
  }
  throw new Error('Live discovery exceeded its page budget.');
}

function printBlocks(blocks: { ordinal: string; reason: string }[]): void {
  for (const { ordinal, reason } of blocks) process.stdout.write(`Blocked ${ordinal}: ${reason}.\n`);
  process.stdout.write('Preflight blocked the plan; no tool calls were made.\n');
}

export async function runPlanExecution(argv: readonly string[]): Promise<ExitCode> {
  if (argv.length === 1 && argv[0] === '--help') {
    process.stdout.write(HELP);
    return 0;
  }
  if (argv.length !== 4 || !isLocalPlanPath(argv[0]) || argv[1] !== '--endpoint' || argv[3] !== '--confirm-read-only') {
    process.stderr.write(HELP);
    return 3;
  }

  let plan: DeterministicTestPlanV1;
  const target = canonicalEndpoint(argv[2]);
  if (!target) {
    process.stderr.write('mcptest: provide an unambiguous HTTPS or literal loopback HTTP endpoint with no credentials, query or fragment.\n');
    return 3;
  }
  try { plan = await readValidatedPlan(argv[0]); } catch {
    process.stderr.write('mcptest: invalid local test plan. Run plan validate for an offline diagnostic.\n');
    return 3;
  }
  if (canonicalEndpoint(plan.serverUrl)?.href !== target.href) {
    process.stderr.write('mcptest: the explicit endpoint must match the imported plan endpoint exactly after URL normalization.\n');
    return 3;
  }
  const selected = selectedCases(plan);
  if (selected.length === 0 || selected.length > MAX_CASES
    || new Set(plan.tools.map(tool => tool.toolName)).size !== plan.tools.length) {
    process.stderr.write('mcptest: select 1–20 cases and use unique tool entries. No connection was attempted.\n');
    return 3;
  }
  const staticBlocks: { ordinal: string; reason: string }[] = [];
  for (const item of selected) {
    let reason: string | undefined;
    try { reason = await staticBlock(item); } catch { reason = 'fixture could not be safely checked'; }
    if (reason) staticBlocks.push({ ordinal: item.ordinal, reason });
  }
  const unselected = plan.tools.reduce((sum, tool) => sum + tool.cases.length, 0) - selected.length;
  process.stdout.write(`Plan run: ${selected.length} selected; ${unselected} unselected (never executed).\n`);
  if (staticBlocks.length) {
    printBlocks(staticBlocks);
    return 1;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MAX_RUN_MS);
  const boundary = new PlanTransportBoundary(target, controller);
  const client = new Client({ name: 'mcptest-plan', version: '2.0.0' }, {
    versionNegotiation: { mode: { pin: PROTOCOL_VERSION } }, logger: {},
  });
  const transport = new CorsAwareStreamableHTTPTransport(target, { fetch: boundary.fetch });
  let passed = 0, failed = 0;
  try {
    await client.connect(transport, { signal: controller.signal, timeout: DISCOVERY_TIMEOUT_MS, maxTotalTimeout: DISCOVERY_TIMEOUT_MS });
    const live = await listLiveTools(client, controller.signal);
    const validator = new Ajv2020({ addUsedSchema: false, strictSchema: true, strictTypes: false, strictTuples: false, strictRequired: false, logger: false });
    addFormats(validator);
    const liveBlocks = selected.flatMap(item => {
      const reason = liveBlock(item, live.get(item.testCase.toolName), validator);
      return reason ? [{ ordinal: item.ordinal, reason }] : [];
    });
    if (liveBlocks.length) {
      printBlocks(liveBlocks);
      return 1;
    }
    boundary.beginExecution();
    for (const { testCase, ordinal } of selected) {
      if (controller.signal.aborted) break;
      const tool = live.get(testCase.toolName)!;
      boundary.beginCase(testCase);
      const result = await runDeterministicCase({
        callTool: (request, options) => client.callTool(request, {
          signal: options?.signal, timeout: options?.timeout, maxTotalTimeout: options?.maxTotalTimeout,
          toolDefinition: withoutOutputSchema(tool),
        }),
      }, testCase, controller.signal, tool);
      const sent = boundary.finishCase();
      // Project only bounded status/counts. Never serialize the browser runner's
      // raw result, reproducible case, assertion values, messages or identifiers.
      const ok = result.status === 'passed' && sent && !boundary.failure && !controller.signal.aborted;
      if (ok) passed++;
      else failed++;
      process.stdout.write(`${ordinal}: ${ok ? 'passed' : 'failed'}; assertions ${result.assertions.filter(item => item.passed).length}/${testCase.assertions.length}.\n`);
      if (boundary.failure) break;
    }
    process.stdout.write(`Plan results: ${passed} passed; ${failed} failed; ${selected.length - passed - failed} not run.\n`);
    if (boundary.failure) {
      process.stderr.write(`mcptest: ${boundary.failure}; plan stopped.\n`);
      return boundary.failure === 'authorization required' ? 2 : 4;
    }
    if (controller.signal.aborted) {
      process.stderr.write('mcptest: plan execution deadline exceeded.\n');
      return 4;
    }
    return passed === selected.length ? 0 : 1;
  } catch {
    process.stderr.write(`mcptest: ${boundary.failure ?? 'headless plan connection, discovery or execution failed'}; plan stopped.\n`);
    return boundary.failure === 'authorization required' ? 2 : 4;
  } finally {
    clearTimeout(timer);
    controller.abort();
    try { await client.close(); } catch { /* No server-controlled diagnostics are exported. */ }
  }
}
