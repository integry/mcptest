import { describe, expect, it } from 'vitest';
import {
  createTestedServerHistoryEntry,
  getReleaseVerdictLabel,
  getTestedServerResultLabel,
  upsertTestedServerHistoryEntry,
} from './reportPresentation';

describe('report presentation', () => {
  it('stores an OAuth-gated evaluation as not scored', () => {
    const entry = createTestedServerHistoryEntry({
      serverUrl: 'https://mcp.example/mcp',
      authenticationUrl: 'https://mcp.example/mcp',
      outcome: 'authorization-required',
      finalScore: 0,
      sections: {
        auth: {
          name: 'Authorization Required',
          description: '',
          score: 0,
          maxScore: 0,
          details: [],
        },
      },
    }, 123);

    expect(entry).toEqual({
      url: 'https://mcp.example/mcp',
      score: null,
      timestamp: 123,
      outcome: 'authorization-required',
    });
    expect(getTestedServerResultLabel(entry)).toBe('Authorization required - not scored');
  });

  it('labels proxy login separately from target authorization in history', () => {
    const entry = createTestedServerHistoryEntry({
      serverUrl: 'https://mcp.example/mcp',
      outcome: 'authorization-required',
      authenticationRequirement: { kind: 'proxy', status: 401 },
      finalScore: 0,
      sections: {
        auth: {
          name: 'Proxy Authentication Required',
          description: 'mcptest login required',
          score: 0,
          maxScore: 0,
          details: [],
        },
      },
    }, 124);

    expect(entry.authenticationRequirement).toEqual({ kind: 'proxy', status: 401 });
    expect(getTestedServerResultLabel(entry)).toBe('mcptest login required - not scored');
  });

  it('keeps a completed evaluation score in history', () => {
    const entry = createTestedServerHistoryEntry({
      serverUrl: 'https://mcp.example/mcp',
      outcome: 'scored',
      finalScore: 35,
      sections: {
        protocol: {
          name: 'Protocol',
          description: '',
          score: 35,
          maxScore: 70,
          details: [],
        },
      },
    }, 456, 'review');

    expect(entry).toMatchObject({ score: 50, releaseStatus: 'review' });
    expect(getTestedServerResultLabel(entry)).toBe('Evaluation score: 50%');
    expect(getReleaseVerdictLabel(entry.releaseStatus)).toBe('Release verdict: review before shipping');
  });

  it.each([
    ['partial', 'Partial evaluation - not scored'],
    ['failed', 'Evaluation failed - not scored'],
  ] as const)('stores a %s evaluation without an overall score', (outcome, label) => {
    const entry = createTestedServerHistoryEntry({
      serverUrl: 'https://mcp.example/mcp',
      outcome,
      finalScore: 35,
      sections: {
        protocol: {
          name: 'Protocol',
          description: '',
          score: 35,
          maxScore: 70,
          details: [],
        },
      },
    }, 789);

    expect(entry).toEqual({
      url: 'https://mcp.example/mcp',
      score: null,
      timestamp: 789,
      outcome,
    });
    expect(getTestedServerResultLabel(entry)).toBe(label);
  });

  it('continues to score legacy reports without an explicit outcome', () => {
    const entry = createTestedServerHistoryEntry({
      serverUrl: 'https://legacy.example/mcp',
      finalScore: 35,
      sections: {
        protocol: {
          name: 'Protocol',
          description: '',
          score: 35,
          maxScore: 70,
          details: [],
        },
      },
    }, 999);

    expect(entry).toMatchObject({ score: 50, outcome: 'scored' });
  });

  it.each([
    [
      'partial',
      'Capabilities',
      '⚠ Capability checks were skipped after the connection closed.',
      'Partial evaluation - not scored',
    ],
    [
      'failed',
      'Protocol',
      '⚠ MCP negotiation failed: no MCP connection.',
      'Evaluation failed - not scored',
    ],
  ] as const)(
    'stores a legacy %s report consistently as not scored',
    (outcome, sectionName, detail, label) => {
      const entry = createTestedServerHistoryEntry({
        serverUrl: 'https://legacy-incomplete.example/mcp',
        finalScore: 15,
        sections: {
          protocol: {
            name: sectionName,
            description: '',
            score: 15,
            maxScore: 15,
            details: [{ text: detail }],
          },
        },
      }, 1000);

      expect(entry).toEqual({
        url: 'https://legacy-incomplete.example/mcp',
        score: null,
        timestamp: 1000,
        outcome,
      });
      expect(getTestedServerResultLabel(entry)).toBe(label);
    }
  );

  it('does not infer a release decision from an old perfect score', () => {
    const entry = { url: 'https://legacy.example/mcp', score: 100, timestamp: 100 };
    expect(getTestedServerResultLabel(entry)).toBe('Evaluation score: 100%');
    expect(getReleaseVerdictLabel()).toBe('Release verdict: not recorded');
  });

  it.each([
    ['ready', 'no release blockers found'],
    ['review', 'review before shipping'],
    ['blocked', 'blocked'],
    ['authorization-required', 'authorization required'],
    ['unknown', 'unknown'],
  ] as const)('labels the recorded %s verdict independent of score', (status, label) => {
    expect(getReleaseVerdictLabel(status)).toBe(`Release verdict: ${label}`);
  });

  it('retains the recorded verdict even for a failed unscored evaluation', () => {
    const entry = createTestedServerHistoryEntry({
      serverUrl: 'https://example.com/mcp', finalScore: 0, sections: {}, outcome: 'failed',
    }, 1000, 'unknown');
    expect(entry).toMatchObject({ score: null, releaseStatus: 'unknown' });
    expect(getTestedServerResultLabel(entry)).toBe('Evaluation failed - not scored');
  });

  it('replaces legacy raw URLs with the normalized authorization-required entry', () => {
    const legacyEntry = {
      url: 'mcp.example',
      score: 92,
      timestamp: 100,
    };
    const authorizationEntry = {
      url: 'https://mcp.example/',
      score: null,
      timestamp: 200,
      outcome: 'authorization-required' as const,
    };

    expect(upsertTestedServerHistoryEntry([legacyEntry], authorizationEntry)).toEqual([
      authorizationEntry,
    ]);
  });

  it('uses a safe string identity for malformed legacy URLs', () => {
    const staleEntry = { url: ' invalid url ', score: 70, timestamp: 100 };
    const replacement = { url: 'invalid url', score: null, timestamp: 200 };

    expect(upsertTestedServerHistoryEntry([staleEntry], replacement)).toEqual([replacement]);
  });
});
