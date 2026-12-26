import { describe, expect, it, vi } from 'vitest';
import {
  ReleaseGateConfigurationError,
  formatTargetSummary,
  parseReleaseGateArgs,
  releaseGateHelp,
  runCli,
} from './runCli';
import { RELEASE_GATE_EXIT_CODES } from './releaseGate';

describe('release gate CLI configuration', () => {
  it('re-lists tools by default and accepts an opt-out flag', () => {
    expect(parseReleaseGateArgs(['https://example.com/mcp'], {}).toolListConsistency).toBeUndefined();
    expect(parseReleaseGateArgs(['--no-tool-list-consistency', 'https://example.com/mcp'], {}).toolListConsistency).toBe(false);
  });
  it('requires an explicit session resilience flag', () => {
    expect(parseReleaseGateArgs(['https://example.com/mcp'], {}).sessionResilience).toBeUndefined();
    expect(parseReleaseGateArgs(['--session-resilience', 'https://example.com/mcp'], {}).sessionResilience).toBe(true);
  });
  it('reads same-origin endpoints and bearer credentials without putting the secret in arguments', () => {
    const configuration = parseReleaseGateArgs([
      '--endpoints-env', 'MCP_ENDPOINTS',
      '--bearer-token-env', 'MCP_BEARER',
    ], {
      MCP_ENDPOINTS: 'https://one.example/mcp\nhttps://one.example/sse',
      MCP_BEARER: 'bearer-fixture-secret',
    });

    expect(configuration.endpoints).toEqual([
      'https://one.example/mcp',
      'https://one.example/sse',
    ]);
    expect(configuration.headers?.get('authorization')).toBe('Bearer bearer-fixture-secret');
    expect(configuration.consumedSecretEnvironmentVariables).toEqual(['MCP_BEARER']);
    expect(JSON.stringify(configuration.endpoints)).not.toContain('bearer-fixture-secret');
  });

  it.each([
    ['--quiet', 'plan', 'validate', 'smoke.json'],
    ['--output-dir', 'reports', '--', 'plan', '--', 'validate'],
    ['--quiet', 'plan', '--format', 'json', 'validate'],
    ['https://fixture.example/mcp', 'plan', 'validate'],
  ])('rejects a misplaced offline command among parsed release positionals (%j)', (...argv) => {
    expect(() => parseReleaseGateArgs(argv, {})).toThrow('Invalid command order.');
  });

  it.each([
    ['--quiet', 'plan', 'run', 'https://fixture.example/mcp'],
    ['--output-dir', 'reports', '--', 'plan', '--', 'run'],
    ['--quiet', 'plan', '--format', 'json', 'run'],
  ])('rejects a misplaced execution command among parsed release positionals (%j)', (...argv) => {
    expect(() => parseReleaseGateArgs(argv, {})).toThrow('Invalid command order.');
  });

  it('still accepts plan as an ordinary option value when run is an endpoint', () => {
    const value = parseReleaseGateArgs(['--output-dir', 'plan', 'run', 'https://fixture.example/mcp'], {});
    expect(value.outputDir).toBe('plan');
    expect(value.endpoints).toEqual(['https://run/', 'https://fixture.example/mcp']);
  });

  it('does not interpret ordinary release option values or explicit endpoint URLs as subcommands', () => {
    const value = parseReleaseGateArgs(['--output-dir', 'plan', 'validate', 'https://fixture.example/mcp'], {});
    expect(value.outputDir).toBe('plan');
    expect(value.endpoints).toEqual(['https://validate/', 'https://fixture.example/mcp']);
    const endpoints = parseReleaseGateArgs(['--quiet', 'https://plan/', 'https://validate/'], {});
    expect(endpoints.endpoints).toEqual(['https://plan/', 'https://validate/']);
    const env = parseReleaseGateArgs(['--endpoints-env', 'plan', 'validate'], { plan: 'https://fixture.example/mcp' });
    expect(env.endpoints).toEqual(expect.arrayContaining(['https://validate/', 'https://fixture.example/mcp']));
    const header = parseReleaseGateArgs(['--bearer-token-env', 'plan', 'validate'], { plan: 'synthetic-fixture-token' });
    expect(header.endpoints).toEqual(['https://validate/']);
    expect(header.headers?.get('authorization')).toBe('Bearer synthetic-fixture-token');
    expect(parseReleaseGateArgs(['--help', 'plan', 'validate'], {}).help).toBe(true);
  });

  it('supports API keys and deterministic default thresholds', () => {
    const configuration = parseReleaseGateArgs([
      '--api-key-env', 'MCP_API_KEY',
      'public.example/mcp',
    ], { MCP_API_KEY: 'api-fixture-secret' });

    expect(configuration.headers?.get('x-api-key')).toBe('api-fixture-secret');
    expect([...configuration.policy.failOnResults]).toEqual(['blocked', 'unknown']);
    expect(configuration.policy.failOnSeverity).toBe('high');
  });

  it.each([
    [['--bearer-token', 'secret', 'https://fixture.example/mcp'], {}, 'Unknown option --bearer-token.'],
    [['https://user:secret@fixture.example/mcp'], {}, 'Endpoint userinfo is not allowed'],
    [['https://fixture.example/mcp?api_key=secret'], {}, 'Credential-like endpoint query parameters are not allowed'],
    [['https://fixture.example/mcp#access_token=secret'], {}, 'Endpoint URL fragments are not allowed'],
    [['--bearer-token-env', 'TOKEN', 'https://fixture.example/mcp'], {}, 'Environment variable TOKEN is empty or missing'],
  ] as const)('rejects unsafe or invalid credential configuration', (argv, environment, message) => {
    expect(() => parseReleaseGateArgs(argv, environment)).toThrowError(
      expect.objectContaining<Partial<ReleaseGateConfigurationError>>({ message: expect.stringContaining(message) })
    );
  });

  it.each([
    ['--bearer-token=attached-bearer-secret', '--bearer-token', 'attached-bearer-secret'],
    ['--api-key:attached-api-key-secret', '--api-key', 'attached-api-key-secret'],
  ])('does not echo an attached credential from unknown option %s', async (
    argument,
    optionName,
    credential
  ) => {
    let stderr = '';
    const write = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });

    try {
      const exitCode = await runCli([argument, 'https://fixture.example/mcp'], {});

      expect(exitCode).toBe(RELEASE_GATE_EXIT_CODES.invalidConfiguration);
      expect(stderr).toContain(`Unknown option ${optionName}.`);
      expect(stderr).not.toContain(credential);
      expect(stderr).not.toContain(argument);
    } finally {
      write.mockRestore();
    }
  });

  it.each([
    [
      ['--bearer-token-env', 'TOKEN', 'http://fixture.example/mcp'],
      { TOKEN: 'fixture-secret' },
      'Credentialed endpoints must use HTTPS.',
    ],
    [
      ['--api-key-env', 'TOKEN', 'https://one.example/mcp', 'https://two.example/mcp'],
      { TOKEN: 'fixture-secret' },
      'Credentialed runs require all endpoints to share one origin.',
    ],
  ] as const)('rejects insecure credential transport or scope', (argv, environment, message) => {
    expect(() => parseReleaseGateArgs(argv, environment)).toThrowError(
      expect.objectContaining<Partial<ReleaseGateConfigurationError>>({ message })
    );
  });

  it('continues to allow plaintext HTTP for public endpoints', () => {
    expect(parseReleaseGateArgs(['http://fixture.example/mcp'], {}).endpoints)
      .toEqual(['http://fixture.example/mcp']);
  });

  it('returns invalid configuration for an explicit non-HTTP endpoint scheme', async () => {
    let stderr = '';
    const write = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });

    try {
      const exitCode = await runCli(['ftp://fixture.example/mcp'], {});

      expect(exitCode).toBe(RELEASE_GATE_EXIT_CODES.invalidConfiguration);
      expect(stderr).toContain('Every endpoint must use HTTP or HTTPS.');
    } finally {
      write.mockRestore();
    }
  });

  it.each([
    ['bearer', '--bearer-token-env', 'MCP_BEARER'],
    ['API key', '--api-key-env', 'MCP_API_KEY'],
  ])('does not expose a malformed %s value in stderr', async (_label, option, name) => {
    const credential = 'malformed\r\ncredential-fragment';
    let stderr = '';
    const write = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });

    try {
      const exitCode = await runCli([
        option, name, 'https://fixture.example/mcp',
      ], { [name]: credential });

      expect(exitCode).toBe(RELEASE_GATE_EXIT_CODES.invalidConfiguration);
      expect(stderr).toContain(`Environment variable ${name} contains an invalid HTTP credential.`);
      expect(stderr).not.toContain(credential);
      expect(stderr).not.toContain('credential-fragment');
    } finally {
      write.mockRestore();
    }
  });

  it.each([
    ['bearer', '--bearer-token-env', 'MCP_BEARER', '   '],
    ['API key', '--api-key-env', 'MCP_API_KEY', '\t  '],
  ])('returns invalid configuration for a blank %s value', async (_label, option, name, credential) => {
    let stderr = '';
    const write = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });

    try {
      const exitCode = await runCli([
        option, name, 'https://fixture.example/mcp',
      ], { [name]: credential });

      expect(exitCode).toBe(RELEASE_GATE_EXIT_CODES.invalidConfiguration);
      expect(stderr).toContain(`Environment variable ${name} is empty or missing.`);
    } finally {
      write.mockRestore();
    }
  });

  it('documents all stable exit codes and the non-interactive OAuth outcome', () => {
    expect(releaseGateHelp).toContain('0 pass');
    expect(releaseGateHelp).toContain('1 configured threshold failed');
    expect(releaseGateHelp).toContain('2 browser authorization required');
    expect(releaseGateHelp).toContain('3 invalid configuration');
    expect(releaseGateHelp).toContain('4 infrastructure');
    expect(releaseGateHelp).toContain('Browser OAuth is intentionally non-interactive');
  });
});

