import { MemoryRouter } from 'react-router-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import ConnectionProgress from './ConnectionProgress';
import ConnectedSummary, { chooseNextAction } from './ConnectedSummary';
import { UnifiedPanel } from './UnifiedPanel';
import ParamsPanel from './ParamsPanel';
import ResultPanel from './ResultPanel';
import ToolResultView from './ToolResultView';
import { connectionStages, reduceConnectionProgress, IDLE_CONNECTION_PROGRESS } from '../utils/connectionStages';
import { checkToolOutputContract } from '../utils/outputContract';
import type { LogEntry } from '../types';
import type { DiscoveryStatus } from '../hooks/useToolsAndResources';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  document.body.innerHTML = '';
});

const mount = (element: React.ReactElement) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<MemoryRouter>{element}</MemoryRouter>));
  return host;
};

const REPORT_SHARING_COPY = 'Checks protocol, authorization, CORS and tools. Shared report artifacts redact known credential patterns and values under recognized sensitive URL query keys. Other query values can remain; review the report and link before sharing.';

const COMPLETE: DiscoveryStatus = { tools: 'complete', resources: 'complete', resourceTemplates: 'complete', prompts: 'complete' };

describe('ConnectionProgress', () => {
  it('lists every stage with its status and announces the current one politely', () => {
    const progress = [{ type: 'start' } as const, { type: 'response', status: 200, ok: true } as const]
      .reduce(reduceConnectionProgress, IDLE_CONNECTION_PROGRESS);
    const view = mount(<ConnectionProgress stages={connectionStages(progress)} />);
    const items = [...view.querySelectorAll('li')];
    expect(items.map((item) => item.dataset.status)).toEqual(['done', 'active', 'pending', 'pending']);
    expect(items[0].textContent).toContain('Reach the endpoint: done');
    const live = view.querySelector('[role="status"]')!;
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.textContent).toBe('Negotiate the protocol version: Waiting for the handshake to finish.');
  });
});

