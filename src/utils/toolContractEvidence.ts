import type {
  ContractJsonType, OutputSchemaEvidenceV1, OutputSchemaShapeV1, ToolBehaviorEvidenceV1,
  ToolContractEvidenceV1, ToolContractRecordV1,
} from '../types/toolSurfaceAnalysis';
import { redactStandaloneCredentials } from './capabilityInventory';
import { isSensitiveQueryKey } from './urlUtils';

export const CONTRACT_EVIDENCE_MAX_BYTES = 12_000;
export const CONTRACT_EVIDENCE_TOOL_LIMIT = 500;
export const CONTRACT_EVIDENCE_NAME_LIMIT = 128;
export const CONTRACT_EVIDENCE_SCHEMA_BYTES = 6_000;
const MAX_DEPTH = 8;
const MAX_NODES = 128;
const MAX_PROPERTIES = 32;
const JSON_TYPES = ['array', 'boolean', 'integer', 'null', 'number', 'object', 'string'] as const;
const HINTS = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'] as const;
const SHAPE_KEYS = new Set(['type', 'properties', 'required', 'items', 'additionalProperties']);
// JSON Schema annotations, not validation assertions. Never retain their values.
const PRESENTATION_KEYS = new Set(['title', 'description', '$comment', 'examples', 'default', 'deprecated', 'readOnly', 'writeOnly']);

type Obj = Record<string, unknown>;
const object = (value: unknown): Obj | undefined => value !== null && typeof value === 'object' && !Array.isArray(value)
  ? value as Obj : undefined;
const own = (value: Obj, key: string) => Object.prototype.hasOwnProperty.call(value, key);
const keysAre = (value: Obj, allowed: readonly string[]) => Object.keys(value).every(key => allowed.includes(key));
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
const typeIs = (value: unknown): value is ContractJsonType => typeof value === 'string' && (JSON_TYPES as readonly string[]).includes(value);

const safeName = (value: unknown): value is string => typeof value === 'string'
  && value.length <= CONTRACT_EVIDENCE_NAME_LIMIT
  && /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(value)
  && redactStandaloneCredentials(value) === value
  && !/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(value);
const safeProperty = (value: unknown): value is string => safeName(value) && !isSensitiveQueryKey(value);
const unavailable = (): ToolContractEvidenceV1 => ({ version: 1, status: 'unavailable', tools: [] });

class Truncated extends Error {}
class Unknown extends Error {}

/** Keep only an exact supported assertion subset. Unknown assertions, unsafe
 * names, refs/literals and unsupported schemas are not reduced to weaker schemas. */
function projectShape(value: unknown, allowPresentation: boolean): OutputSchemaEvidenceV1 {
  let nodes = 0;
  const visit = (value: unknown, depth: number): OutputSchemaShapeV1 => {
    if (depth > MAX_DEPTH || ++nodes > MAX_NODES) throw new Truncated();
    const node = object(value);
    if (!node || Object.keys(node).some(key => !SHAPE_KEYS.has(key) && !(allowPresentation && PRESENTATION_KEYS.has(key)))) {
      throw new Unknown();
    }
    const rawType = node.type;
    const types = Array.isArray(rawType) ? rawType : [rawType];
    if (!types.length || types.length > JSON_TYPES.length || !types.every(typeIs) || new Set(types).size !== types.length) throw new Unknown();
    const type = Array.isArray(rawType) ? [...types].sort() : types[0];
    const shape: OutputSchemaShapeV1 = { type };
    if (own(node, 'properties')) {
      if (!types.includes('object')) throw new Unknown();
      // The wire representation maps arbitrary names to schemas. Store them as
      // bounded records instead; the redactor and classifier can then recover
      // the structural schema without turning unchecked names into artifact keys.
      const props = allowPresentation
        ? object(node.properties)
        : Array.isArray(node.properties) ? node.properties : undefined;
      if (!props) throw new Unknown();
      const entries: [string, unknown][] = [];
      if (allowPresentation) {
        const names = Object.keys(props);
        if (names.length > MAX_PROPERTIES) throw new Truncated();
        if (!names.every(safeProperty)) throw new Unknown();
        for (const name of names) entries.push([name, (props as Obj)[name]]);
      } else {
        const values = props as unknown[];
        if (values.length > MAX_PROPERTIES) throw new Truncated();
        for (const value of values) {
          const property = object(value);
          if (!property || !keysAre(property, ['name', 'schema']) || !safeProperty(property.name)) throw new Unknown();
          entries.push([property.name, property.schema]);
        }
      }
      if (new Set(entries.map(([name]) => name)).size !== entries.length) throw new Unknown();
      entries.sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
      shape.properties = entries.map(([name, schema]) => ({ name, schema: visit(schema, depth + 1) }));
    }
    if (own(node, 'required')) {
      const names = node.required;
      if (!Array.isArray(names) || !types.includes('object')) throw new Unknown();
      if (names.length > MAX_PROPERTIES) throw new Truncated();
      if (!names.every(name => safeProperty(name) && shape.properties?.some(property => property.name === name)) || new Set(names).size !== names.length) throw new Unknown();
      shape.required = [...names].sort();
    }
    if (own(node, 'items')) {
      if (!types.includes('array')) throw new Unknown();
      shape.items = visit(node.items, depth + 1);
    }
    if (own(node, 'additionalProperties')) {
      if (!types.includes('object') || typeof node.additionalProperties !== 'boolean') throw new Unknown();
      shape.additionalProperties = node.additionalProperties;
    }
    return shape;
  };
  try {
    const schema = visit(value, 0);
    // MCP structured output schemas describe the returned object.
    if (schema.type !== 'object') return { status: 'unknown' };
    return bytes(schema) > CONTRACT_EVIDENCE_SCHEMA_BYTES ? { status: 'truncated' } : { status: 'observed', schema };
  } catch (error) {
    return { status: error instanceof Truncated ? 'truncated' : 'unknown' };
  }
}

