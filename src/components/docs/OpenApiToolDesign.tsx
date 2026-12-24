import React, { useEffect, useRef, useState } from 'react';
import type { OperationDesign } from '../../utils/openapiToolDesign';

const SAMPLE = {
  openapi: '3.1.0',
  info: { title: 'Example library API', version: '1' },
  paths: {
    '/books/{bookId}': {
      get: {
        operationId: 'get_book',
        parameters: [{ name: 'bookId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'OK' } },
      },
    },
    '/books': {
      get: {
        operationId: 'list_books',
        parameters: [{ name: 'page', in: 'query', schema: { type: 'integer' } }],
        responses: { '200': { description: 'OK' } },
      },
      post: { operationId: 'create_book', responses: { '201': { description: 'Created' } } },
    },
  },
};

const OpenApiToolDesign = () => {
  const inputRef = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<OperationDesign[]>();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [error, setError] = useState('');
  useEffect(() => {
    setMounted(true);
    return () => { generation.current += 1; };
  }, []);

  const clear = () => {
    generation.current += 1;
    setRows(undefined);
    setSelected(new Set());
    setError('');
    setLoading(false);
  };

  const inspect = async (input: File | 'example') => {
    clear();
    const attempt = generation.current;
    setLoading(true);
    let module: typeof import('../../utils/openapiToolDesign') | undefined;
    try {
      module = await import('../../utils/openapiToolDesign');
      if (input !== 'example' && input.size > module.MAX_OPENAPI_BYTES) {
        throw new module.OpenApiDesignError('OpenAPI file exceeds 1 MiB.');
      }
      const json = input === 'example' ? JSON.stringify(SAMPLE) : await input.text();
      if (attempt !== generation.current) return;
      const parsed = module.parseOpenApiToolDesign(json);
      setRows(parsed);
    } catch (failure) {
      if (attempt === generation.current) {
        // Only fixed parser errors are safe to display. File-read/browser errors
        // may include filenames, or other information from the local machine.
        if (module && failure instanceof module.OpenApiDesignError) {
          setError(failure.message);
        } else {
          setError('Could not read the file. Choose a valid OpenAPI JSON file and try again.');
        }
      }
    } finally {
      if (attempt === generation.current) setLoading(false);
    }
  };

  const toggle = (id: number, checked: boolean) => {
    setSelected(previous => {
      const next = new Set(previous);
      if (checked) next.add(id); else next.delete(id);
      return next;
    });
  };

  const eligible = rows?.filter(row => row.tool).length ?? 0;
  const tools = rows?.flatMap(row => selected.has(row.id) && row.tool ? [row.tool] : []) ?? [];

  return (
    <section className="p-3" aria-label="OpenAPI tool design preview">
      <p>Inspect a local JSON file (OpenAPI 3.0 or 3.1, up to 1 MiB), then choose the simple GET operations you want to design as tools.</p>
      <p className="text-muted">Nothing is uploaded or called. Only safe-format operation and parameter identifiers, scalar types, required flags and binding locations are shown. Do not put secret values in identifiers.</p>
      <div className="mb-3">
        <label htmlFor="openapi-design-file" className="form-label">OpenAPI JSON file</label>
        <input ref={inputRef} id="openapi-design-file" type="file" accept=".json,application/json"
          className="form-control" disabled={!mounted} onChange={event => {
            const file = event.target.files?.[0];
            if (file) void inspect(file); else clear();
          }} />
      </div>
      <div className="d-flex flex-wrap gap-2">
        <button type="button" className="btn btn-outline-primary" disabled={!mounted}
          onClick={() => { if (inputRef.current) inputRef.current.value = ''; void inspect('example'); }}>Load an example</button>
        <button type="button" className="btn btn-outline-secondary" disabled={!mounted}
          onClick={() => { if (inputRef.current) inputRef.current.value = ''; clear(); }}>Clear</button>
      </div>
      {error && <p className="mt-3" role="alert">{error}</p>}
      <p className="mt-3" role="status">{loading ? 'Reading the file locally…' : rows
        ? `${rows.length} operation or unresolved path entries; ${eligible} eligible for preview. ${tools.length} selected.` : ''}</p>
      {rows && <>
        {!rows.length ? <p>No path operations were found. Webhooks and other operation sources are not included.</p> :
          <fieldset>
            <legend>Choose operations</legend>
            <ul className="list-unstyled">
              {rows.map(row => <li key={row.id} className="border rounded p-2 mb-2" style={{ overflowWrap: 'anywhere' }}>
                {row.tool ? <>
                  <div className="form-check">
                    <input type="checkbox" className="form-check-input" id={`openapi-op-${row.id}`}
                      checked={selected.has(row.id)} onChange={event => toggle(row.id, event.target.checked)} />
                    <label className="form-check-label" htmlFor={`openapi-op-${row.id}`}>
                      {row.name} ({row.method?.toUpperCase()})
                    </label>
                  </div>
                  {row.bindings.length ? <ul>
                    {row.bindings.map(binding => <li key={binding.name}>
                      <code>{binding.name}</code>: {binding.type}, {binding.location}, {binding.required ? 'required' : 'optional'}
                    </li>)}
                  </ul> : <p className="mb-0">No input parameters.</p>}
                </> : <>
                  <strong>{row.name ?? `Entry ${row.id}`}{row.method ? ` (${row.method.toUpperCase()})` : ''}: not included</strong>
                  <ul className="mb-0">{row.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
                </>}
              </li>)}
            </ul>
          </fieldset>}
        {tools.length > 0 && <section aria-label="Selected candidate tool definitions">
          <h2>Selected candidate tool definitions</h2>
          <p>These are input-contract drafts, not an executable server or a real tools/list result. Review descriptions, authorization, HTTP binding and responses before implementing.</p>
          <pre className="border rounded p-2" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><code>
            {JSON.stringify({ tools }, null, 2)}
          </code></pre>
        </section>}
      </>}
    </section>
  );
};

export default OpenApiToolDesign;