describe('ConnectedSummary', () => {
  const props: React.ComponentProps<typeof ConnectedSummary> = {
    serverName: 'mcptest-e2e-mock',
    serverVersion: '1.0.0',
    serverDescription: 'A server for testing protocol tools.',
    serverUrl: 'http://127.0.0.1:4180/2026/mcp',
    protocolVersion: '2026-07-28',
    transportType: 'streamable-http',
    authMode: 'none',
    counts: { tools: { count: 2, offered: true }, resources: { count: 1, offered: true }, prompts: { count: 0, offered: false } },
    discovery: COMPLETE,
    listStage: { status: 'done', detail: '2 tools, 1 resource, 0 prompts' },
    nextAction: 'call-tool',
    reportHref: '/report/x',
    onCallTool: vi.fn(),
    connectionKey: 'a',
  };

  it.each([
    ['https://mcp.grep.app', 'https://mcp.grep.app/', false],
    ['https://example.com/', 'https://example.com/mcp', true],
    ['https://example.com/mcp', 'https://example.com/mcp/', true],
    ['https://example.com/mcp?a=1', 'https://example.com/mcp?a=2', true],
  ])('shows discovery only for meaningful endpoint changes: %s to %s', (original, resolved, differs) => {
    const view = mount(<ConnectedSummary {...props} originalServerUrl={original} serverUrl={resolved} />);
    const endpoint = view.querySelector('.connected-summary-endpoint')!;
    expect(endpoint.textContent).toContain(differs ? 'Discovered:' : 'Endpoint:');
    expect(endpoint.textContent?.includes('Entered:')).toBe(differs);
  });

  it('names the server, its session and capabilities, with one primary action', () => {
    const view = mount(<ConnectedSummary {...props} />);
    expect(view.querySelector('h2')?.textContent).toBe('mcptest-e2e-mockv1.0.0');
    expect([...view.querySelectorAll('.connected-summary-title-row .badge')].map((badge) => badge.textContent))
      .toEqual(['Connected']);
    expect(view.querySelector('[aria-label="Session"]')?.textContent).toContain('MCP 2026-07-28');
    expect([...view.querySelectorAll('[aria-label="Capabilities"] > li')].map((badge) => badge.textContent))
      .toEqual(['2 tools', '1 resource', '0 prompts']);
    expect(view.querySelector('.connected-summary-description')?.textContent).toBe(props.serverDescription);
    expect(view.querySelectorAll('.badge')).toHaveLength(1);
    const actions = view.querySelectorAll('.connected-summary-next .btn');
    expect(actions).toHaveLength(0);
    expect(view.textContent).not.toContain('Pick a tool, fill in its parameters');
  });

  it('names a catalog server by its display name and keeps the reported name muted', () => {
    const view = mount(<ConnectedSummary {...props} serverUrl="https://mcp.api.coingecko.com/sse" serverName="coingecko_coingecko_typescript_api" />);
    const heading = view.querySelector('h2')!;
    expect(heading.firstChild?.textContent).toBe('CoinGecko');
    expect(heading.querySelector('.connected-summary-reported-name')?.textContent).toBe('coingecko_coingecko_typescript_api');
    // Without a catalog match the reported name is the title, shown once.
    const plain = mount(<ConnectedSummary {...props} />);
    expect(plain.querySelector('.connected-summary-reported-name')).toBeNull();
  });

  it('collapses a multi-paragraph description to its lead paragraph until it is expanded', () => {
    const full = 'DeepWiki MCP provides AI-powered documentation for GitHub repositories.\n\nWith a user OAuth token, all devin_* tools act in one organization.';
    const view = mount(<ConnectedSummary {...props} serverDescription={full} />);
    const description = view.querySelector<HTMLButtonElement>('button.connected-summary-description')!;
    expect(description.textContent).toBe('DeepWiki MCP provides AI-powered documentation for GitHub repositories. More');
    expect(description.title).toBe(full);
    act(() => description.click());
    expect(description.textContent).toBe(`${full} Show less`);
  });

  it('keeps a long description to two lines until it is expanded', () => {
    const view = mount(<ConnectedSummary {...props} />);
    const description = view.querySelector<HTMLButtonElement>('button.connected-summary-description')!;
    expect(description.getAttribute('aria-expanded')).toBe('false');
    expect(description.title).toBe(props.serverDescription);
    act(() => description.click());
    expect(description.getAttribute('aria-expanded')).toBe('true');
    expect(description.classList.contains('connected-summary-description--open')).toBe(true);
  });

  it('copies the resolved endpoint and announces success or failure', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const view = mount(<ConnectedSummary {...props} originalServerUrl="https://example.com" />);
    const copy = view.querySelector<HTMLButtonElement>('[aria-label="Copy endpoint URL"]')!;
    await act(async () => copy.click());
    expect(writeText).toHaveBeenCalledWith(props.serverUrl);
    expect(copy.title).toBe('Endpoint copied');
    writeText.mockRejectedValueOnce(new Error('Permission denied'));
    await act(async () => copy.click());
    expect(copy.title).toBe('Could not copy endpoint');
  });

  it('moves focus to the summary after connect when focus was lost, once per connection', () => {
    const view = mount(<ConnectedSummary {...props} />);
    expect(document.activeElement).toBe(view.querySelector('h2'));
    const other = document.createElement('button');
    document.body.appendChild(other);
    other.focus();
    act(() => root!.render(<MemoryRouter><ConnectedSummary {...props} nextAction="share-report" /></MemoryRouter>));
    expect(document.activeElement).toBe(other);
  });

  it('offers the report with what is shared and redacted after a successful run', () => {
    const view = mount(<ConnectedSummary {...props} nextAction="share-report" />);
    const link = view.querySelector<HTMLAnchorElement>('.connected-summary-next a')!;
    expect(link.textContent?.trim()).toBe('Share report');
    expect(link.classList.contains('btn-outline-secondary')).toBe(true);
    expect(link.getAttribute('href')).toBe('/report/x');
    expect(view.querySelector('.connected-summary-next [role="tooltip"]')?.textContent).toBe(REPORT_SHARING_COPY);
  });

  it('shows the list progress while capabilities load and a failed list afterwards', () => {
    const view = mount(<ConnectedSummary {...props} listStage={{ status: 'active', detail: '1 of 4 lists received' }} />);
    expect(view.textContent).toContain('Listing capabilities');
    const offeredPrompts = { ...props.counts, prompts: { count: 0, offered: true } };
    act(() => root!.render(<MemoryRouter><ConnectedSummary {...props} counts={offeredPrompts} discovery={{ ...COMPLETE, prompts: 'failed' }} /></MemoryRouter>));
    expect(view.textContent).toContain('prompts list failed');
    act(() => root!.render(<MemoryRouter><ConnectedSummary {...props} counts={offeredPrompts} discovery={{ ...COMPLETE, prompts: 'partial' }} /></MemoryRouter>));
    expect(view.textContent).toContain('prompts list incomplete');
    // A capability the server never advertised is absent, not a failed list.
    act(() => root!.render(<MemoryRouter><ConnectedSummary {...props} discovery={{ ...COMPLETE, prompts: 'failed' }} /></MemoryRouter>));
    expect(view.textContent).toContain('0 prompts');
    expect(view.textContent).not.toContain('list failed');
  });

  it('shows the list stage advancing and completing after connect, and announces each step', () => {
    const view = mount(<ConnectedSummary {...props} listStage={{ status: 'active', detail: '1 of 4 lists received' }} />);
    const stage = () => view.querySelector<HTMLElement>('[data-stage="list"]')!;
    const live = () => view.querySelector('[role="status"]')!.textContent;
    expect(stage().dataset.status).toBe('active');
    expect(stage().textContent).toContain('List tools, resources and prompts: in progress');
    expect(stage().textContent).toContain('1 of 4 lists received');
    expect(live()).toBe('List tools, resources and prompts: 1 of 4 lists received.');
    act(() => root!.render(<MemoryRouter><ConnectedSummary {...props} listStage={{ status: 'active', detail: '3 of 4 lists received' }} /></MemoryRouter>));
    expect(stage().textContent).toContain('3 of 4 lists received');
    expect(live()).toBe('List tools, resources and prompts: 3 of 4 lists received.');
    act(() => root!.render(<MemoryRouter><ConnectedSummary {...props} /></MemoryRouter>));
    expect(stage().dataset.status).toBe('done');
    expect(stage().textContent).toContain('2 tools, 1 resource, 0 prompts');
    expect(live()).toBe('Connected. 2 tools, 1 resource, 0 prompts.');
  });

  it('offers a retry, not an absence claim, when the tools list failed', () => {
    const onRetryLists = vi.fn();
    const noTools = { ...props.counts, tools: { count: 0, offered: true } };
    const view = mount(<ConnectedSummary {...props} counts={noTools} discovery={{ ...COMPLETE, tools: 'failed' }} nextAction="retry-lists" onRetryLists={onRetryLists} />);
    const next = view.querySelector('.connected-summary-next')!;
    expect(next.textContent).toContain('Retry listing');
    expect(next.textContent).not.toContain('lists no tools');
    act(() => next.querySelector('button')!.click());
    expect(onRetryLists).toHaveBeenCalledOnce();
  });

  it.each([
    ['complete', 'run-report'],
    ['not-offered', 'run-report'],
    ['partial', 'run-report'],
    ['failed', 'retry-lists'],
  ] as const)('chooses the next action for an empty %s tools list', (toolsOutcome, action) => {
    expect(chooseNextAction({ hasSuccessfulRun: false, toolCount: 0, listing: false, toolsOutcome })).toBe(action);
    expect(chooseNextAction({ hasSuccessfulRun: false, toolCount: 0, listing: true, toolsOutcome })).toBe('call-tool');
    expect(chooseNextAction({ hasSuccessfulRun: true, toolCount: 0, listing: false, toolsOutcome })).toBe('share-report');
  });

  it('does not say the server lists no tools when the tools list is paged', () => {
    const noTools = { ...props.counts, tools: { count: 0, offered: true } };
    const view = mount(<ConnectedSummary {...props} counts={noTools} discovery={{ ...COMPLETE, tools: 'partial' }} nextAction="run-report" />);
    const next = view.querySelector('.connected-summary-next')!;
    expect(next.textContent).toContain('later pages');
    expect(next.textContent).not.toContain('lists no tools');
  });
});