describe('release gate CLI target summary', () => {
  it('names bot protection with its evidence and fix instead of a bare result', () => {
    expect(formatTargetSummary({
      endpoint: 'https://blocked.example/mcp',
      status: 'evaluated',
      releaseDecision: {
        status: 'blocked',
        answer: 'No — fix blockers first',
        summary: '',
        priorities: [
          { id: 'evaluation.negotiation-failed', severity: 'high', title: 'Let MCP clients past bot protection', detail: 'd', remediation: 'r', source: 'Evaluation' },
          {
            id: 'transport.bot-protection-challenge',
            severity: 'high',
            title: 'Bot protection is blocking MCP clients',
            detail: 'POST initialize: Bot protection is blocking MCP clients on /mcp (Cloudflare). Observed HTTP 403, cf-mitigated: challenge.',
            remediation: 'Exempt the MCP endpoint from challenge rules.',
            source: 'Evaluation',
          },
        ],
      },
    })).toEqual([
      'https://blocked.example/mcp: blocked',
      '  Bot protection is blocking MCP clients: POST initialize: Bot protection is blocking MCP clients on /mcp (Cloudflare). Observed HTTP 403, cf-mitigated: challenge.',
      '  fix: Exempt the MCP endpoint from challenge rules.',
    ]);
  });

  it('prints only the result line for other outcomes', () => {
    expect(formatTargetSummary({
      endpoint: 'https://ok.example/mcp',
      status: 'evaluated',
      releaseDecision: { status: 'ready', answer: 'Yes', summary: '', priorities: [] },
    })).toEqual(['https://ok.example/mcp: ready']);
  });
});
