import { describe, expect, it } from 'vitest';
import { MAX_OPENAPI_BYTES, parseOpenApiToolDesign } from './openapiToolDesign';

const parameter = (name: string, type = 'string', location = 'query', required = false) => ({
  name, in: location, required, schema: { type },
});
const operation = (operationId: string, parameters: unknown[] = []) => ({
  operationId, parameters, responses: { '200': { description: 'OK' } },
});
const doc = (paths: Record<string, unknown>, version = '3.1.0', extra = {}) => ({
  openapi: version, info: { title: 'Private API', version: '1' }, paths, ...extra,
});
const inspect = (paths: Record<string, unknown>, version = '3.1.0', extra = {}) =>
  parseOpenApiToolDesign(JSON.stringify(doc(paths, version, extra)));

describe('offline OpenAPI tool design', () => {
  it.each(['3.0.4', '3.1.1'])('projects a simple GET in %s with inherited/overridden parameters and explicit bindings', (version) => {
    const rows = inspect({
      '/books/{bookId}': {
        parameters: [parameter('bookId', 'string', 'path', true), parameter('page', 'string')],
        get: operation('get_book', [parameter('page', 'integer', 'query', true), parameter('published', 'boolean')]),
      },
    }, version);
    expect(rows).toHaveLength(1);
    expect(rows[0].issues).toEqual([]);
    expect(rows[0].bindings).toEqual([
      { name: 'bookId', type: 'string', location: 'path', required: true },
      { name: 'page', type: 'integer', location: 'query', required: true },
      { name: 'published', type: 'boolean', location: 'query', required: false },
    ]);
    expect(rows[0].tool).toEqual({
      name: 'get_book',
      inputSchema: { type: 'object', properties: { bookId: { type: 'string' }, page: { type: 'integer' }, published: { type: 'boolean' } },
        required: ['bookId', 'page'], additionalProperties: false },
    });
  });

  it('does not expose descriptions, examples, defaults, URLs, credentials or response payloads', () => {
    const rows = inspect({ '/internal-path-secret': {
      get: {
        ...operation('list_books', [{
          ...parameter('region'),
          description: '<img src="https://attacker.invalid/secret">',
          schema: { type: 'string', default: 'secret-default', example: 'secret-example', description: 'secret-description' },
        }]),
        description: 'secret-operation',
        servers: [{ url: 'https://private-server.invalid' }],
        responses: { '200': { content: { 'application/json': { example: 'secret-response' } } } },
        security: [],
      },
    } }, '3.1.0', {
      servers: [{ url: 'https://private-root.invalid' }],
      security: [{ 'secret-scheme': [] }],
      components: { securitySchemes: { 'secret-scheme': { description: 'secret-value' } } },
    });
    expect(rows[0].tool?.name).toBe('list_books');
    expect(JSON.stringify(rows)).not.toMatch(/secret|https?:|<img|internal-path|private-server|private-root/);
  });

  it.each([
    [{ get: operation('lookup', [{ $ref: 'https://attacker.invalid/parameter' }]) }, 'inline arrays'],
    [{ get: operation('lookup', [{ ...parameter('key'), name: 'apiKey' }]) }, 'credential-like'],
    [{ get: operation('lookup', [parameter('Authorization', 'string', 'header')]) }, 'credential-like'],
    [{ get: operation('lookup', [parameter('locale', 'string', 'cookie')]) }, 'header and cookie'],
    [{ get: operation('lookup', [{ ...parameter('page'), schema: { type: 'integer', minimum: 1 } }]) }, 'validation constraints'],
    [{ get: operation('lookup', [{ ...parameter('page'), schema: { $ref: '#/components/schemas/Page' } }]) }, 'inline scalar'],
    [{ get: operation('lookup', [{ ...parameter('page'), schema: { type: ['string', 'null'] } }]) }, 'nullable'],
    [{ get: operation('lookup', [{ ...parameter('page'), schema: { type: 'string', nullable: true } }]) }, 'nullable'],
    [{ get: operation('lookup', [{ ...parameter('page'), style: 'deepObject' }]) }, 'serialization'],
    [{ get: operation('lookup', [{ ...parameter('page'), content: {} }]) }, 'serialization'],
    [{ get: { ...operation('lookup'), requestBody: {} } }, 'request body'],
    [{ get: { ...operation('lookup'), security: [{ bearerAuth: [] }] } }, 'security requirements'],
    [{ post: operation('lookup') }, 'Only GET'],
    [{ get: operation('ghp_secretTokenXYZ') }, 'unsafe'],
    [{ get: operation('constructor') }, 'unsafe'],
    [{ get: operation('lookup', [parameter('prototype')]) }, 'unsafe'],
    [{ get: operation('lookup', [parameter('x'), parameter('x')]) }, 'unique names'],
    [{ get: operation('lookup', [parameter('id', 'string', 'path', false)]) }, 'not required'],
    [{ get: operation('lookup', [parameter('id', 'string', 'path', true)]) }, 'path template'],
    [{ get: operation('lookup', [parameter('id'), parameter('ID')]) }, 'collide'],
    [{ $ref: 'https://attacker.invalid/path', get: operation('lookup') }, 'references are never followed'],
  ])('does not silently widen unsupported operations %#', (pathItem, reason) => {
    const rows = inspect({ '/books': pathItem });
    expect(rows).toHaveLength(1);
    expect(rows[0].tool).toBeUndefined();
    expect(rows[0].bindings).toEqual([]);
    expect(rows[0].issues.join(' ')).toContain(reason);
    expect(JSON.stringify(rows)).not.toMatch(/https?:|ghp_secretTokenXYZ/);
  });

  it.each([
    'AKIA' + 'A'.repeat(16),
    'AIza' + 'A'.repeat(35),
    'hf_' + 'A'.repeat(20),
    'glpat-' + 'A'.repeat(20),
    'npm_' + 'A'.repeat(20),
    'ghp_' + 'A'.repeat(20),
    'sk_live_' + 'A'.repeat(16),
    'eyJabc.def.ghi',
  ])('never echoes known synthetic credential-shaped identifiers %#', marker => {
    for (const identifier of [marker, `read_${marker}_suffix`]) {
      const rows = inspect({
        '/x': { get: operation(identifier) },
        '/y': { get: operation('read_y', [parameter(identifier)]) },
      });
      expect(rows.every(row => !row.tool && row.bindings.length === 0)).toBe(true);
      expect(rows[0].name).toBeNull();
      expect(JSON.stringify(rows)).not.toContain(marker);
    }
  });

  it('allows only understood explicit OAS 3.1 JSON Schema dialects without fetching metadata', () => {
    const paths = { '/x': { get: operation('read_x') } };
    expect(inspect(paths, '3.1.1')[0].tool).toBeDefined();
    for (const jsonSchemaDialect of ['https://spec.openapis.org/oas/3.1/dialect/base', 'https://json-schema.org/draft/2020-12/schema']) {
      expect(inspect(paths, '3.1.1', { jsonSchemaDialect })[0].tool).toBeDefined();
    }
    for (const jsonSchemaDialect of ['https://private-dialect.invalid/secret-token', '', null, {}, 123]) {
      expect(() => inspect(paths, '3.1.1', { jsonSchemaDialect })).toThrow('Unsupported OpenAPI JSON Schema dialect');
    }
    expect(() => inspect(paths, '3.0.4', { jsonSchemaDialect: 'https://spec.openapis.org/oas/3.1/dialect/base' }))
      .toThrow('Unsupported OpenAPI JSON Schema dialect');
  });

  it('flags inherited security unless the operation explicitly clears it, and ambiguous identical path templates', () => {
    expect(inspect({ '/x': { get: operation('read_x') } }, '3.0.1', { security: [{ bearerAuth: [] }] })[0].tool).toBeUndefined();
    expect(inspect({ '/x': { get: { ...operation('read_x'), security: [] } } }, '3.0.1', { security: [{ bearerAuth: [] }] })[0].tool).toBeDefined();
    const rows = inspect({
      '/x/{id}': { get: operation('get_one', [parameter('id', 'string', 'path', true)]) },
      '/x/{name}': { get: operation('get_named', [parameter('name', 'string', 'path', true)]) },
    });
    expect(rows.every(row => !row.tool && row.issues.join(' ').includes('same template'))).toBe(true);
  });

  it('rejects duplicate names even across different operation methods and rejects missing path input', () => {
    const rows = inspect({
      '/x': { get: operation('read_x'), post: operation('READ_X') },
      '/y/{needed}': { get: operation('read_y') },
      '/z/{id}': { get: operation('read_z', [parameter('id', 'string', 'path', true), parameter('id')]) },
    });
    expect(rows.every(row => !row.tool)).toBe(true);
    expect(rows[0].issues.join(' ')).toContain('conflicts');
    expect(rows[1].issues.join(' ')).toContain('conflicts');
    expect(rows[2].issues.join(' ')).toContain('path template');
    expect(rows[3].issues.join(' ')).toContain('collide');
  });

  it('has bounded input, structure and operation counts and fixed errors', () => {
    expect(() => parseOpenApiToolDesign('{secret-raw')).toThrow('not valid JSON');
    expect(() => parseOpenApiToolDesign('é'.repeat(MAX_OPENAPI_BYTES / 2 + 1))).toThrow('1 MiB');
    expect(() => parseOpenApiToolDesign('['.repeat(1_000) + '0' + ']'.repeat(1_000))).toThrow('structure limits');
    expect(() => parseOpenApiToolDesign(JSON.stringify(Array(513).fill('secret')))).toThrow('structure limits');
    expect(() => inspect({}, '3.2.0')).toThrow('3.0 or 3.1');
    expect(() => inspect(Object.fromEntries(Array.from({ length: 201 }, (_, index) => [
      `/p${index}`, { get: operation(`read_${index}`) },
    ])))).toThrow('200-operation');
    expect(inspect({ '/x': { get: operation('read_x', Array.from({ length: 51 }, (_, index) => parameter(`field${index}`))) } })[0].tool).toBeUndefined();
  });
});
