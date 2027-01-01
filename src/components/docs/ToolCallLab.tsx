import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getPublicFixtureUrl, PUBLIC_FIXTURE_STATELESS_VERSION } from '../../data/publicFixtures';
import { getServerUrl } from '../../utils/urlUtils';
import {
  exchangeLab, inspectLab, LAB_OUTCOME_LABELS, LAB_SCENARIOS, LabError, labOutcome, makeLabRequest,
  type LabExchange, type LabInspection, type LabPrediction, type LabScenario,
} from '../../content/toolCallLab';
import './ToolCallLab.css';

const SCENARIOS = ['numbers', 'string'] as const;
const PREDICTIONS = ['sum', 'invalid-params'] as const;
const TIMEOUT_MS = 10_000;

type Observation = { prediction: LabPrediction; exchange: LabExchange };
type ActionPhase = 'discover' | 'call';
type ActionError = { phase: ActionPhase; message: string };

const Json = ({ value }: { value: unknown }) => <pre className="lab-code" tabIndex={0}><code>{JSON.stringify(value, null, 2)}</code></pre>;

function WireExchange({ exchange, title }: { exchange: LabExchange; title: string }) {
  return <details className="lab-wire">
    <summary>{title} · HTTP {exchange.status}</summary>
    <div className="lab-wire-grid">
      <div>
        <strong>Request</strong>
        <Json value={{ headers: exchange.request.headers, body: exchange.request.body }} />
      </div>
      <div>
        <strong>Observed response</strong>
        <Json value={exchange.body} />
      </div>
    </div>
  </details>;
}

