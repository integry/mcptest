import { StreamableHTTPClientTransport, type SubscriptionFilter } from '@modelcontextprotocol/client';
import { createNegotiatingMcpClient, getProtocolDetails } from '../../src/utils/mcpClient';

const SUBSCRIPTION_ID = 'io.modelcontextprotocol/subscriptionId';

interface ObservationOptions {
  closeLocally?: boolean;
  beforeDisconnect?: () => Promise<unknown>;
}

/** Harness for the shipped client factory, not a feature exposed in the Playground UI. */
export async function observeModernSubscription(endpoint: string, filter: SubscriptionFilter, options: ObservationOptions = {}) {
  const client = createNegotiatingMcpClient('mcptest-subscription-fixture');
  const events: { method: string; subscriptionId: unknown; uri?: string }[] = [];
  client.setNotificationHandler('notifications/resources/list_changed', note => {
    events.push({ method: note.method, subscriptionId: note.params?._meta?.[SUBSCRIPTION_ID] });
  });
  client.setNotificationHandler('notifications/resources/updated', note => {
    events.push({ method: note.method, subscriptionId: note.params?._meta?.[SUBSCRIPTION_ID], uri: note.params.uri });
  });
  client.setNotificationHandler('notifications/prompts/list_changed', note => {
    events.push({ method: note.method, subscriptionId: note.params?._meta?.[SUBSCRIPTION_ID] });
  });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(endpoint)), { timeout: 6_000 });
    // Bound acknowledgment only; an abort deadline could itself close the HTTP stream.
    const handle = await client.listen(filter, { timeout: 6_000 });
    if (options.closeLocally) await handle.close();
    const endedBy = await handle.closed;
    // Inspect the fixture's response before full client teardown could close it.
    await options.beforeDisconnect?.();
    return { protocol: getProtocolDetails(client), honored: handle.honoredFilter, events, endedBy };
  } finally {
    await client.close();
  }
}
