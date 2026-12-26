import { isSensitiveQueryKey } from './urlUtils';
import { redactStandaloneCredentials } from './capabilityInventory';

export const MAX_OPENAPI_BYTES = 1_048_576;
const MAX_OPERATIONS = 200;
const MAX_PARAMETERS = 50;
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const;
type Method = typeof METHODS[number];
const TYPES = ['string', 'integer', 'number', 'boolean'] as const;
const DIALECTS_31 = ['https://spec.openapis.org/oas/3.1/dialect/base', 'https://json-schema.org/draft/2020-12/schema'];
type Scalar = typeof TYPES[number];
type Location = 'path' | 'query';
type JsonObject = Record<string, unknown>;
export class OpenApiDesignError extends Error {}

export interface DesignBinding {
  name: string;
  type: Scalar;
  location: Location;
  required: boolean;
}
export interface DesignedTool {
  name: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, { type: Scalar }>;
    required: string[];
    additionalProperties: false;
  };
}
export interface OperationDesign {
  id: number;
  name: string | null;
  method: Method | null;
  issues: string[];
  bindings: DesignBinding[];
  tool?: DesignedTool;
}

const object = (value: unknown): JsonObject | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null;
const owns = (value: JsonObject, key: string) => Object.prototype.hasOwnProperty.call(value, key);
const safeName = (value: unknown, pattern: RegExp): value is string =>
  typeof value === 'string' && pattern.test(value)
    && !['__proto__', 'constructor', 'prototype'].includes(value.toLowerCase())
    && !isSensitiveQueryKey(value)
    && redactStandaloneCredentials(value) === value
    && !/(?:^|[_.-])(?:sk[-_]|gh[pousr]_|github_pat_|xox[abprs]-|eyJ)/i.test(value);
const toolName = (value: unknown): value is string => safeName(value, /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/);
const parameterName = (value: unknown): value is string => safeName(value, /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/);

const bounded = (root: unknown): boolean => {
  const stack = [{ value: root, depth: 0 }];
  let count = 0;
  while (stack.length) {
    const { value, depth } = stack.pop()!;
    if (++count > 50_000 || depth > 32 || (typeof value === 'number' && !Number.isFinite(value))) return false;
    if (value !== null && typeof value === 'object') {
      const children = Object.values(value);
      if (children.length > 512) return false;
      for (const child of children) stack.push({ value: child, depth: depth + 1 });
    }
  }
  return true;
};

const ISSUE = {
  path: 'Invalid or ambiguous path template.',
  pathRef: 'Path item is unresolved or invalid; references are never followed.',
  pathConflict: 'Another path uses the same template with different variable names.',
  operation: 'Operation object is invalid or references another object.',
  method: 'Only GET operations are included in this design preview.',
  name: 'Operation ID is missing, unsafe, or outside the supported identifier format.',
  duplicate: 'Operation ID conflicts with another operation (case-insensitive).',
  security: 'Declared security requirements need a separate authorization design.',
  body: 'A request body or callback requires a separate design.',
  deprecated: 'This operation is deprecated or its deprecation flag is invalid.',
  response: 'A nonempty responses object is required; response schemas are not projected.',
  parameters: 'Parameters must be inline arrays with unique names in each location.',
  parameterName: 'A parameter has an unsafe, credential-like, missing, or unsupported identifier.',
  location: 'Only path and query parameters are supported; header and cookie inputs are excluded.',
  required: 'Parameter required flags are invalid or a path parameter is not required.',
  serialization: 'Non-default parameter serialization or content is not supported.',
  schema: 'Only inline scalar schemas without validation constraints or nullable types are supported.',
  collision: 'Parameter names collide when represented as tool inputs (case-insensitive).',
  template: 'Path parameters do not correspond to the path template.',
} as const;