const tools = [{ name: 'get_forecast', description: 'Forecast', inputSchema: { type: 'object' as const } }];
const panel = (overrides: Partial<React.ComponentProps<typeof UnifiedPanel>> = {}) => (
  <UnifiedPanel
    tools={tools}
    resources={[]}
    resourceTemplates={[]}
    prompts={[]}
    selectedTool={null}
    selectedResourceTemplate={null}
    selectedPrompt={null}
    handleSelectTool={vi.fn()}
    handleSelectResource={vi.fn()}
    handleSelectResourceTemplate={vi.fn()}
    handleSelectPrompt={vi.fn()}
    connectionStatus="Connected"
    onRefreshLists={vi.fn()}
    isConnecting={false}
    discovery={COMPLETE}
    {...overrides}
  />
);

describe('UnifiedPanel guidance', () => {
  it('explains each capability the server does not offer once its list has loaded', () => {
    const view = mount(panel());
    const empty = [...view.querySelectorAll('.capability-empty-state')].map((item) => item.querySelector('.capability-empty-title')?.textContent);
    expect(empty).toEqual(['Resources (0)', 'Prompts (0)']);
    act(() => root!.render(<MemoryRouter>{panel({ discovery: { ...COMPLETE, prompts: 'loading' } })}</MemoryRouter>));
    expect([...view.querySelectorAll('.capability-empty-title')].map((item) => item.textContent)).toEqual(['Resources (0)']);
  });

  it.each([
    ['failed', 'Tools list failed'],
    ['partial', 'Tools list incomplete'],
  ] as const)('reports a %s tools list instead of claiming the server has none', (state, title) => {
    const onRefreshLists = vi.fn();
    const view = mount(panel({ tools: [], discovery: { ...COMPLETE, tools: state }, onRefreshLists }));
    const titles = [...view.querySelectorAll('.capability-empty-title')].map((item) => item.textContent);
    expect(titles).toContain(title);
    expect(titles).not.toContain('No tools');
    expect(view.textContent).not.toContain('This server lists none, so there is nothing to run here');
    const retry = [...view.querySelectorAll('button')].find((button) => button.textContent === 'Retry listing');
    expect(Boolean(retry)).toBe(state === 'failed');
    if (retry) {
      act(() => retry.click());
      expect(onRefreshLists).toHaveBeenCalledOnce();
    }
  });

  it('treats a failed list for an unadvertised capability as absence', () => {
    const view = mount(panel({ discovery: { ...COMPLETE, prompts: 'failed' }, offered: { prompts: false } }));
    const titles = [...view.querySelectorAll('.capability-empty-title')].map((item) => item.textContent);
    expect(titles).toEqual(['Resources (0)', 'Prompts (0)']);
  });

  it('links an empty tool list to the no-tools article', () => {
    const view = mount(panel({ tools: [] }));
    const tool = [...view.querySelectorAll('.capability-empty-state')][0];
    expect(tool.textContent).toContain('No tools');
    expect(tool.querySelector('a')?.getAttribute('href')).toMatch(/mcp-server-connected-but-no-tools$/);
  });
});

