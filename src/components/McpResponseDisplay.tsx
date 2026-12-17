import JsonCode from './JsonCode';
import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { LogEntry } from '../types'; // Import the full LogEntry type

const markdownRemarkPlugins = [remarkGfm, remarkBreaks];

interface McpResponseDisplayProps {
  logEntry: Partial<LogEntry>; // Accept partial LogEntry, as cards won't have all fields
  className?: string; // Optional additional class names
  showTimestamp?: boolean; // Add flag to control timestamp visibility
  addToSpaceButton?: React.ReactNode; // Optional add to dashboard button
  spacesMode?: boolean; // Flag to enable spaces mode (simplified display)
  toolName?: string; // Optional tool name override for spaces mode
  showExcerpt?: boolean; // Flag to control whether to show excerpts by default
  onRunAgain?: () => void; // Optional callback for "Run again" button
  hideControls?: boolean; // Hide expand/fullscreen controls in spaces mode
  forceExpanded?: boolean; // Force expanded state from parent
  isFault?: boolean; // Logs can classify structured errors independently of the entry type.
}

export const getPrimaryResultData = (itemType: string, data: unknown): unknown => {
  if (!Array.isArray(data) || data.length !== 1) return data;

  const firstPart = data[0];
  if (!firstPart || typeof firstPart !== 'object') return data;
  if ('text' in firstPart && typeof firstPart.text === 'string') {
    if (itemType === 'resource_result' || ('type' in firstPart && firstPart.type === 'text')) {
      return firstPart.text;
    }
  }

  return data;
};

