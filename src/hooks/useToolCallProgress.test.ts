import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Client } from '@modelcontextprotocol/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { useToolCallProgress } from './useToolCallProgress';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

const mount = (initialClient: Client) => {
  let hook!: ReturnType<typeof useToolCallProgress>;
  const Probe = ({ client, connected }: { client: Client; connected: boolean }) => {
    hook = useToolCallProgress(client, connected);
    return null;
  };
  root = createRoot(document.createElement('div'));
  const render = (client = initialClient, connected = true) => act(() => root!.render(React.createElement(Probe, { client, connected })));
  render();
  return { render, get hook() { return hook; } };
};

describe('tool request progress', () => {
  it('keeps only the latest bounded progress, without inventing a total or completion', () => {
    const view = mount({} as Client);
    let call!: NonNullable<ReturnType<typeof view.hook.begin>>;
    act(() => { call = view.hook.begin('fixture')!; });
    expect(view.hook.startedAt).toEqual(expect.any(Number));
    expect(view.hook.begin('duplicate')).toBeUndefined();
    act(() => call.report({ progress: 1, total: 3, message: 'Step 1' }));
    expect(view.hook.progress).toEqual({ toolName: 'fixture', progress: 1, total: 3, message: 'Step 1' });
    act(() => call.report({ progress: 2, message: 'x'.repeat(1000) }));
    expect(view.hook.progress).toMatchObject({ progress: 2, total: undefined, message: 'x'.repeat(200) });
    act(() => call.report({ progress: Number.NaN, total: 3 }));
    expect(view.hook.progress?.progress).toBe(2);
    act(() => call.report({ progress: 2, message: 'Bearer fixture-secret-only' }));
    expect(view.hook.progress?.message).not.toContain('fixture-secret-only');
    act(() => call.report({ progress: 3, total: 3 }));
    expect(call.isCurrent()).toBe(true);
    act(() => { expect(call.finish()).toBe(true); });
    expect(view.hook.progress).toBeUndefined();
    expect(view.hook.startedAt).toBeUndefined();
    act(() => call.report({ progress: 4 }));
    expect(view.hook.progress).toBeUndefined();
  });

  it('fences old notifications and completion across disconnect, reconnection and unmount', () => {
    const first = {} as Client;
    const second = {} as Client;
    const view = mount(first);
    const staleBegin = view.hook.begin;
    let old!: NonNullable<ReturnType<typeof staleBegin>>;
    act(() => { old = staleBegin('old')!; });
    act(() => old.report({ progress: 1 }));
    view.render(first, false);
    expect(view.hook.progress).toBeUndefined();
    expect(view.hook.startedAt).toBeUndefined();
    expect(view.hook.begin('unconnected')).toBeUndefined();
    view.render(second);
    expect(staleBegin('stale callback')).toBeUndefined();
    let next!: NonNullable<ReturnType<typeof view.hook.begin>>;
    act(() => { next = view.hook.begin('replacement')!; });
    act(() => next.report({ progress: 5, total: 10 }));
    act(() => old.report({ progress: 99 }));
    expect(old.finish()).toBe(false);
    expect(view.hook.progress).toMatchObject({ toolName: 'replacement', progress: 5, total: 10 });
    act(() => root!.unmount());
    root = undefined;
    expect(next.isCurrent()).toBe(false);
    expect(next.finish()).toBe(false);
  });
});
