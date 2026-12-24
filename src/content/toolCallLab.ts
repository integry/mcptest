import { BASE_REQUEST_HEADERS, rpc, STATELESS_META, STATELESS_VERSION } from './mcpTestClientExchanges';

// This is deliberately not a generic MCP client. It exercises only the
// first-party stateless echo fixture, with fixed harmless examples.
export const TOOL_CALL_LAB_PATH = '/fixtures/echo-stateless/mcp';
const MAX_RESPONSE_BYTES = 64 * 1024;
type JsonObject = Record<string, unknown>;
const isRecord = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);
const record = (value: unknown): JsonObject | undefined => isRecord(value) ? value : undefined;

export type LabScenario = 'numbers' | 'string';
export type LabOutcome = 'sum' | 'invalid-params' | 'unexpected';
export type LabPrediction = Exclude<LabOutcome, 'unexpected'>;
export type LabRequestKind = 'discover' | 'list' | LabScenario;

export const LAB_SCENARIOS = {
  numbers: {
    title: 'Two JSON numbers',
    args: { a: 2, b: 3 },
    expected: 'sum',
    explanation: 'Both arguments are numbers. The tool returns the text “5” and structuredContent { "sum": 5 }.',
  },
  string: {
    title: 'A string instead of a number',
    args: { a: '2', b: 3 },
    expected: 'invalid-params',
    explanation: 'The string "2" does not match the declared number type. This fixture rejects the arguments with JSON-RPC error -32602 instead of running the addition.',
  },
} as const;

export const LAB_OUTCOME_LABELS: Record<LabOutcome, string> = {
  sum: 'Tool result: sum 5',
  'invalid-params': 'Invalid parameters: JSON-RPC -32602',
  unexpected: 'Unexpected response',
};

export interface LabRequest {
  headers: Readonly<Record<string, string>>;
  body: ReturnType<typeof rpc>;
}
export interface LabExchange {
  request: LabRequest;
  status: number;
  body: JsonObject;
}
export interface LabInspection {
  discovery: LabExchange;
  listing: LabExchange;
  inputSchema: JsonObject;
  outputSchema: JsonObject;
}

export const makeLabRequest = (kind: LabRequestKind): LabRequest => {
  if (!['discover', 'list', 'numbers', 'string'].includes(kind)) throw new LabError('Unknown lab action.');
  const method = kind === 'discover' ? 'server/discover' : kind === 'list' ? 'tools/list' : 'tools/call';
  const id = { discover: 1, list: 2, numbers: 3, string: 4 }[kind];
  const params = kind === 'numbers' || kind === 'string'
    ? { name: 'add', arguments: LAB_SCENARIOS[kind].args, _meta: STATELESS_META }
    : { _meta: STATELESS_META };
  return {
    headers: {
      ...BASE_REQUEST_HEADERS,
      'MCP-Protocol-Version': STATELESS_VERSION,
      'Mcp-Method': method,
      ...(method === 'tools/call' ? { 'Mcp-Name': 'add' } : {}),
    },
    body: rpc(id, method, params),
  };
};

export class LabError extends Error {}

async function readBoundedJson(response: Response): Promise<unknown> {
  if (!response.body || response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    throw new LabError('The fixture did not return JSON. Try again later.');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) throw new LabError('The fixture returned more data than this exercise can display.');
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } catch (error) {
    // Cancel oversized or malformed streams without rendering server-controlled
    // error text. A reset/unmount aborts the same request's signal.
    void reader.cancel().catch(() => undefined);
    if (error instanceof LabError) throw error;
    throw new LabError('The fixture response could not be read as JSON. Try again later.');
  } finally {
    reader.releaseLock();
  }
}

/** A single direct, same-origin request. No fallback, cookies, credentials,
 * external URLs, redirects, retries or automatic calls. Caller owns the abort
 * deadline and must invoke this only in response to a learner's action. */
