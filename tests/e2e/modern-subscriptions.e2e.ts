import type { Page } from '@playwright/test';
import { resolve } from 'node:path';
import { build } from 'vite';
import { expect, test } from './fixtures';
import { RESOURCE_URI, startModernSubscriptionsFixture, VERSION } from './modern-subscriptions-fixture.mjs';

let browserBundle: string;

test.beforeAll(async () => {
  // Package resolution here is Vite's normal browser resolution, not Node's
  // SDK shims running behind Playwright. The bundle is never emitted to dist.
  const result = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: { entry: resolve(__dirname, 'modern-subscriptions-client.ts'), formats: ['es'] },
      rolldownOptions: { output: { codeSplitting: false } },
    },
  });
  const outputs = Array.isArray(result) ? result : [result];
  const chunks = outputs.flatMap(output => ('output' in output ? output.output : []));
  const module = chunks.find(chunk => chunk.type === 'chunk');
  if (module?.type !== 'chunk') throw new Error('Subscription fixture browser bundle was not built');
  browserBundle = module.code;
});

interface BrowserFixture {
  waitForFixtureDisconnect: () => Promise<void>;
}

async function openHarness(page: Page, fixture: Awaited<ReturnType<typeof startModernSubscriptionsFixture>>) {
  const { origin } = fixture;
  await page.exposeFunction('waitForFixtureDisconnect', async () => { await fixture.waitForStreamClose(); });
  const harnessUrl = origin + '/modern-subscriptions-client.js';
  await page.route(origin + '/', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>MCP subscription fixture</title>' }));
  await page.route(harnessUrl, route => route.fulfill({ contentType: 'text/javascript', body: browserBundle }));
  await page.goto(origin + '/');
  return harnessUrl;
}

test('pinned app client receives opt-in correlated modern notifications in Chromium', async ({ page, externalRequests }) => {
  const fixture = await startModernSubscriptionsFixture();
  try {
    const harnessUrl = await openHarness(page, fixture);
    const honored = { resourcesListChanged: true, resourceSubscriptions: [RESOURCE_URI] };
    const filter = { ...honored, promptsListChanged: true };
    const result = await page.evaluate(async ({ harnessUrl, endpoint, filter }) => {
      const { observeModernSubscription } = await import(harnessUrl);
      return observeModernSubscription(endpoint, filter, {
        beforeDisconnect: () => (globalThis as unknown as BrowserFixture).waitForFixtureDisconnect(),
      });
    }, { harnessUrl, endpoint: fixture.endpoint, filter });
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
    expect(await fixture.waitForStreamClose()).toEqual({ id, graceful: true });
    expect(externalRequests).toEqual([]);
  } finally { await fixture.stop(); }
});

test('closing a subscription in Chromium closes the HTTP response stream', async ({ page, externalRequests }) => {
  const fixture = await startModernSubscriptionsFixture({ hold: true });
  try {
    const harnessUrl = await openHarness(page, fixture);
    const result = await page.evaluate(async ({ harnessUrl, endpoint }) => {
      const { observeModernSubscription } = await import(harnessUrl);
      return observeModernSubscription(endpoint, { resourcesListChanged: true }, {
        closeLocally: true,
        beforeDisconnect: () => (globalThis as unknown as BrowserFixture).waitForFixtureDisconnect(),
      });
    }, { harnessUrl, endpoint: fixture.endpoint });
    expect(result).toMatchObject({ honored: { resourcesListChanged: true }, endedBy: 'local' });
    expect(await fixture.waitForStreamClose()).toEqual({ id: fixture.calls[1].id, graceful: false });
    expect(externalRequests).toEqual([]);
  } finally { await fixture.stop(); }
});
