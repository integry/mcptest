import { createServer } from 'node:http';

export const VERSION = '2026-07-28';
export const RESOURCE_URI = 'mock://catalog/notes';
const RESOURCE = { uri: RESOURCE_URI, name: 'notes', mimeType: 'text/plain' };
const RESOURCE_TEXT = 'Synthetic notes after the scripted update.';
const SUBSCRIPTION_ID = 'io.modelcontextprotocol/subscriptionId';
const SERVER_INFO = { 'io.modelcontextprotocol/serverInfo': { name: 'subscription-fixture', version: '1.0.0' } };

// Test-only endpoint. The fixture script is fixed; no tools, external services,
// credentials, timers, or commands are used to produce the change notifications.
// https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/subscriptions
// https://modelcontextprotocol.io/specification/2026-07-28/server/resources
export async function startModernSubscriptionsFixture({ hold = false } = {}) {
  const calls = [];
  let signalClosed;
  const streamClosed = new Promise(resolve => { signalClosed = resolve; });

  const server = createServer(async (req, res) => {
    if (req.url !== '/mcp' || req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' }).end();
      return;
    }
    let message;
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      message = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      res.writeHead(400).end();
      return;
    }
    const { id, method, params } = message;
    calls.push({
      id, method, filter: params?.notifications,
      methodHeader: req.headers['mcp-method'], versionHeader: req.headers['mcp-protocol-version'],
      version: params?._meta?.['io.modelcontextprotocol/protocolVersion'],
    });

    const json = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    const complete = result => json(200, {
      jsonrpc: '2.0', id, result: { ...result, resultType: 'complete', ttlMs: 0, cacheScope: 'private', _meta: SERVER_INFO },
    });
    if (method === 'server/discover') {
      complete({ supportedVersions: [VERSION], capabilities: { resources: { listChanged: true, subscribe: true } } });
      return;
    }
    // A server advertising resources must provide the server's resource list;
    // these read-only replies expose the fixed snapshot associated with the scripted events.
    if (method === 'resources/list') {
      complete({ resources: [RESOURCE] });
      return;
    }
    if (method === 'resources/templates/list') {
      complete({ resourceTemplates: [] });
      return;
    }
    if (method === 'resources/read') {
      if (params?.uri === RESOURCE_URI) {
        complete({ contents: [{ uri: RESOURCE_URI, mimeType: RESOURCE.mimeType, text: RESOURCE_TEXT }] });
      } else {
        json(200, { jsonrpc: '2.0', id, error: { code: -32602, message: 'No such resource in fixture', data: { uri: params?.uri } } });
      }
      return;
    }
    if (id === undefined) {
      // The pinned SDK may also send a cancellation notification on HTTP.
      // We observe closure of the actual response stream, not this POST.
      res.writeHead(202).end();
      return;
    }
    if (method !== 'subscriptions/listen') {
      json(404, { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found in fixture' } });
      return;
    }

    const requested = params?.notifications ?? {};
    const notifications = {
      ...(requested.resourcesListChanged === true ? { resourcesListChanged: true } : {}),
      ...(requested.resourceSubscriptions?.includes(RESOURCE_URI) ? { resourceSubscriptions: [RESOURCE_URI] } : {}),
    };
    const meta = { [SUBSCRIPTION_ID]: id };
    const frame = value => 'data: ' + JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n\n';
    const notify = (event, data = {}) => frame({ method: event, params: { ...data, _meta: meta } });
    res.on('close', () => signalClosed({ id, graceful: res.writableFinished }));
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    res.write(notify('notifications/subscriptions/acknowledged', { notifications }));
    if (notifications.resourcesListChanged) res.write(notify('notifications/resources/list_changed'));
    if (notifications.resourceSubscriptions) res.write(notify('notifications/resources/updated', { uri: RESOURCE_URI }));
    if (!hold) res.end(frame({ id, result: { resultType: 'complete', _meta: { ...SERVER_INFO, ...meta } } }));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const waitForStreamClose = async (timeoutMs = 4_000) => {
    let timer;
    try {
      return await Promise.race([
        streamClosed,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Fixture HTTP stream did not close')), timeoutMs);
        }),
      ]);
    } finally { clearTimeout(timer); }
  };
  return {
    origin, endpoint: origin + '/mcp', calls, waitForStreamClose,
    stop: () => new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    }),
  };
}
