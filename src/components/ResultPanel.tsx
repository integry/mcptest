import React from 'react';
import NextStepsStrip from './NextStepsStrip';
import { LogEntry, Space, SpaceCard, SelectedTool, ResourceTemplate } from '../types';
import ToolResultView from './ToolResultView';
import FailureGuidanceSummary, { FailureLearnLink } from './FailureGuidance';
import { getCallGuidance } from '../utils/connectionGuidance';
import './ConnectedGuide.css';

interface ResultPanelProps {
  callHistoryCount?: number;
  onOpenHistory?: () => void;
  lastResult: LogEntry | null;
  isConnected: boolean;
  serverUrl?: string;
  spaces: Space[];
  onAddCardToSpace: (spaceId: string, cardData: Omit<SpaceCard, 'id'>) => void;
  selectedTool: SelectedTool | null;
  selectedResourceTemplate: ResourceTemplate | null;
  toolParams: Record<string, any>;
  resourceArgs: Record<string, any>;
  /** Set after a successful live run while optional release guidance is active. */
  shareReportHref?: string;
  /** The scrolling result region; focus moves here after a call. */
  controlsTarget?: HTMLElement | null;
  resultRef?: React.Ref<HTMLDivElement>;
}

/** A failed call (no result at all): plain guidance first, then the raw error. */
const CallFailure: React.FC<{ entry: LogEntry }> = ({ entry }) => {
  const message = typeof entry.data === 'string' ? entry.data : JSON.stringify(entry.data);
  const guidance = getCallGuidance({ message });
  return (
    <section className="call-failure alert alert-danger" aria-label="Call failed" data-guidance-id={guidance.id}>
      <FailureGuidanceSummary guidance={guidance} />
      <p className="failure-technical-label">Technical detail</p>
      <pre className="call-failure-detail"><code>{message}</code></pre>
      <FailureLearnLink guidance={guidance} />
    </section>
  );
};

const ResultPanel: React.FC<ResultPanelProps> = ({
  lastResult,
  isConnected,
  shareReportHref,
  resultRef,
  controlsTarget,
  serverUrl,
  callHistoryCount = 0,
  onOpenHistory,
}) => {
  return (
    <div className={`h-100 d-flex flex-column result-scroll-frame ${!isConnected ? 'panel-deactivated' : ''}`}>
      <div className="p-3 flex-grow-1 overflow-auto result-region" ref={resultRef} tabIndex={-1} role="region" aria-label="Last result">
        {lastResult ? (
          <>
            {lastResult.type === 'error' ? <CallFailure entry={lastResult} /> : <ToolResultView logEntry={lastResult} controlsTarget={controlsTarget} />}
            {isConnected && serverUrl && shareReportHref
              && lastResult.type === 'tool_result' && lastResult.toolCall?.result.isError !== true
              && <NextStepsStrip endpoint={serverUrl} reportHref={shareReportHref} />}
          </>
        ) : (
          <div className="result-empty-state">
            <p className="result-empty-title">{callHistoryCount > 0 ? 'No result selected' : 'No calls yet'}</p>
            {callHistoryCount > 0 && onOpenHistory && (
              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={onOpenHistory}>
                Open History ({callHistoryCount})
              </button>
            )}
            <p>
              Run a tool and its result appears here: structured content when the tool returns it,
              the content blocks a model reads, and the raw JSON-RPC response.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default ResultPanel;