export default function ToolCallLab() {
  const [mounted, setMounted] = useState(false);
  const [busy, setBusy] = useState<ActionPhase>();
  const [inspection, setInspection] = useState<LabInspection>();
  const [scenario, setScenario] = useState<LabScenario>('numbers');
  const [prediction, setPrediction] = useState<LabPrediction>();
  const [observations, setObservations] = useState<Partial<Record<LabScenario, Observation>>>({});
  const [error, setError] = useState<ActionError>();
  const active = useRef<AbortController | undefined>(undefined);

  useEffect(() => {
    setMounted(true);
    return () => { active.current?.abort(); active.current = undefined; };
  }, []);

  const reset = () => {
    active.current?.abort();
    active.current = undefined;
    setBusy(undefined);
    setInspection(undefined);
    setScenario('numbers');
    setPrediction(undefined);
    setObservations({});
    setError(undefined);
  };

  const action = async <T,>(
    phase: ActionPhase,
    task: (signal: AbortSignal) => Promise<T>,
    complete: (value: T) => void,
  ) => {
    if (!mounted || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(phase);
    setError(undefined);
    const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const value = await task(controller.signal);
      if (active.current === controller && !controller.signal.aborted) complete(value);
      if (active.current === controller && controller.signal.aborted) setError({ phase, message: 'The fixture did not answer in time. Try again.' });
    } catch (failure) {
      if (active.current === controller) {
        setError({ phase, message: controller.signal.aborted ? 'The fixture did not answer in time. Try again.'
          : failure instanceof LabError ? failure.message : 'The fixture is unavailable. Try again later.' });
      }
    } finally {
      window.clearTimeout(timer);
      if (active.current === controller) {
        active.current = undefined;
        setBusy(undefined);
      }
    }
  };

  const connect = () => {
    if (active.current) return;
    setInspection(undefined);
    setObservations({});
    setScenario('numbers');
    setPrediction(undefined);
    void action('discover', signal => inspectLab(signal), setInspection);
  };

  const chooseScenario = (value: LabScenario) => {
    setScenario(value);
    setPrediction(observations[value]?.prediction);
    setError(undefined);
  };

  const choosePrediction = (value: LabPrediction) => {
    setPrediction(value);
    setObservations(previous => ({ ...previous, [scenario]: undefined }));
    setError(undefined);
  };

  const call = () => {
    if (!inspection || !prediction || active.current) return;
    const chosen = scenario;
    const predicted = prediction;
    setObservations(previous => ({ ...previous, [chosen]: undefined }));
    void action('call', signal => exchangeLab(chosen, signal), exchange => {
      setObservations(previous => ({ ...previous, [chosen]: { prediction: predicted, exchange } }));
    });
  };

  const observed = observations[scenario];
  const actual = observed && labOutcome(observed.exchange);
  const expectedMatch = actual === LAB_SCENARIOS[scenario].expected;
  const completed = SCENARIOS.filter(key => observations[key]
    && labOutcome(observations[key]!.exchange) === LAB_SCENARIOS[key].expected).length;

  return <section className="tool-call-lab" aria-label="Live MCP tool call lab">
    <div className="lab-header">
      <div>
        <span className="lab-kicker">Hands-on lab · no account</span>
        <h3>One tool, two experiments</h3>
        <p>Discover an actual tool contract, predict what will happen, then send a fixed request to the mcptest.io echo fixture.</p>
      </div>
      <span className="lab-progress" aria-live="polite">{completed}/2 verified experiments</span>
    </div>
    <p className="lab-notice">Nothing is called until you click. Requests go only to this site’s public stateless fixture; no credentials, personal input, automatic retries or other servers.</p>
    <noscript><p>Enable JavaScript to run the lab, or read the expected results below.</p></noscript>

    {/* Embedded component headings are semantic, not article outline anchors.
        Give each lab step its own accessible region name without adding ids
        to the Markdown-derived heading outline. */}
    <section className="lab-step" aria-label="Discover and inspect">
      <h3><span className="lab-step-number">1</span> Discover and inspect</h3>
      <p>Ask <code>server/discover</code> which version the server speaks, then <code>tools/list</code> for its tool definitions. Neither request executes a tool.</p>
      <div className="lab-actions">
        <button type="button" className="btn btn-primary" onClick={connect} disabled={!mounted || Boolean(busy)}>
          {busy === 'discover' ? 'Discovering…' : error?.phase === 'discover' ? 'Retry discovery' : inspection ? 'Discover again' : 'Discover & list tools'}
        </button>
        <button type="button" className="btn btn-outline-secondary" onClick={reset} disabled={!mounted}>Reset lab</button>
      </div>
      <p className="lab-status" role="status">{busy === 'discover' ? 'Sending two discovery requests; no tool calls.' : inspection
        ? `Observed stateless MCP ${PUBLIC_FIXTURE_STATELESS_VERSION} and the add contract. No persistent session is needed.`
        : error?.phase === 'discover' ? 'Discovery did not complete. No tools were called.'
          : 'No discovery request sent yet.'}</p>
      {error?.phase === 'discover' && <p className="lab-error" role="alert">{error.message}</p>}
      {inspection && <>
        <div className="lab-wire-grid">
          <div className="lab-panel">
            <strong>Advertised input · add</strong>
            <p>Both <code>a</code> and <code>b</code> must be JSON numbers.</p>
            <Json value={inspection.inputSchema} />
          </div>
          <div className="lab-panel">
            <strong>Advertised output · add</strong>
            <p>The structured result must contain a numeric <code>sum</code>.</p>
            <Json value={inspection.outputSchema} />
          </div>
        </div>
        <WireExchange exchange={inspection.discovery} title="View server/discover exchange" />
        <WireExchange exchange={inspection.listing} title="View tools/list exchange" />
      </>}
    </section>

    <section className="lab-step" aria-label="Predict and call">
      <h3><span className="lab-step-number">2</span> Predict and call</h3>
      {!inspection && <p>Discover the live contract to unlock the experiments.</p>}
      <fieldset disabled={!mounted || !inspection || Boolean(busy)}>
        <legend>Choose the arguments</legend>
        <div className="lab-choice-grid">
          {SCENARIOS.map(key => <label key={key} className={`lab-choice${scenario === key ? ' lab-choice--selected' : ''}`}>
            <span className="lab-choice-label">
              <input type="radio" name="lab-scenario" checked={scenario === key} onChange={() => chooseScenario(key)} />
              <strong>{LAB_SCENARIOS[key].title}</strong>
            </span>
            <code className="lab-choice-args">{JSON.stringify(LAB_SCENARIOS[key].args)}</code>
            <span className="lab-choice-note">{observations[key] ? labOutcome(observations[key]!.exchange) === LAB_SCENARIOS[key].expected
              ? '✓ Observed expected behavior' : 'Unexpected behavior observed' : 'Not run'}</span>
          </label>)}
        </div>
      </fieldset>
      <fieldset className="lab-predictions" disabled={!mounted || !inspection || Boolean(busy)}>
        <legend>What do you expect the server to return?</legend>
        {PREDICTIONS.map(value => <label className="lab-prediction" key={value}>
          <input type="radio" name="lab-prediction" checked={prediction === value} onChange={() => choosePrediction(value)} />
          {LAB_OUTCOME_LABELS[value]}
        </label>)}
      </fieldset>
      <details className="lab-wire">
        <summary>Preview the exact JSON-RPC request</summary>
        <Json value={makeLabRequest(scenario).body} />
      </details>
      <button type="button" className="btn btn-primary" onClick={call}
        disabled={!mounted || !inspection || !prediction || Boolean(busy)}>
        {busy === 'call' ? 'Waiting for the tool…' : error?.phase === 'call' ? 'Retry tools/call' : 'Send tools/call'}
      </button>
      {busy === 'call' && <p className="lab-status" role="status">Sending one fixed call to the echo fixture.</p>}
      {error?.phase === 'call' && <p className="lab-error" role="alert">{error.message}</p>}
      {observed && actual && <div className="lab-observation" role="status">
        <strong>{expectedMatch
          ? observed.prediction === actual ? '✓ Your prediction matched.' : 'Your prediction differed from the observed response.'
          : 'The fixture did not return the expected lesson result.'}</strong>
        <div className="lab-wire-grid">
          <div className="lab-panel">
            <span className="lab-kicker">You predicted</span>
            <p>{LAB_OUTCOME_LABELS[observed.prediction]}</p>
          </div>
          <div className="lab-panel">
            <span className="lab-kicker">Observed · HTTP {observed.exchange.status}</span>
            <p>{LAB_OUTCOME_LABELS[actual]}</p>
          </div>
        </div>
        <p>{!expectedMatch && <strong>Expected behavior: </strong>}{LAB_SCENARIOS[scenario].explanation}</p>
        {actual === 'invalid-params' && <p>Notice that HTTP 200 does not mean the tool succeeded: the JSON-RPC <code>error</code> object reports what failed.</p>}
        {!expectedMatch && <p>This is not a verified exercise result. Inspect the wire response or try again later.</p>}
      </div>}
      {observed && <WireExchange exchange={observed.exchange} title="View actual tools/call exchange" />}
    </section>

    <section className="lab-step" aria-label="Make it a regression test">
      <h3><span className="lab-step-number">3</span> Make it a regression test</h3>
      <p>{completed === 2 ? 'You have verified both sides of the contract. ' : 'After trying both experiments, '}
        move the successful call into the playground and assert that <code>$.structuredContent.sum</code> equals <code>5</code>.</p>
      <Link className="btn btn-outline-primary" to={getServerUrl(getPublicFixtureUrl('echo-stateless'), 'streamable-http')}>Open echo fixture in Playground</Link>
      <p className="lab-next-links">Then follow the <Link to="/docs/testing-guide">testing guide</Link> and <Link to="/learn/test-remote-mcp-server-in-ci">CI release gate guide</Link>.</p>
    </section>
  </section>;
}
