// @vitest-environment node
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runPlanValidation } from './validatePlan';
import { generateDeterministicTestPlan, serializeDeterministicTestPlan } from '../utils/deterministicTests';

const marker = 'private-fixture-marker-173';
const endpoint = `https://${marker}.invalid/mcp`;
const makePlan = () => generateDeterministicTestPlan([
  { name: 'lookup', annotations: { readOnlyHint: true }, inputSchema: { type: 'object' } },
  { name: 'delete_item', annotations: { readOnlyHint: false }, inputSchema: { type: 'object' } },
], endpoint);

let dir: string;
let stdout: string, stderr: string;
const save = async (data: string | Buffer) => {
  const path = join(dir, `${marker}.json`);
  await writeFile(path, data);
  return path;
};

describe('offline plan validation', () => {
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'mcptest-plan-check-'));
    stdout = ''; stderr = '';
    vi.spyOn(process.stdout, 'write').mockImplementation(chunk => { stdout += String(chunk); return true; });
    vi.spyOn(process.stderr, 'write').mockImplementation(chunk => { stderr += String(chunk); return true; });
    vi.stubGlobal('fetch', vi.fn(() => { throw Error('Must not contact an endpoint or resolve a schema'); }));
  });
  afterEach(async () => {
    try { expect(globalThis.fetch).not.toHaveBeenCalled(); } finally {
      vi.unstubAllGlobals(); vi.restoreAllMocks(); await rm(dir, { recursive: true, force: true });
    }
  });

  it('previews real Playground exports without exposing data or claiming a passed case', async () => {
    const plan = makePlan();
    plan.name = marker;
    plan.tools.forEach(tool => {
      tool.cases = tool.cases.slice(0, 1);
      tool.cases[0].selected = true;
      tool.cases[0].name = marker;
    });
    plan.tools[0].outputSchema = { $ref: endpoint };
    plan.tools[0].cases[0].arguments = { text: marker };
    plan.tools[1].cases[0].arguments = { ids: ['[REDACTED]'] };
    // Persisted flags are not sufficient to clear a write-like name.
    plan.tools[1].safety = { writeCapable: false, destructive: false, reasons: [] };
    expect(await runPlanValidation(['validate', await save(serializeDeterministicTestPlan(plan))])).toBe(0);
    expect(stdout).toContain('Tools: 2. Cases: 2; selected: 2.');
    expect(stdout).toContain('write risk: 1; with redacted arguments or assertions: 1');
    expect(stdout).toContain('no cases ran');
    expect(stdout).not.toContain('delete_item');
    expect(stdout).not.toContain(marker);
    expect(stderr).toBe('');
  });

  it.each([
    ['normal', ['scripts/mcptest.ts']],
    ['preserved leading separator', ['--script', 'scripts/mcptest.ts', '--']],
    ['multiple leading separators', ['--script', 'scripts/mcptest.ts', '--', '--']],
  ] as const)('validates the documented example in %s mode with network access blocked', async (_label, scriptArgs) => {
    const guard = join(dir, 'offline.cjs');
    await writeFile(guard, `
      const deny = () => { process.stderr.write('Unexpected network request'); process.exit(91); };
      globalThis.fetch = deny;
      require('node:net').Socket.prototype.connect = deny;
    `);
    const cli = createRequire(import.meta.url).resolve('vite-node/cli');
    const result = await promisify(execFile)(process.execPath, [
      '--require', guard, cli, ...scriptArgs, 'plan', 'validate', 'docs/examples/echo-plan.json',
    ], { timeout: 15_000 });
    expect(result.stdout).toContain('Tools: 1. Cases: 1; selected: 1.');
    expect(result.stdout).toContain('No endpoint was contacted and no cases ran.');
  }, 20_000);

  it('rejects invalid plan usage after a preserved separator without falling through to endpoint evaluation', async () => {
    const guard = join(dir, 'offline.cjs');
    await writeFile(guard, `
      const deny = () => { process.stderr.write('Unexpected network request'); process.exit(91); };
      globalThis.fetch = deny;
      require('node:net').Socket.prototype.connect = deny;
    `);
    const cli = createRequire(import.meta.url).resolve('vite-node/cli');
    await expect(promisify(execFile)(process.execPath, [
      '--require', guard, cli, '--script', 'scripts/mcptest.ts', '--', 'plan', 'validate',
    ], { timeout: 15_000 })).rejects.toMatchObject({
      code: 3,
      stderr: expect.stringContaining('Usage: mcptest plan validate'),
    });
  }, 20_000);

  it.each([
    ['normal', ['scripts/mcptest.ts', '--quiet']],
    ['preserved separators', ['--script', 'scripts/mcptest.ts', '--', '--output-dir', 'reports', '--']],
  ] as const)('rejects misplaced plan commands in %s mode before any networking', async (_label, scriptArgs) => {
    const guard = join(dir, 'offline.cjs');
    await writeFile(guard, `
      const deny = () => { process.stderr.write('Unexpected network request'); process.exit(91); };
      globalThis.fetch = deny;
      require('node:net').Socket.prototype.connect = deny;
    `);
    const cli = createRequire(import.meta.url).resolve('vite-node/cli');
    await expect(promisify(execFile)(process.execPath, [
      '--require', guard, cli, ...scriptArgs, 'plan', 'validate', 'docs/examples/echo-plan.json',
    ], { timeout: 15_000 })).rejects.toMatchObject({
      code: 3,
      stderr: expect.stringContaining('Invalid command order.'),
      stdout: '',
    });
  }, 20_000);

  it('accepts empty plans without suggesting server readiness', async () => {
    const plan = { ...makePlan(), tools: [] };
    expect(await runPlanValidation(['validate', await save(JSON.stringify(plan))])).toBe(0);
    expect(stdout).toContain('Tools: 0. Cases: 0; selected: 0.');
    expect(stdout).toContain('test results are unknown');
  });

  it.each(['unknown field', 'duplicate ID', 'mismatched target', 'malformed path'] as const)(
    'rejects %s without echoing user-controlled text', async fault => {
      const plan = makePlan();
      const testCase = plan.tools[0].cases[0];
      if (fault === 'unknown field') Object.assign(testCase, { [marker]: true });
      if (fault === 'duplicate ID') { testCase.id = marker; plan.tools[0].cases.push(testCase); }
      if (fault === 'mismatched target') testCase.toolName = marker;
      if (fault === 'malformed path') testCase.assertions = [{ operator: 'exists', path: `$[${marker}` }];
      expect(await runPlanValidation(['validate', await save(JSON.stringify(plan))])).toBe(3);
      expect(stdout).toBe('');
      expect(stderr).toMatch(fault === 'unknown field' ? /tools\/0\/cases\/0/ : /Invalid Playground plan/);
      expect(stderr).not.toContain(marker);
    });

  it.each([
    ['malformed JSON', `not JSON: ${marker}`, 'Invalid JSON'],
    ['oversize', Buffer.alloc(1024 * 1024 + 1), '1 MiB'],
    ['invalid UTF-8', Buffer.from([0xff]), 'UTF-8'],
  ] as const)('reports %s without including the file contents or path', async (_label, data, error) => {
    expect(await runPlanValidation(['validate', await save(data)])).toBe(3);
    expect(stderr).toContain(error); expect(stderr).not.toContain(marker);
  });

  it('requires a single local regular file, never falls back to release evaluation', async () => {
    for (const args of [['validate', endpoint], ['validate', '//host/share/file'], ['validate', dir], ['validate', join(dir, marker)],
      ['run', marker], ['validate'], ['validate', marker, '--bearer-token-env', 'SECRET']]) {
      expect(await runPlanValidation(args)).toBe(3);
    }
    expect(stdout).toBe(''); expect(stderr).not.toContain(marker); expect(stderr).not.toContain('SECRET');
  });
});
