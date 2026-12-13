import React from 'react';
import './ConnectedGuide.css';

/**
 * The idle workspace. First-time visitors also see the order of operations;
 * anyone who has connected before or called a tool already knows it.
 */
export const AwaitingConnectionPanel: React.FC<{ showSteps?: boolean }> = ({ showSteps = false }) => (
  <section className="awaiting-connection-panel" aria-labelledby="awaiting-connection-title">
    <div className="awaiting-connection-empty">
      <span className="awaiting-connection-icon" aria-hidden="true">
        <i className="bi bi-terminal"></i>
      </span>
      <div>
        <h2 id="awaiting-connection-title">Awaiting connection</h2>
        <p>Connect a server and its capabilities, requests, and output will appear here.</p>
        {showSteps ? <ol className="workspace-tour" aria-label="What happens next">
          <li><strong>Server capabilities</strong>See which tools, resources and prompts the server offers.</li>
          <li><strong>Inspector</strong>Fill in a tool’s inputs and compare the result with its JSON-RPC response.</li>
          <li><strong>Connection logs</strong>Check the exchange for errors before sharing a redacted report.</li>
        </ol> : (
          <ul className="workspace-areas" aria-label="Workspace sections">
            <li>Server capabilities</li>
            <li>Inspector</li>
            <li>Connection logs</li>
          </ul>
        )}
      </div>
    </div>
  </section>
);