const pathVariables = (path: string): string[] | null => {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('}{') || /[?#\\\x00-\x20]/.test(path)) return null;
  const variables: string[] = [];
  const rest = path.replace(/\{([^{}]+)\}/g, (_whole, variable: string) => {
    variables.push(variable);
    return '';
  });
  return /[{}]/.test(rest) || variables.some(value => !parameterName(value))
    || new Set(variables).size !== variables.length ? null : variables;
};

const parameterKey = (parameter: JsonObject) => `${parameter.in}:${parameter.name}`;
const collectParameters = (raw: unknown, issues: Set<string>): Map<string, JsonObject> => {
  const found = new Map<string, JsonObject>();
  if (raw === undefined) return found;
  if (!Array.isArray(raw) || raw.length > MAX_PARAMETERS) {
    issues.add(ISSUE.parameters);
    return found;
  }
  for (const value of raw) {
    const parameter = object(value);
    if (!parameter || owns(parameter, '$ref')) { issues.add(ISSUE.parameters); continue; }
    if (!parameterName(parameter.name)) { issues.add(ISSUE.parameterName); continue; }
    if (parameter.in !== 'path' && parameter.in !== 'query') { issues.add(ISSUE.location); continue; }
    const key = parameterKey(parameter);
    if (found.has(key)) issues.add(ISSUE.parameters);
    else found.set(key, parameter);
  }
  return found;
};

const SCALAR_FIELDS = new Set([
  // These are annotations, not constraints. Values are intentionally never copied.
  'type', 'title', 'description', 'example', 'examples', 'default', 'deprecated', 'externalDocs',
  'nullable', 'readOnly', 'writeOnly',
]);

const designBinding = (parameter: JsonObject, issues: Set<string>): DesignBinding | null => {
  const location = parameter.in as Location;
  const expectedStyle = location === 'path' ? 'simple' : 'form';
  if ((parameter.required !== undefined && typeof parameter.required !== 'boolean')
      || (location === 'path' && parameter.required !== true)) {
    issues.add(ISSUE.required);
  }
  if (owns(parameter, 'content') || (parameter.style !== undefined && parameter.style !== expectedStyle)
      || (parameter.explode !== undefined && parameter.explode !== (location === 'query'))
      || (parameter.allowEmptyValue !== undefined && parameter.allowEmptyValue !== false)
      || (parameter.allowReserved !== undefined && parameter.allowReserved !== false)) {
    issues.add(ISSUE.serialization);
  }
  const schema = object(parameter.schema);
  const type = TYPES.find(value => value === schema?.type);
  if (!schema || !type || Object.keys(schema).some(key => !SCALAR_FIELDS.has(key))
      || ['nullable', 'readOnly', 'writeOnly'].some(key => owns(schema, key) && schema[key] !== false)) {
    issues.add(ISSUE.schema);
    return null;
  }
  return { name: parameter.name as string, type, location, required: parameter.required === true };
};

const securityDeclared = (operation: JsonObject, document: JsonObject): boolean => {
  const effective = owns(operation, 'security') ? operation.security : document.security;
  // Even optional security alternatives need design; empty array explicitly overrides inheritance.
  return effective !== undefined && (!Array.isArray(effective) || effective.length !== 0);
};

const projectOperation = (
  id: number, method: Method, pathItem: JsonObject, operation: JsonObject | null,
  variables: string[] | null, document: JsonObject
): OperationDesign => {
  const issues = new Set<string>();
  const name = operation && toolName(operation.operationId) ? operation.operationId : null;
  const result: OperationDesign = { id, name, method, issues: [], bindings: [] };
  if (!operation || owns(operation, '$ref')) {
    result.issues = [ISSUE.operation];
    return result;
  }
  if (method !== 'get') issues.add(ISSUE.method);
  if (!name) issues.add(ISSUE.name);
  if (variables === null) issues.add(ISSUE.path);
  if (securityDeclared(operation, document)) issues.add(ISSUE.security);
  if (owns(operation, 'requestBody') || owns(operation, 'callbacks')) issues.add(ISSUE.body);
  if (operation.deprecated !== undefined && operation.deprecated !== false) issues.add(ISSUE.deprecated);
  if (!object(operation.responses) || !Object.keys(operation.responses as JsonObject).length) issues.add(ISSUE.response);

  // OAS operation-level parameters replace same (name, in) values at path level.
  // We do not silently flatten two distinct HTTP bindings into one input.
  const parameters = collectParameters(pathItem.parameters, issues);
  for (const [key, parameter] of collectParameters(operation.parameters, issues)) parameters.set(key, parameter);
  if (parameters.size > MAX_PARAMETERS) issues.add(ISSUE.parameters);
  const bindings = [...parameters.values()].flatMap(parameter => {
    const binding = designBinding(parameter, issues);
    return binding ? [binding] : [];
  });
  const pathNames = bindings.filter(binding => binding.location === 'path').map(binding => binding.name);
  if (variables !== null && (pathNames.length !== variables.length
      || variables.some(variable => !pathNames.includes(variable)))) issues.add(ISSUE.template);
  if (new Set(bindings.map(binding => binding.name.toLowerCase())).size !== bindings.length) issues.add(ISSUE.collision);
  result.issues = [...issues];
  if (issues.size || !name) return result;

  result.bindings = bindings;
  result.tool = {
    name,
    inputSchema: {
      type: 'object',
      properties: Object.fromEntries(bindings.map(binding => [binding.name, { type: binding.type }])),
      required: bindings.filter(binding => binding.required).map(binding => binding.name),
      additionalProperties: false,
    },
  };
  return result;
};

/** A local projection of a deliberately small, explicit subset, not an OAS
 * validator or converter. Never resolves references, invokes requests or
 * copies URL, examples, defaults, descriptions, security values or responses. */
export const parseOpenApiToolDesign = (json: string): OperationDesign[] => {
  if (new TextEncoder().encode(json).byteLength > MAX_OPENAPI_BYTES) throw new OpenApiDesignError('OpenAPI file exceeds 1 MiB.');
  let value: unknown;
  try { value = JSON.parse(json); }
  catch { throw new OpenApiDesignError('File is not valid JSON. Export an OpenAPI JSON document.'); }
  if (!bounded(value)) throw new OpenApiDesignError('File exceeds the supported JSON structure limits.');
  const document = object(value);
  const paths = object(document?.paths);
  if (!document || typeof document.openapi !== 'string' || !/^3\.[01]\.\d+$/.test(document.openapi) || !paths) {
    throw new OpenApiDesignError('Choose an OpenAPI 3.0 or 3.1 JSON document with a paths object.');
  }
  // 3.1's document dialect changes how schema keywords are interpreted. A
  // custom meta-schema cannot safely be assumed to have plain scalar semantics.
  // Never resolve dialect URLs. OAS 3.0 has no jsonSchemaDialect field.
  if (owns(document, 'jsonSchemaDialect') && (!document.openapi.startsWith('3.1.')
      || !DIALECTS_31.some(dialect => dialect === document.jsonSchemaDialect))) {
    throw new OpenApiDesignError('Unsupported OpenAPI JSON Schema dialect. Use OpenAPI 3.1 base or JSON Schema draft 2020-12, or omit the dialect.');
  }
  const results: OperationDesign[] = [];
  const add = (result: OperationDesign) => {
    if (results.length >= MAX_OPERATIONS) throw new OpenApiDesignError('Document exceeds the 200-operation preview limit.');
    results.push(result);
  };

  const templateCounts = new Map<string, number>();
  for (const path of Object.keys(paths)) {
    if (pathVariables(path) !== null) {
      const key = path.replace(/\{[^{}]+\}/g, '{}');
      templateCounts.set(key, (templateCounts.get(key) ?? 0) + 1);
    }
  }
  for (const [path, rawPathItem] of Object.entries(paths)) {
    if (path.startsWith('x-')) continue;
    const pathItem = object(rawPathItem);
    if (!pathItem || owns(pathItem, '$ref')) {
      add({ id: results.length + 1, method: null, name: null, issues: [ISSUE.pathRef], bindings: [] });
      continue;
    }
    const variables = pathVariables(path);
    for (const method of METHODS) {
      if (!owns(pathItem, method)) continue;
      const result = projectOperation(results.length + 1, method, pathItem, object(pathItem[method]), variables, document);
      if (variables !== null && (templateCounts.get(path.replace(/\{[^{}]+\}/g, '{}')) ?? 0) > 1) {
        result.issues.push(ISSUE.pathConflict);
        result.bindings = [];
        delete result.tool;
      }
      add(result);
    }
  }

  const counts = new Map<string, number>();
  for (const row of results) if (row.name) {
    const key = row.name.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const row of results) if (row.name && (counts.get(row.name.toLowerCase()) ?? 0) > 1) {
    row.issues.push(ISSUE.duplicate);
    row.bindings = [];
    delete row.tool;
  }
  return results;
};