/** Recover only the validated structural subset for the existing redaction or
 * future breaking-change classifier. Do not treat unknown/truncated as absent. */
export function outputShapeAsSchema(shape: OutputSchemaShapeV1): Obj {
  return {
    type: shape.type,
    ...(shape.properties ? { properties: Object.fromEntries(shape.properties.map(({ name, schema }) => [name, outputShapeAsSchema(schema)])) } : {}),
    ...(shape.required ? { required: shape.required } : {}),
    ...(shape.items ? { items: outputShapeAsSchema(shape.items) } : {}),
    ...(shape.additionalProperties !== undefined ? { additionalProperties: shape.additionalProperties } : {}),
  };
}

function behaviorFrom(value: unknown): ToolBehaviorEvidenceV1 {
  if (value === undefined) return { status: 'observed', hints: {} };
  const annotations = object(value);
  if (!annotations) return { status: 'unknown' };
  const hints: Partial<Record<typeof HINTS[number], boolean>> = {};
  for (const hint of HINTS) {
    if (!own(annotations, hint)) continue;
    if (typeof annotations[hint] !== 'boolean') return { status: 'unknown' };
    hints[hint] = annotations[hint] as boolean;
  }
  return { status: 'observed', hints };
}

const known = (tool: ToolContractRecordV1) => (
  (tool.output.status === 'observed' || tool.output.status === 'absent') && tool.behavior.status === 'observed'
);

/** Only unique exact names from the bounded discovery are retained. No raw
 * descriptions, annotations, literal constraints or untrusted schema strings. */
