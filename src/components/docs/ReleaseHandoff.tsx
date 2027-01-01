import React, { useEffect, useRef, useState } from 'react';
import type { ReleaseHandoff as Handoff } from '../../utils/releaseHandoff';

class InputError extends Error {}
type HandoffModule = typeof import('../../utils/releaseHandoff');
type Output = { handoff: Handoff; markdown: string; limitations: readonly string[] };

const ReleaseHandoff = () => {
  const [mounted, setMounted] = useState(false);
  const [baseline, setBaseline] = useState<File>();
  const [candidate, setCandidate] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [output, setOutput] = useState<Output>();
  const generation = useRef(0);

  useEffect(() => {
    setMounted(true);
    return () => { generation.current += 1; };
  }, []);

  const reset = () => {
    generation.current += 1;
    setBusy(false);
    setOutput(undefined);
    setError('');
  };

  const readFile = async (file: File, source: string, module: HandoffModule) => {
    if (file.size > module.MAX_HANDOFF_BYTES) throw new InputError(`${source}: report exceeds the 1 MiB file limit.`);
    let json: string;
    try { json = await file.text(); }
    catch { throw new InputError(`${source}: file could not be read. Choose it again.`); }
    try { return module.readHandoffReport(json); }
    catch (failure) {
      // The reader only emits fixed validation errors, never a validator's input.
      if (failure instanceof module.HandoffReadError) throw new InputError(`${source}: ${failure.message}`);
      throw failure;
    }
  };

  const compare = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!baseline || !candidate || busy) return;
    reset();
    const attempt = generation.current;
    setBusy(true);
    try {
      const module = await import('../../utils/releaseHandoff');
      const before = await readFile(baseline, 'Baseline', module);
      const after = await readFile(candidate, 'Candidate', module);
      if (attempt !== generation.current) return;
      const handoff = module.createReleaseHandoff(before, after);
      setOutput({ handoff, markdown: module.releaseHandoffMarkdown(handoff), limitations: module.HANDOFF_LIMITATIONS });
    } catch (failure) {
      if (attempt === generation.current) {
        // Unexpected import/diff failures may contain raw report data or URLs.
        setError(failure instanceof InputError
          ? failure.message : 'Could not build the handoff. Try again with two current JSON reports.');
      }
    } finally {
      if (attempt === generation.current) setBusy(false);
    }
  };

  const download = () => {
    if (!output) return;
    const url = URL.createObjectURL(new Blob([output.markdown], { type: 'text/markdown;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'mcptest-release-handoff.md';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="p-3" aria-label="Release handoff builder">
      <form onSubmit={compare}>
        <p>Choose the older release as your baseline and the new report as your candidate. JSON only, up to 1 MiB per file.</p>
        <p className="text-muted">Files stay in this browser; no login, upload, or request to either endpoint. File contents are not stored.</p>
        <div className="mb-3">
          <label htmlFor="handoff-baseline" className="form-label">Baseline report</label>
          <input id="handoff-baseline" className="form-control" type="file" accept=".json,application/json" disabled={!mounted}
            onChange={event => { reset(); setBaseline(event.target.files?.[0]); }} />
        </div>
        <div className="mb-3">
          <label htmlFor="handoff-candidate" className="form-label">Candidate report</label>
          <input id="handoff-candidate" className="form-control" type="file" accept=".json,application/json" disabled={!mounted}
            onChange={event => { reset(); setCandidate(event.target.files?.[0]); }} />
        </div>
        <button type="submit" className="btn btn-primary" disabled={!baseline || !candidate || busy}>
          {busy ? 'Building handoff…' : 'Build handoff'}
        </button>
        <button type="reset" className="btn btn-outline-secondary ms-2" disabled={!mounted}
          onClick={() => { reset(); setBaseline(undefined); setCandidate(undefined); }}>Clear</button>
        {error && <p className="mt-3 mb-0" role="alert">{error}</p>}
      </form>
      <p className="visually-hidden" role="status">{busy ? 'Building handoff' : output ? 'Handoff ready. Review results below.' : ''}</p>
      {output && <section className="mt-4" aria-label="Release handoff result">
        <h2>Release handoff</h2>
        <p>{output.handoff.endpointRelation}</p>
        <table className="table table-sm" style={{ tableLayout: 'fixed', overflowWrap: 'anywhere' }}>
          <thead><tr><th scope="col">Evidence</th><th scope="col">Baseline</th><th scope="col">Candidate</th></tr></thead>
          <tbody>
            {output.handoff.rows.map(row => <tr key={row.label}>
              <th scope="row">{row.label}</th><td>{row.baseline}</td><td>{row.candidate}</td>
            </tr>)}
          </tbody>
        </table>
        <h3>Change summary</h3>
        <p>{output.handoff.comparison}</p>
        {output.handoff.counts && <ul>
          {output.handoff.counts.map(({ label, count }) => <li key={label}>{label}: {count}</li>)}
        </ul>}
        <h3>Limits of this evidence</h3>
        <ul>{output.limitations.map(note => <li key={note}>{note}</li>)}</ul>
        <button type="button" className="btn btn-outline-primary" onClick={download}>Download Markdown handoff</button>
      </section>}
    </section>
  );
};

export default ReleaseHandoff;