export async function exchangeLab(kind: LabRequestKind, signal: AbortSignal, fetcher: typeof fetch = globalThis.fetch): Promise<LabExchange> {
  if (signal.aborted) throw new LabError('The exercise was cancelled.');
  const request = makeLabRequest(kind);
  const response = await fetcher(TOOL_CALL_LAB_PATH, {
    method: 'POST', headers: request.headers, body: JSON.stringify(request.body),
    mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-store', signal,
  });
  if (response.redirected || response.status !== 200) {
    void response.body?.cancel().catch(() => undefined);
    throw new LabError(`The fixture returned HTTP ${response.status} instead of the expected JSON-RPC exchange. Try again later.`);
  }
  const body = await readBoundedJson(response);
  if (!isRecord(body) || body.jsonrpc !== '2.0' || body.id !== request.body.id
    || (Object.prototype.hasOwnProperty.call(body, 'result') === Object.prototype.hasOwnProperty.call(body, 'error'))
    || !(record(body.result) || record(body.error))) {
    throw new LabError('The fixture returned an unexpected JSON-RPC response. No exercise result is recorded.');
  }
  return { request, status: response.status, body };
}

const includesRequired = (schema: JsonObject, names: readonly string[]): boolean =>
  Array.isArray(schema.required) && schema.required.length === names.length && names.every(name => (schema.required as unknown[]).includes(name));
const simpleObjectSchema = (schema: JsonObject, fields: readonly string[]): boolean => (
  schema.type === 'object' && schema.additionalProperties === false && includesRequired(schema, fields)
  && Object.keys(schema).every(key => ['type', 'properties', 'required', 'additionalProperties', 'description', 'title'].includes(key))
  && Object.keys(record(schema.properties) ?? {}).length === fields.length
  && fields.every(name => {
    const field = record(record(schema.properties)?.[name]);
    return field?.type === 'number' && Object.keys(field).every(key => ['type', 'description', 'title'].includes(key));
  })
);

function readAddContract(listing: LabExchange): { inputSchema: JsonObject; outputSchema: JsonObject } {
  const result = record(listing.body.result);
  const tools = result?.tools;
  if (result?.resultType !== 'complete' || !Array.isArray(tools)) throw new LabError('Tool discovery did not return a complete inventory.');
  const matches = tools.filter(tool => record(tool)?.name === 'add');
  const tool = matches.length === 1 ? record(matches[0]) : undefined;
  const input = record(tool?.inputSchema);
  const output = record(tool?.outputSchema);
  const annotations = record(tool?.annotations);
  // Don't call even this known fixture if the advertised exercise contract
  // changed or no longer clearly labels the tool as a read-only operation.
  if (!input || !output || !simpleObjectSchema(input, ['a', 'b']) || !simpleObjectSchema(output, ['sum'])
    || annotations?.readOnlyHint !== true || annotations?.destructiveHint === true || annotations?.openWorldHint !== false) {
    throw new LabError('The fixture’s advertised add contract has changed. This lesson will not call it until the expected contract is restored.');
  }
  return { inputSchema: input, outputSchema: output };
}

export async function inspectLab(signal: AbortSignal, fetcher: typeof fetch = globalThis.fetch): Promise<LabInspection> {
  const discovery = await exchangeLab('discover', signal, fetcher);
  const result = record(discovery.body.result);
  const versions = result?.supportedVersions;
  if (!Array.isArray(versions) || !versions.includes(STATELESS_VERSION) || result?.resultType !== 'complete') {
    throw new LabError('The fixture did not advertise the stateless protocol used by this lesson.');
  }
  const listing = await exchangeLab('list', signal, fetcher);
  const contract = readAddContract(listing);
  return { discovery, listing, ...contract };
}

/** Only an exact observed expected response counts as an exercise result. */
export function labOutcome(exchange: LabExchange): LabOutcome {
  const error = record(exchange.body.error);
  const errors = record(error?.data)?.errors;
  if (error?.code === -32602 && error.message === 'Invalid params for tool add'
    && Array.isArray(errors) && errors.length === 1 && record(errors[0])?.path === '/a'
    && record(errors[0])?.message === 'expected number') return 'invalid-params';
  const result = record(exchange.body.result);
  const content = result?.content;
  const structured = record(result?.structuredContent);
  if (result?.resultType === 'complete'
    && (!Object.prototype.hasOwnProperty.call(result, 'isError') || result.isError === false)
    && structured?.sum === 5 && Object.keys(structured).length === 1 && Array.isArray(content) && content.length === 1
    && record(content[0])?.type === 'text' && record(content[0])?.text === '5') return 'sum';
  return 'unexpected';
}
