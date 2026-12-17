import React, { useRef, useEffect, useMemo, useState } from 'react';
import { Space, SpaceCard, SelectedTool, ResourceTemplate, LogEntry } from '../types'; // Import necessary types including LogEntry
import McpResponseDisplay from './McpResponseDisplay';
import { filterLogRows, indexLogRows } from '../utils/logFilters';
import './ResponsePanel.css';

interface ResponsePanelProps {
  responses: LogEntry[];
  autoScroll: boolean;
  setAutoScroll: (autoScroll: boolean) => void;
  handleClearResponse: () => void;
  isConnected: boolean;
  // Props for "Add to Dashboard"
  spaces: Space[];
  onAddCardToSpace: (spaceId: string, cardData: Omit<SpaceCard, 'id'>) => void;
  // Context needed to create a card
  serverUrl: string;
  selectedTool: SelectedTool | null;
  selectedResourceTemplate: ResourceTemplate | null;
  toolParams: Record<string, any>;
  resourceArgs: Record<string, any>;
  onRunAgain?: (callContext: LogEntry['callContext']) => void;
  useProxy?: boolean;
}

const ResponsePanel: React.FC<ResponsePanelProps> = ({
  responses,
  autoScroll,
  setAutoScroll,
  handleClearResponse,
  isConnected,
  spaces,
  onAddCardToSpace,
  serverUrl,
  selectedTool,
  selectedResourceTemplate,
  toolParams,
  resourceArgs,
  onRunAgain,
  useProxy,
}) => {
  const responseAreaRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [errorsOnly, setErrorsOnly] = useState(false);
  const filtersActive = Boolean(search.trim() || errorsOnly);
  const logRows = useMemo(() => indexLogRows(responses), [responses]);
  const shownRows = useMemo(() => filterLogRows(logRows, search, errorsOnly), [logRows, search, errorsOnly]);
  const emptyMessage = responses.length === 0
    ? 'Logs and events will appear here.'
    : logRows.length === 0
      ? 'No log entries to display.'
      : 'No logs match these filters.';
  const resetFilters = () => {
    setSearch('');
    setErrorsOnly(false);
    searchInputRef.current?.focus();
  };

  useEffect(() => {
    if (autoScroll && responseAreaRef.current) {
      responseAreaRef.current.scrollTop = responseAreaRef.current.scrollHeight;
    }
  }, [shownRows, autoScroll]);

  // --- Add to Dashboard Button/Dropdown Component ---
  const AddToSpaceControl: React.FC<{ logEntry: LogEntry }> = ({ logEntry }) => {
    const contextType = logEntry.type.toLowerCase() === 'tool_result' ? 'tool' : 'resource';
    // Use callContext if available, otherwise fallback to current selection
    const contextName = logEntry.callContext?.name ?? (contextType === 'tool' ? selectedTool?.name : selectedResourceTemplate?.uriTemplate);
    const contextParams = logEntry.callContext?.params ?? (contextType === 'tool' ? toolParams : resourceArgs);
    const contextServerUrl = logEntry.callContext?.serverUrl ?? serverUrl;


    if (!contextName || !contextServerUrl) {
      console.warn("AddToSpaceControl: Missing contextName or serverUrl", { contextName, contextServerUrl, logEntry });
      return null;
    }

    const cardData: Omit<SpaceCard, 'id'> = {
      title: contextName, // Default title
      serverUrl: contextServerUrl,
      type: contextType,
      name: contextName,
      params: contextParams,
      useProxy: useProxy, // This now correctly represents isProxied state
    };

    const handleAddToSpace = (spaceId: string) => {
      onAddCardToSpace(spaceId, cardData);
    };

    if (spaces.length === 0) {
      return <span className="ms-2 text-muted small">(No dashboards)</span>; // Indicate no dashboards available
    }

    if (spaces.length === 1) {
      return (
        <button
          className="btn btn-sm btn-ghost flex-shrink-0"
          style={{ fontSize: '0.8rem', padding: '0.2rem 0.4rem' }}
          title={`Add to dashboard: ${spaces[0].name}`}
          onClick={() => handleAddToSpace(spaces[0].id)}
        >
          <i className="bi bi-plus-square me-1" aria-hidden="true"></i>Add to dashboard
        </button>
      );
    }

    return (
      <div className="dropdown d-inline-block flex-shrink-0">
        <button
          className="btn btn-sm btn-ghost dropdown-toggle"
          style={{ fontSize: '0.8rem', padding: '0.2rem 0.4rem' }}
          type="button"
          id={`dropdownAddToSpace-${logEntry.timestamp}-${logEntry.id ?? 'fallback'}`}
          data-bs-toggle="dropdown"
          aria-expanded="false"
          title="Add to Dashboard..."
        >
           <i className="bi bi-plus-square me-1" aria-hidden="true"></i>Add to dashboard
        </button>
        <ul className="dropdown-menu dropdown-menu-sm" aria-labelledby={`dropdownAddToSpace-${logEntry.timestamp}-${logEntry.id ?? 'fallback'}`}>
          {spaces.map(space => (
            <li key={space.id}>
              <button className="dropdown-item" type="button" onClick={() => handleAddToSpace(space.id)}>
                {space.name}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  };

  // --- Main Render ---
  return (
    <div className="h-100 d-flex flex-column">
      <div className="log-filter-controls p-2 border-bottom" role="group" aria-label="Filter logs">
        <label className="log-filter-search">
          <span className="visually-hidden">Search logs by method or name</span>
          <input
            ref={searchInputRef}
            type="search"
            className="form-control form-control-sm"
            placeholder="Search method or tool"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="log-filter-errors small">
          <input
            className="form-check-input"
            type="checkbox"
            checked={errorsOnly}
            onChange={(event) => setErrorsOnly(event.target.checked)}
          />
          Errors only
        </label>
        {filtersActive && (
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={resetFilters}>
            Reset filters
          </button>
        )}
      </div>
      <p className="visually-hidden" role="status">
        {shownRows.length === 0 ? emptyMessage : `Showing ${shownRows.length} of ${logRows.length} log entries.`}
      </p>
      <div className="log-panel-scroll flex-grow-1 p-0">
        <div
          id="responseArea"
          ref={responseAreaRef}
          className="response-area p-2 h-100"
          style={{ overflowY: 'auto', fontFamily: 'monospace', fontSize: '0.85rem' }}
        >
          {shownRows.length === 0 ? (
            <p className="text-muted p-2">{emptyMessage}</p>
          ) : shownRows.map(({ entry: item, index, isFault }) => {
            const type = item.type.toLowerCase();
            const canUseResultActions = isConnected && (type === 'tool_result' || type === 'resource_result');
            return (
              <div key={`${item.timestamp}-${index}`} className="mb-2">
                <McpResponseDisplay
                  logEntry={item}
                  showTimestamp={true}
                  isFault={isFault}
                  addToSpaceButton={canUseResultActions ? <AddToSpaceControl logEntry={item} /> : undefined}
                  showExcerpt={true}
                  onRunAgain={canUseResultActions && onRunAgain && item.callContext ? () => onRunAgain(item.callContext) : undefined}
                />
              </div>
            );
          })}
        </div>
      </div>
      <div className="p-2 border-top flex-shrink-0">
        <button
          id="clearResponseBtn"
          className="btn btn-sm btn-outline-secondary"
          onClick={handleClearResponse}
          disabled={responses.length === 0}
        >
          Clear Logs
        </button>
      </div>
    </div>
  );
};

export default ResponsePanel;