describe('ParamsPanel guided form', () => {
  const render = (selectedTool: unknown, handleParamChange = vi.fn()) => mount(
    <ParamsPanel
      selectedTool={selectedTool}
      selectedResourceTemplate={null}
      selectedPrompt={null}
      toolParams={{}}
      resourceArgs={{}}
      promptParams={{}}
      isConnected
      isConnecting={false}
      handleParamChange={handleParamChange}
      handleResourceArgChange={vi.fn()}
      handleExecuteTool={vi.fn()}
      handleExecutePrompt={vi.fn()}
      handleAccessResource={vi.fn()}
      parseUriTemplateArgs={() => []}
      toolHistory={[]}
      resourceHistory={[]}
      setToolParams={vi.fn()}
      setResourceArgs={vi.fn()}
      isExecuting={false}
      executionStartTime={null}
    />
  );

  it('explains what to do before a tool is selected', () => {
    expect(render(null).textContent).toContain('Pick a tool from Capabilities to call it.');
  });

  it('renders Markdown safely and gives a boolean one inline label', () => {
    const change = vi.fn();
    const view = render({
      name: 'search',
      description: '**Important:** search code.\n\n- Use `query`\n- <script>alert(1)</script>',
      inputSchema: { type: 'object', properties: { matchCase: { type: 'boolean', description: 'Match letter case.' } } },
    }, change);
    expect(view.querySelector('.capability-description-text strong')?.textContent).toBe('Important:');
    expect(view.querySelector('.capability-description-text li')).not.toBeNull();
    expect(view.querySelector('script')).toBeNull();
    const toggle = view.querySelector<HTMLInputElement>('#param-matchCase')!;
    expect(toggle.labels).toHaveLength(1);
    expect(toggle.parentElement?.textContent).toContain('matchCase');
    expect(view.querySelector(`#${toggle.getAttribute('aria-describedby')}`)?.textContent).toBe('Match letter case.');
    act(() => toggle.click());
    expect(change).toHaveBeenCalledWith('matchCase', true);
  });

  it('shows the description, marks required fields and offers schema examples', () => {
    const change = vi.fn();
    const view = render({
      name: 'get_forecast',
      description: 'Returns a forecast.',
      inputSchema: {
        type: 'object',
        properties: { city: { type: 'string', examples: ['Oslo'] }, days: { type: 'integer' } },
        required: ['city'],
      },
    }, change);
    expect(view.querySelector('.capability-description-text')?.textContent).toBe('Returns a forecast.');
    expect(view.querySelector('.param-required-legend')?.textContent).toContain('are required');
    const city = view.querySelector<HTMLInputElement>('#param-city')!;
    expect(city.placeholder).toBe('e.g. Oslo');
    expect(city.getAttribute('aria-describedby')).toBe('param-city-example');
    act(() => view.querySelector<HTMLButtonElement>('.param-example-use')!.click());
    expect(change).toHaveBeenCalledWith('city', 'Oslo');
    expect(view.querySelector('#executeBtn')?.textContent).toBe('Run tool');
  });

  const askWiki = {
    name: 'ask_wiki_question',
    inputSchema: {
      type: 'object',
      properties: {
        repoName: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }], description: 'GitHub repository or list of repositories (max 10) in owner/repo format' },
        question: { type: 'string' },
      },
      required: ['repoName', 'question'],
    },
  };

  it('badges a string | string[] union and explains how to enter several values', () => {
    const view = render(askWiki);
    const label = view.querySelector('label[for="param-repoName"]')!;
    expect(label.querySelector('.param-type')?.textContent).toBe('string | string[]');
    const input = view.querySelector<HTMLInputElement>('#param-repoName')!;
    expect(input.placeholder).toBe('owner/repo or ["owner/repo", …]');
    expect(view.querySelector(`#${input.getAttribute('aria-describedby')}`)?.textContent)
      .toBe('Plain text for one value, or a JSON array for several.');
  });

  it('keeps the required-field note neutral until a field is left empty', () => {
    const view = render(askWiki);
    const note = () => view.querySelector('.request-validation')!;
    expect(note().textContent).toBe('Required fields (*) must be filled to run.');
    expect(note().classList.contains('request-validation--hint')).toBe(true);
    const repo = view.querySelector<HTMLInputElement>('#param-repoName')!;
    expect(repo.getAttribute('aria-invalid')).toBe('false');
    act(() => { repo.focus(); repo.blur(); });
    expect(note().textContent).toBe('Complete “repoName”, “question” to continue.');
    expect(note().classList.contains('request-validation--hint')).toBe(false);
    expect(repo.getAttribute('aria-invalid')).toBe('true');
  });
});

