// @vitest-environment node
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { expect, it, vi } from 'vitest';
import { createNegotiatingMcpClient } from '../../src/utils/mcpClient';
import { observeModernSubscription } from './modern-subscriptions-client';
import { RESOURCE_URI, startModernSubscriptionsFixture, VERSION } from './modern-subscriptions-fixture.mjs';

it('sends the acknowledgment, selected notifications and graceful completion in wire order', async () => {
  const fixture = await startModernSubscriptionsFixture();
  try {
    const id = 'fixture-wire-order';
    const honored = { resourcesListChanged: true, resourceSubscriptions: [RESOURCE_URI] };
    const response = await fetch(fixture.endpoint, {
      method: 'POST',
      headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json', 'MCP-Protocol-Version': VERSION, 'Mcp-Method': 'subscriptions/listen' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method: 'subscriptions/listen', params: {
        notifications: { ...honored, promptsListChanged: true },
        _meta: { 'io.modelcontextprotocol/protocolVersion': VERSION, 'io.modelcontextprotocol/clientCapabilities': {} },
      } }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/event-stream');
    const messages = (await response.text()).trim().split('\n\n').map(frame => JSON.parse(frame.slice('data: '.length)));
    const meta = { 'io.modelcontextprotocol/subscriptionId': id };
    expect(messages).toMatchObject([
      { method: 'notifications/subscriptions/acknowledged', params: { notifications: honored, _meta: meta } },
      { method: 'notifications/resources/list_changed', params: { _meta: meta } },
      { method: 'notifications/resources/updated', params: { uri: RESOURCE_URI, _meta: meta } },
      { id, result: { resultType: 'complete', _meta: meta } },
    ]);
    expect(messages[0].params.notifications).toEqual(honored);
    expect(await fixture.waitForStreamClose()).toEqual({ id, graceful: true });
  } finally { await fixture.stop(); }
});

it('delivers both change notifications through the headless client, without implying optional prompt support', async () => {
  const fixture = await startModernSubscriptionsFixture();
  try {
    const honored = { resourcesListChanged: true, resourceSubscriptions: [RESOURCE_URI] };
    const filter = { ...honored, promptsListChanged: true };
    const result = await observeModernSubscription(fixture.endpoint, filter);
    expect(fixture.calls.map(call => call.method)).toEqual(['server/discover', 'subscriptions/listen']);
    const { id } = fixture.calls[1];
    expect(fixture.calls[1]).toMatchObject({ filter, methodHeader: 'subscriptions/listen', versionHeader: VERSION, version: VERSION });
    expect(result).toEqual({
      protocol: { era: 'modern', version: VERSION }, honored, endedBy: 'graceful',
      events: [
        { method: 'notifications/resources/list_changed', subscriptionId: id },
        { method: 'notifications/resources/updated', subscriptionId: id, uri: RESOURCE_URI },
      ],
    });
  } finally { await fixture.stop(); }
});

it('serves the advertised synthetic resource list and read via the pinned app client', async () => {
  const fixture = await startModernSubscriptionsFixture();
  const client = createNegotiatingMcpClient('mcptest-resource-fixture');
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(fixture.endpoint)));
    const noCache = { ttlMs: 0, cacheScope: 'private' };
    expect(await client.listResources()).toMatchObject({
      ...noCache, resources: [{ uri: RESOURCE_URI, name: 'notes', mimeType: 'text/plain' }],
    });
    expect(await client.listResourceTemplates()).toMatchObject({ ...noCache, resourceTemplates: [] });
    expect(await client.readResource({ uri: RESOURCE_URI })).toMatchObject({
      ...noCache, contents: [{ uri: RESOURCE_URI, mimeType: 'text/plain', text: 'Synthetic notes after the scripted update.' }],
    });
    const missing = 'mock://catalog/missing';
    await expect(client.readResource({ uri: missing })).rejects.toMatchObject({ code: -32602, data: { uri: missing } });
  } finally {
    await client.close();
    await fixture.stop();
  }
});

it('acknowledges an unsupported-only filter without reporting failure', async () => {
  const fixture = await startModernSubscriptionsFixture();
  try {
    const result = await observeModernSubscription(fixture.endpoint, { promptsListChanged: true });
    expect(result.honored).toEqual({});
    expect(result).toMatchObject({ events: [], endedBy: 'graceful' });
  } finally { await fixture.stop(); }
});

it('closing the client subscription really closes the response stream', async () => {
  const fixture = await startModernSubscriptionsFixture({ hold: true });
  try {
    const result = await observeModernSubscription(fixture.endpoint, { resourcesListChanged: true }, {
      closeLocally: true,
      beforeDisconnect: async () => {
        expect(await fixture.waitForStreamClose()).toEqual({ id: fixture.calls[1].id, graceful: false });
      },
    });
    expect(result).toMatchObject({ honored: { resourcesListChanged: true }, endedBy: 'local' });
  } finally { await fixture.stop(); }
});


it('does not count full client teardown as successful closure of a subscription handle', async () => {
  const fixture = await startModernSubscriptionsFixture({ hold: true });
  const listen = Client.prototype.listen;
  const spy = vi.spyOn(Client.prototype, 'listen').mockImplementation(async function (...args) {
    const handle = await listen.apply(this, args);
    // Simulate a handle whose local bookkeeping finishes without aborting HTTP.
    return { ...handle, close: async () => {}, closed: Promise.resolve('local') };
  });
  try {
    await expect(observeModernSubscription(fixture.endpoint, { resourcesListChanged: true }, {
      closeLocally: true,
      beforeDisconnect: () => fixture.waitForStreamClose(100),
    })).rejects.toThrow('Fixture HTTP stream did not close');
    expect(await fixture.waitForStreamClose()).toEqual({ id: fixture.calls[1].id, graceful: false });
  } finally {
    spy.mockRestore();
    await fixture.stop();
  }
});