const McpResponseDisplay: React.FC<McpResponseDisplayProps> = ({
  logEntry,
  className = '',
  showTimestamp = true, // Default to showing timestamp
  addToSpaceButton,
  spacesMode = false, // Default to regular mode
  toolName: propToolName,
  showExcerpt = false, // Default to full content
  onRunAgain,
  hideControls = false,
  forceExpanded = false,
  isFault = false,
}) => {
  // Function to create excerpt from content (first 100 chars + last 100 chars)
  const createExcerpt = (content: string): string => {
    if (content.length <= 200) {
      return content; // No need to truncate if content is short
    }
    const firstPart = content.substring(0, 100);
    const lastPart = content.substring(content.length - 100);
    return `${firstPart}...${lastPart}`;
  };

  let textContent = ''; // Holds the plain text representation IF HTML fails or isn't used
  let markdownContent: string | null = null;
  let isJson = false; // Flag to check if content is JSON
  let entryClassName = `response-entry ${className}`;
  let title = logEntry.type || 'Unknown Entry';
  const itemType = logEntry.type?.toLowerCase() ?? '';
  const isResultType = itemType === 'tool_result' || itemType === 'resource_result';
  const dataForDisplay = isResultType
    ? getPrimaryResultData(itemType, logEntry.data)
    : logEntry.data;

  // Stringify data *after* potential extraction, handle null/undefined
  const dataString = typeof dataForDisplay === 'string' ? dataForDisplay : JSON.stringify(dataForDisplay ?? '', null, 2);

  try {
    // Check for JSON content first
    try {
        const parsed = JSON.parse(dataString);
        // It's valid JSON, let's pretty-print it
        textContent = JSON.stringify(parsed, null, 2);
        isJson = true;
    } catch (jsonError) {
        // Not JSON, continue with normal processing
        isJson = false;
    }

    if (!isJson) {
        // --- Determine Base Content and Class (for non-HTML display or titles) ---
        // (This part mostly sets up textContent as a fallback)
    if (itemType === 'sse_parsed' || itemType === 'sse_raw' || itemType === 'sse_event') {
         textContent = `[Server Message${logEntry.event ? ` (${logEntry.event})`:''}${logEntry.eventId ? ` #${logEntry.eventId}`:''}] ${dataString}`;
         title = `Server Message ${logEntry.event || ''} ${logEntry.eventId || ''}`;
         if (itemType === 'sse_raw') entryClassName += ' text-muted';
         if (itemType === 'sse_parsed') {
             try {
                 const parsed = typeof logEntry.data === 'string' ? JSON.parse(logEntry.data) : logEntry.data;
                 if (parsed?.error) entryClassName += ' error-message';
             } catch { /* ignore */ }
         }
    } else if (itemType === 'request') {
        textContent = `[SENT #${logEntry.id ?? 'N/A'}] ${logEntry.method}(${JSON.stringify(logEntry.params || {})}`;
        title = `Request ${logEntry.id ?? 'N/A'}`;
        entryClassName += ' text-muted';
    } else if (itemType === 'response') {
        let responseData = typeof logEntry.data === 'string' ? {} : logEntry.data;
        try { if(typeof logEntry.data === 'string') responseData = JSON.parse(logEntry.data); } catch { /* ignore */ }
        textContent = `[RECV #${(responseData as any)?.id ?? logEntry.id ?? 'N/A'}] ${dataString}`;
        if ((responseData as any)?.error) entryClassName += ' error-message';
        title = `Response ${(responseData as any)?.id ?? logEntry.id ?? 'N/A'}`;
        entryClassName += ' success-message';
    } else if (isResultType) {
        entryClassName += ' success-message';
        title = `${logEntry.type} Result`;
        // Fallback text content is the extracted/stringified data
        textContent = dataString;
    } else if (itemType === 'error') {
        entryClassName += ' error-message';
        // Show the error message as-is without [ERROR] prefix
        textContent = dataString;
        title = 'Error';
    } else if (itemType === 'warning') {
        entryClassName += ' warning-message';
        textContent = `[WARN] ${dataString}`;
        title = 'Warning';
    } else if (itemType === 'info' || itemType.startsWith('notification')) {
         entryClassName += ' info-message';
         textContent = `[INFO] ${dataString}`;
         title = 'Info/Notification';
    } else {
         textContent = `[${logEntry.type?.toUpperCase() ?? 'UNKNOWN'}] ${dataString}`;
    }

    if (!isJson) {
        if (isResultType) {
            // Preserve raw server text (including code indentation) unless it
            // explicitly uses Markdown formatting.
            const hasMarkdown = /(^|\n) {0,3}(?:#{1,6}\s|```|~~~|[-*+]\s|\d+\.\s|>\s)|\*\*[^*]+\*\*|__[^_]+__|`[^`\n]+`|\[[^\]]+\]\([^)]+\)/.test(dataString);
            markdownContent = hasMarkdown ? dataString : null;
        } else if (itemType === 'error') {
            // Ensure errors are displayed plainly, not converted
            markdownContent = null;
        }
    }
    }

  } catch (e) {
      console.error("Error processing log entry data:", e);
      textContent = "[Render Error]";
      entryClassName += ' error-message';
      markdownContent = null;
  }

  const renderedMarkdown = markdownContent !== null ? (
    <div className="event-data markdown-content">
      <ReactMarkdown remarkPlugins={markdownRemarkPlugins} skipHtml>
        {markdownContent}
      </ReactMarkdown>
    </div>
  ) : null;

  // Determine badge class based on type
  let badgeClass = 'bg-secondary';
  if (isFault || itemType === 'error') badgeClass = 'bg-danger';
  else if (isResultType || itemType === 'response') badgeClass = 'bg-success';
  else if (itemType === 'warning') badgeClass = 'bg-warning text-dark';
  else if (itemType === 'info' || itemType.startsWith('notification')) badgeClass = 'bg-info text-dark';
  else if (itemType === 'request' || itemType.includes('sse')) badgeClass = 'bg-light text-dark border';

  // --- Final Rendering ---
  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  
  const toolName = propToolName || logEntry.callContext?.name || 'Unknown Tool';
  const serverUrl = logEntry.callContext?.serverUrl || 'Unknown Server';
  const params = logEntry.callContext?.params || {};
  
  // Spaces mode: simplified display with only content and controls
  if (spacesMode && isResultType) {
    const effectiveExpanded = forceExpanded;
    
    return (
      <div className={`${entryClassName} spaces-mode`} title={title}>
        {/* Content section without expand/collapse and fullscreen controls */}
        <div className="tool-result-content">
          <div 
            className="event-data-wrapper"
            style={{ 
              maxHeight: effectiveExpanded ? 'none' : '300px',
              overflowY: effectiveExpanded ? 'visible' : 'auto'
            }}
          >
            {isJson ? (
                <pre><JsonCode text={textContent || ''} /></pre>
            ) : renderedMarkdown !== null ? (
              renderedMarkdown
            ) : (
              <span className="event-data" style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--font-family-mono)', fontSize: '12.5px', lineHeight: 1.625 }}>{textContent}</span>
            )}
          </div>
        </div>
      </div>
    );
  }
  
  // Regular mode: full display with timestamps, badges, details, etc.
  return (
    <div className={entryClassName} title={title}>
      {/* First row: timestamp, type badge with tool name, details button, and add to dashboard button */}
      <div className="d-flex align-items-center justify-content-between mb-1">
        <div className="d-flex align-items-center">
          {showTimestamp && logEntry.timestamp && <span className="event-timestamp me-2">{logEntry.timestamp}</span>}
          {logEntry.type && (
            <div className="d-flex align-items-center">
              <span className={`badge rounded-pill ${badgeClass} small me-2`}>{logEntry.type}{isFault && itemType !== 'error' ? ' · error' : ''}</span>
              {isResultType && (
                <>
                  <span className="text-muted small me-2">{toolName}</span>
                  <button
                    className="btn btn-sm btn-outline-secondary me-2"
                    style={{ fontSize: '0.8rem', padding: '0.2rem 0.4rem' }}
                    onClick={() => setIsDetailsExpanded(!isDetailsExpanded)}
                    title="Show/hide details"
                  >
                    <i className={`bi bi-chevron-${isDetailsExpanded ? 'up' : 'down'}`}></i>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      
      {/* Details section (expandable for tool results) */}
      {isResultType && isDetailsExpanded && (
        <div className="details-section mb-2 p-2 bg-light border rounded small">
          <div className="row g-2">
            <div className="col-12">
              <strong>Server:</strong> <span className="text-muted">{serverUrl}</span>
            </div>
            {Object.keys(params).length > 0 && (
              <div className="col-12">
                <strong>Parameters:</strong>
                <pre className="mt-1 mb-0 p-2 border rounded" style={{ fontSize: '0.7rem', backgroundColor: 'var(--card-bg-secondary)', color: 'var(--text-color)' }}>
                  {JSON.stringify(params, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
      
      {/* Content section with expand/collapse and fullscreen for tool results */}
      {isResultType ? (
        <div className="tool-result-content">
          <div className="d-flex align-items-center justify-content-between mb-1">
            <span className="small text-muted">Output</span>
            {/* Spaced actions: related, but each one stands on its own */}
            <div className="result-actions">
              {onRunAgain && (
                <button
                  className="btn btn-sm btn-outline-primary"
                  style={{ fontSize: '0.8rem', padding: '0.2rem 0.4rem' }}
                  onClick={onRunAgain}
                  title="Run again"
                >
                  <i className="bi bi-arrow-clockwise"></i> Run again
                </button>
              )}
              {addToSpaceButton}
              <button
                className="btn btn-sm btn-ghost"
                style={{ fontSize: '0.8rem', padding: '0.2rem 0.4rem' }}
                onClick={() => setIsFullscreen(true)}
                title="Fullscreen"
                aria-label="View result in fullscreen"
              >
                <i className="bi bi-arrows-fullscreen"></i>
              </button>
            </div>
          </div>
          <div 
            className="event-data-wrapper border rounded p-2"
            style={{ 
              maxHeight: 'none', 
              overflowY: 'visible'
            }}
          >
            {isJson ? (
                <pre><JsonCode text={textContent || ''} /></pre>
            ) : renderedMarkdown !== null ? (
              renderedMarkdown
            ) : (
              <span className="event-data" style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--font-family-mono)', fontSize: '12.5px', lineHeight: 1.625 }}>{textContent}</span>
            )}
          </div>
        </div>
      ) : (
        /* Regular content for non-result types */
        <div className="event-data-wrapper">
          {isJson ? (
              <pre><JsonCode text={textContent || ''} /></pre>
          ) : renderedMarkdown !== null ? (
            renderedMarkdown
          ) : (
            <span className="event-data" style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--font-family-mono)', fontSize: '12.5px', lineHeight: 1.625 }}>{textContent}</span>
          )}
        </div>
      )}
      
      {/* Fullscreen modal */}
      {isFullscreen && (
        <div className="modal show d-block" tabIndex={-1} style={{ backgroundColor: 'rgba(0,0,0,0.8)' }}>
          <div className="modal-dialog modal-fullscreen">
            <div className="modal-content">
              <div className="modal-header">
                <h5 className="modal-title">{toolName} - Output</h5>
                <button
                  type="button"
                  className="btn-close"
                  onClick={() => setIsFullscreen(false)}
                ></button>
              </div>
              <div className="modal-body p-3" style={{ fontFamily: 'monospace', fontSize: '0.85rem' }}>
                {isJson ? (
                    <pre><JsonCode text={textContent || ''} /></pre>
                ) : renderedMarkdown !== null ? (
                  renderedMarkdown
                ) : (
                  <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--font-family-mono)', fontSize: '12.5px', lineHeight: 1.625 }}>{textContent}</pre>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default McpResponseDisplay;