const plainResult: LogEntry = {
  type: 'tool_result',
  data: [{ type: 'text', text: 'hello' }],
  timestamp: '00:00:00',
  callContext: { serverUrl: 'https://mcp.example.com', type: 'tool', name: 'echo', params: {} },
  toolCall: {
    result: { content: [{ type: 'text', text: 'hello' }] },
    contract: checkToolOutputContract({ name: 'echo' }, { content: [{ type: 'text', text: 'hello' }] }),
  },
};

describe('result explanations', () => {
  it('says what a plain result is and toggles the result JSON without inventing an envelope', () => {
    const view = mount(<ToolResultView logEntry={plainResult} />);
    expect(view.querySelector('.tool-result-explanation')?.textContent).toContain('1 text block · unstructured');
    const toggle = view.querySelector<HTMLButtonElement>('.tool-result-raw-link')!;
    expect(toggle.textContent).toBe('View raw JSON');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    act(() => toggle.click());
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    const explanation = view.querySelector('.tool-result-explanation')?.textContent ?? '';
    expect(explanation).not.toMatch(/exactly as the server sent/i);
    expect(explanation).toContain('rebuilt from what the client parsed');
    expect(explanation).toContain('request id are not shown');
    const json = view.querySelector('.tool-result-view pre')?.textContent ?? '';
    expect(JSON.parse(json)).toEqual(plainResult.toolCall!.result);
    expect(view.textContent).not.toContain('"jsonrpc"');
  });

  it('labels the tabbed JSON-RPC view as reconstructed', () => {
    const result = { content: [{ type: 'text', text: 'hi' }], structuredContent: { ok: true } };
    const view = mount(<ToolResultView logEntry={{
      ...plainResult,
      toolCall: { result, contract: checkToolOutputContract({ name: 'echo' }, result) },
    }} />);
    act(() => view.querySelector<HTMLButtonElement>('.tool-result-raw-link')!.click());
    expect(view.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('JSON-RPC');
    const explanation = view.querySelector('.tool-result-explanation')?.textContent ?? '';
    expect(explanation).not.toMatch(/exactly as the server sent/i);
    expect(explanation).toContain('envelope is reconstructed');
    expect(explanation).toContain('original request id is not shown');
  });

  it('explains isError results without calling the connection broken', () => {
    const result = { content: [{ type: 'text', text: 'no' }], isError: true };
    const view = mount(<ToolResultView logEntry={{
      ...plainResult,
      toolCall: { result, contract: checkToolOutputContract({ name: 'echo' }, result) },
    }} />);
    expect(view.querySelector('.tool-result-explanation')?.textContent).toContain('the connection itself is fine');
    act(() => view.querySelector<HTMLButtonElement>('.tool-result-raw-link')!.click());
    expect(view.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('JSON-RPC');
  });
});

describe('ResultPanel', () => {
  const base = {
    isConnected: true, spaces: [], onAddCardToSpace: vi.fn(), selectedTool: null,
    selectedResourceTemplate: null, toolParams: {}, resourceArgs: {},
  };

  it('says what the panel is for before the first call', () => {
    expect(mount(<ResultPanel {...base} lastResult={null} />).textContent).toContain('No calls yet');
  });

  it('opens existing history without claiming no calls exist or showing workflow upsells', () => {
    const onOpenHistory = vi.fn();
    const view = mount(<ResultPanel {...base} lastResult={null} callHistoryCount={21} onOpenHistory={onOpenHistory} serverUrl="https://example.com" shareReportHref="/report/x" />);
    expect(view.textContent).toContain('No result selected');
    expect(view.textContent).not.toContain('No calls yet');
    expect(view.querySelector('[aria-label="Optional release checks"]')).toBeNull();
    act(() => view.querySelector<HTMLButtonElement>('button')!.click());
    expect(onOpenHistory).toHaveBeenCalledOnce();
  });

  it('puts plain guidance before the raw error of a failed call', () => {
    const view = mount(<ResultPanel {...base} lastResult={{ type: 'error', data: 'Failed to execute tool x: MCP error -32602: Invalid params', timestamp: '' }} />);
    const failure = view.querySelector('.call-failure')!;
    expect(failure.getAttribute('data-guidance-id')).toBe('invalid-params');
    const text = failure.textContent!;
    expect(text.indexOf('The server rejected the arguments')).toBeLessThan(text.indexOf('MCP error -32602'));
    expect(failure.querySelector('.failure-guidance-learn a')?.getAttribute('href')).toMatch(/mcp-json-rpc-error-codes$/);
  });

  it('offers one optional readiness action after a successful live tool result', () => {
    const view = mount(<ResultPanel {...base} lastResult={plainResult} serverUrl="https://example.com" shareReportHref="/report/x" />);
    const hints = view.querySelectorAll('.onboarding-hint');
    expect(hints).toHaveLength(1);
    expect(hints[0].querySelector('a')?.getAttribute('href')).toBe('/report/x');
    expect(hints[0].querySelector('p:not(.onboarding-hint-title)')?.textContent).toBe(REPORT_SHARING_COPY);
    expect(hints[0].querySelector('details')?.open).toBe(false);
  });

  it.each([
    { type: 'error', data: 'Connection failed', timestamp: '' },
    { ...plainResult, toolCall: { ...plainResult.toolCall!, result: { isError: true, content: [] } } },
    { ...plainResult, type: 'resource_result' },
  ])('does not present any release suggestion for a non-successful-tool result ($type)', (lastResult) => {
    const view = mount(<ResultPanel {...base} lastResult={lastResult} serverUrl="https://example.com" shareReportHref="/report/x" />);
    expect(view.querySelector('.onboarding-hint')).toBeNull();
  });
});