export function createToolContractEvidence(
  rawTools: readonly unknown[], expectedCount: number,
  listingStatus: 'complete' | 'partial' | 'unavailable', byteLimit: number
): ToolContractEvidenceV1 {
  if (listingStatus === 'unavailable') return unavailable();
  let complete = listingStatus === 'complete' && rawTools.length === expectedCount;
  const counts = new Map<string, number>();
  for (const raw of rawTools) {
    const name = object(raw)?.name;
    if (safeName(name)) counts.set(name, (counts.get(name) ?? 0) + 1);
    else complete = false;
  }
  const records = rawTools.flatMap(raw => {
    const tool = object(raw);
    const name = tool?.name;
    if (!safeName(name) || counts.get(name) !== 1 || !object(tool?.inputSchema)) {
      complete = false;
      return [];
    }
    return [{ name, tool: tool! }];
  }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

  const tools: ToolContractRecordV1[] = [];
  let retainedBytes = bytes({ version: 1, status: 'complete', tools: [] });
  const limit = Math.min(byteLimit, CONTRACT_EVIDENCE_MAX_BYTES);
  for (const { name, tool } of records) {
    if (tools.length >= CONTRACT_EVIDENCE_TOOL_LIMIT) { complete = false; break; }
    let item: ToolContractRecordV1 = {
      name,
      output: tool.outputSchema === undefined ? { status: 'absent' } : projectShape(tool.outputSchema, true),
      behavior: behaviorFrom(tool.annotations),
    };
    if (retainedBytes + bytes(item) + 1 > limit && item.output.status === 'observed') {
      item = { ...item, output: { status: 'truncated' } };
    }
    const size = bytes(item) + 1;
    if (retainedBytes + size > limit) { complete = false; continue; }
    retainedBytes += size;
    tools.push(item);
    complete = complete && known(item);
  }
  return { version: 1, status: complete ? 'complete' : 'partial', tools };
}

function outputIsValid(value: unknown): value is OutputSchemaEvidenceV1 {
  const output = object(value);
  if (!output) return false;
  if (output.status === 'observed') {
    return keysAre(output, ['status', 'schema']) && projectShape(output.schema, false).status === 'observed';
  }
  return keysAre(output, ['status']) && ['absent', 'unknown', 'truncated'].includes(output.status as string);
}

function behaviorIsValid(value: unknown): value is ToolBehaviorEvidenceV1 {
  const behavior = object(value);
  if (!behavior) return false;
  if (behavior.status === 'unknown') return keysAre(behavior, ['status']);
  const hints = object(behavior.hints);
  return behavior.status === 'observed' && keysAre(behavior, ['status', 'hints'])
    && !!hints && keysAre(hints, HINTS) && Object.values(hints).every(value => typeof value === 'boolean');
}

function envelope(value: unknown) {
  const set = object(value);
  return set && keysAre(set, ['version', 'status', 'tools']) && set.version === 1
    && ['complete', 'partial', 'unavailable'].includes(set.status as string)
    && Array.isArray(set.tools) && set.tools.length <= CONTRACT_EVIDENCE_TOOL_LIMIT ? set : undefined;
}

/** Runtime schema guard for both imported and generated artifacts. */
export function isToolContractEvidence(value: unknown): value is ToolContractEvidenceV1 {
  const set = envelope(value);
  if (!set) return false;
  const names = new Set<string>();
  const records = set.tools as unknown[];
  for (const raw of records) {
    const tool = object(raw);
    if (!tool || !keysAre(tool, ['name', 'output', 'behavior']) || !safeName(tool.name)
        || names.has(tool.name) || !outputIsValid(tool.output) || !behaviorIsValid(tool.behavior)) return false;
    names.add(tool.name);
  }
  if (set.status === 'complete' && !(records as ToolContractRecordV1[]).every(known)) return false;
  if (set.status === 'unavailable' && records.length !== 0) return false;
  return bytes(value) <= CONTRACT_EVIDENCE_MAX_BYTES;
}

/** Redaction is a loss of evidence, never a new contract identity or weaker shape.
 * Also handles already-redacted headless evidence without spilling it. */
export function redactToolContractEvidence(
  value: unknown, nameUnchanged: (name: string) => boolean, schemaUnchanged: (schema: OutputSchemaShapeV1) => boolean
): ToolContractEvidenceV1 {
  const set = envelope(value);
  if (!set || set.status === 'unavailable') return unavailable();
  let complete = set.status === 'complete';
  let retainedBytes = bytes({ version: 1, status: 'complete', tools: [] });
  const records = set.tools as unknown[];
  const counts = new Map<string, number>();
  for (const raw of records) {
    const name = object(raw)?.name;
    if (safeName(name)) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const tools: ToolContractRecordV1[] = [];
  for (const raw of records) {
    const tool = object(raw);
    if (!tool || !keysAre(tool, ['name', 'output', 'behavior']) || !safeName(tool.name)
        || counts.get(tool.name) !== 1 || !nameUnchanged(tool.name)) { complete = false; continue; }
    const output = outputIsValid(tool.output) && (tool.output.status !== 'observed' || schemaUnchanged(tool.output.schema))
      ? tool.output : { status: 'unknown' } as const;
    const behavior = behaviorIsValid(tool.behavior) ? tool.behavior : { status: 'unknown' } as const;
    const item = { name: tool.name, output, behavior };
    const size = bytes(item) + 1;
    if (retainedBytes + size > CONTRACT_EVIDENCE_MAX_BYTES) { complete = false; continue; }
    retainedBytes += size;
    tools.push(item);
    complete = complete && known(item);
  }
  return { version: 1, status: complete ? 'complete' : 'partial', tools };
}

/** Independently recorded tool counts/names cannot contradict a complete
 * contract claim. A mismatch keeps the retained observations but not completeness. */
export function reconcileToolContractEvidence(
  value: unknown, metrics: unknown, definitions: unknown,
): ToolContractEvidenceV1 {
  if (!isToolContractEvidence(value)) return unavailable();
  if (value.status !== 'complete') return value;
  const partial = { ...value, status: 'partial' as const };
  const count = value.tools.length;
  const recorded = object(metrics);
  if (recorded?.toolListStatus !== (count === 0 ? 'empty' : 'present')
      || recorded.toolCount !== count || recorded.validToolCount !== count || recorded.malformedToolCount !== 0) return partial;
  const set = object(definitions);
  if (set) {
    if (!Array.isArray(set.tools)) return partial;
    const names = new Set(value.tools.map(tool => tool.name));
    // Even a partial input snapshot can contradict an allegedly complete list.
    // It need not retain all definitions if this separate evidence does.
    const retained = new Set<string>();
    for (const raw of set.tools) {
      const name = object(raw)?.name;
      if (typeof name !== 'string' || !names.has(name) || retained.has(name)) return partial;
      retained.add(name);
    }
    if ((set.status === 'complete' || set.namesComplete === true) && retained.size !== count) return partial;
  }
  return value;
}
