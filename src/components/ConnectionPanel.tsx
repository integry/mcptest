import ActionIcon from './ActionIcon';
import React, { useState, useEffect } from 'react';
import type { ProtocolEra } from '@modelcontextprotocol/client';
import ConnectionErrorCard from './ConnectionErrorCard';
import ConnectionProgress from './ConnectionProgress';
import type { ConnectionStage } from '../utils/connectionStages';
import { TransportType } from '../types';
import type { CatalogAuthType } from '../types/catalog';
import { getServerUrl } from '../utils/urlUtils';
import { useShare } from '../hooks/useShare';
import { useAuth } from '../context/AuthContext';
import type {
  ConnectionErrorDetails,
  DiagnosticTransportEvidence,
} from '../utils/connectionDiagnostics';

// List of suggested servers to randomly select from
const SUGGESTED_SERVERS = [
  'mcp.context7.com',
  'mcp.deepwiki.com',
  'mcp.api.coingecko.com'
];

interface ConnectionPanelProps {
  serverUrl: string;
  setServerUrl: (url: string) => void;
  connectionStatus: string;
  transportType: TransportType | null;
  protocolEra: ProtocolEra | null;
  protocolVersion: string | null;
  isConnecting: boolean;
  isConnected: boolean;
  isDisconnected: boolean;
  connectionStartTime: Date | null;
  recentServers: string[];
  handleConnect: () => void;
  handleDisconnect: () => void;
  handleAbortConnection: () => void;
  connectionError?: ConnectionErrorDetails | null;
  clearConnectionError?: () => void;
  useProxy?: boolean;
  setUseProxy?: (useProxy: boolean) => void;
  isProxied?: boolean; // New prop
  isAuthFlowActive?: boolean;
  oauthProgress?: string;
  oauthUserInfo?: any; // User info from OAuth
  isOAuthConnection?: boolean; // Whether current connection uses OAuth
  catalogAuthType?: CatalogAuthType;
  diagnosticTransport?: DiagnosticTransportEvidence;
  credentialHeader?: string;
  credentialValue?: string;
  setCredentialValue?: (value: string) => void;
  credentialInputId?: string;
  autoFocusUrl?: boolean;
  /** Stages of the current or last attempt, shown while connecting and after a failure. */
  connectionStages?: readonly ConnectionStage[];
  /** Rendered as the body of the connected card. */
  connectedSummary?: React.ReactNode | ((actions: React.ReactNode) => React.ReactNode);
  connectionActions?: React.ReactNode;
  showConnectionShare?: boolean;
  /** Starts with the "Advanced options" disclosure open (a landing page's Advanced options control). */
  defaultAdvancedOpen?: boolean;
}

const ConnectionPanel: React.FC<ConnectionPanelProps> = ({
  serverUrl,
  setServerUrl,
  connectionStatus,
  transportType,
  protocolEra,
  protocolVersion,
  isConnecting,
  isConnected,
  isDisconnected,
  connectionStartTime,
  recentServers,
  handleConnect,
  handleDisconnect,
  handleAbortConnection,
  connectionError,
  clearConnectionError,
  useProxy,
  setUseProxy,
  isProxied, // Destructure new prop
  isAuthFlowActive,
  oauthProgress,
  oauthUserInfo,
  isOAuthConnection,
  catalogAuthType,
  diagnosticTransport,
  credentialHeader,
  credentialValue = '',
  setCredentialValue,
  credentialInputId = 'catalog-credential',
  autoFocusUrl = false,
  connectionStages,
  connectedSummary,
  connectionActions,
  showConnectionShare = true,
  defaultAdvancedOpen = false,
}) => {
  const routeHintId = React.useId();
  const [connectionTimer, setConnectionTimer] = useState(0);
  const [placeholder] = useState(() => {
    const randomIndex = Math.floor(Math.random() * SUGGESTED_SERVERS.length);
    return SUGGESTED_SERVERS[randomIndex];
  });
  const [showUserInfoModal, setShowUserInfoModal] = useState(false);
  const { share, shareStatus, shareMessage } = useShare();
  const { currentUser, loading: authLoading } = useAuth();
  const requiresCatalogCredential = catalogAuthType === 'api-key' || catalogAuthType === 'bearer-token';
  const connectionStatusClass = isConnected
    ? 'success'
    : connectionStatus === 'Error'
      ? 'danger'
      : connectionStatus.startsWith('Connecting')
        ? 'warning text-dark'
        : 'secondary';

  // Update timer every second while connecting
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isConnecting && connectionStartTime) {
      interval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - connectionStartTime.getTime()) / 1000);
        setConnectionTimer(elapsed);
      }, 1000);
    } else {
      setConnectionTimer(0);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isConnecting, connectionStartTime]);

  // Handle share button click
  const handleShareConnection = () => {
    if (!serverUrl) return;
    
    // Normalize the server URL - remove protocol if present
    const normalizedUrl = serverUrl.replace(/^https?:\/\//, '');
    
    // Determine transport method based on transportType
    const transportMethod = transportType ?? undefined;
    
    // Generate share URL
    const shareUrl = `${window.location.origin}${getServerUrl(normalizedUrl, transportMethod)}`;
    
    share({
      url: shareUrl,
      title: `MCP Connection: ${serverUrl}`,
      text: `Connect to MCP server at ${serverUrl}`,
    });
  };
  // Debug OAuth state
  useEffect(() => {
    console.log('[ConnectionPanel Debug] OAuth state:', {
      isConnected,
      isAuthFlowActive,
      oauthUserInfo,
      oauthProgress,
      isOAuthConnection
    });
  }, [isConnected, isAuthFlowActive, oauthUserInfo, oauthProgress, isOAuthConnection]);

  const connectedControls = (
    <div className="connection-details d-flex align-items-center gap-2" aria-label="Negotiated connection details">
      {isOAuthConnection && (
        <div className="d-flex align-items-center gap-1">
          <button
            type="button"
            className="btn btn-sm btn-link text-decoration-none p-0"
            onClick={() => setShowUserInfoModal(true)}
            title={oauthUserInfo ? "View detailed OAuth user info" : "View OAuth session info"}
            aria-label={oauthUserInfo ? "View detailed OAuth user info" : "View OAuth session info"}
          >
            <ActionIcon name="info" />
          </button>
        </div>
      )}
      {showConnectionShare && <div className="position-relative">
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          onClick={handleShareConnection}
          title="Share server link"
          aria-label="Share server link"
          disabled={shareStatus !== 'idle'}
        >
          {shareStatus === 'success' ? <i className="bi bi-check-lg" aria-hidden="true"></i> : <ActionIcon name="share" />} Share server
        </button>
        {shareStatus !== 'idle' && (
          <div className="notification-tooltip" aria-live="polite">
            {shareMessage}
          </div>
        )}
      </div>}
      <button
        id="disconnectBtn"
        className="btn btn-sm btn-outline-secondary connected-disconnect"
        onClick={handleDisconnect}
        disabled={isConnecting}
      >
        <i className="bi bi-plug" aria-hidden="true" /> Disconnect
      </button>
    </div>
  );

  // Return JSX directly without outer parentheses
  return (
    <>
      <div className={`card connection-console ${isConnected ? 'connection-console--connected' : ''}`}>
      <div className="card-header d-flex justify-content-between align-items-center">
        <div className="connection-heading">
          {isConnected && (typeof connectedSummary === 'function' ? connectedSummary(connectedControls) : connectedSummary)}
          {isConnected && connectionActions}
          <div className={`connection-title-row ${isConnected && connectedSummary ? 'visually-hidden' : ''}`}>
            <h2 className="mb-0">{isConnected ? 'MCP connection ready' : 'Connect a remote endpoint'}</h2>
            {!isConnected && (
              <span id="connectionStatus" className={`badge bg-${connectionStatusClass}`} aria-live="polite">
                {connectionStatus}
              </span>
            )}
          </div>
          {isConnected && !connectedSummary && <code className="connection-endpoint" title={serverUrl}>{serverUrl}</code>}
        </div>
        {isConnected && typeof connectedSummary !== 'function' && connectedControls}
      </div>
      {!isConnected && (
      <div className="card-body">
        <div className="mb-3">
          <label htmlFor="serverUrl" className="form-label">MCP endpoint URL</label>
          <div className="input-group">
            <input
              type="text"
              className="form-control"
              id="serverUrl"
              placeholder={`https://${placeholder}/mcp`}
              inputMode="url"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby={routeHintId}
              value={serverUrl}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setServerUrl(e.target.value)}
              onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                if (e.key === 'Enter' && !isConnecting && serverUrl && !isConnected && (!requiresCatalogCredential || credentialValue.trim())) {
                  e.preventDefault();
                  handleConnect();
                }
              }}
              disabled={isConnecting || isConnected}
              list={isConnected ? undefined : "recentServersList"}
              readOnly={isConnected}
              autoFocus={autoFocusUrl}
            />
            {isConnected ? (
               <button
                 id="disconnectBtn"
                 className="btn btn-secondary"
                 onClick={handleDisconnect}
                 disabled={isConnecting}
               >
                 <i className="bi bi-plug" aria-hidden="true" /> Disconnect
               </button>
            ) : (
               <button
                 id="connectBtn"
                 className="btn btn-primary"
                 onClick={() => handleConnect()} // Call without arguments
                 disabled={isConnecting || !serverUrl || (requiresCatalogCredential && !credentialValue.trim())}
               >
                 {isConnecting ? `Connecting... (${connectionTimer}s)` : 'Connect'}
               </button>
            )}
          </div>
          {!isConnected && (
            <>
              <datalist id="recentServersList">
                {recentServers.map((url) => (
                  <option key={url} value={url} />
                ))}
              </datalist>
            </>
          )}
          {isConnecting && (
            <div className="mt-2">
              <button
                type="button"
                className="btn btn-link btn-sm text-muted p-0"
                onClick={handleAbortConnection}
              >
                Abort connection
              </button>
            </div>
          )}
          {!isConnected && requiresCatalogCredential && credentialHeader && setCredentialValue && (
            <div className="mt-3">
              <label className="form-label" htmlFor={credentialInputId}>
                {catalogAuthType === 'api-key' ? 'API key' : 'Bearer token'}
                <span className="text-muted ms-1">({credentialHeader})</span>
              </label>
              <input
                id={credentialInputId}
                className="form-control"
                type="password"
                value={credentialValue}
                onChange={(event) => setCredentialValue(event.target.value)}
                disabled={isConnecting}
                autoComplete="new-password"
                spellCheck={false}
                placeholder={catalogAuthType === 'api-key' ? 'Enter API key' : 'Enter bearer token'}
              />
              <div className="form-text">
                Kept only in this tab's memory. It is not saved, synced, logged, or added to the URL.
              </div>
            </div>
          )}
          {!isConnected && (
            <details className="connection-advanced" open={defaultAdvancedOpen || undefined}>
              <summary>
                <i className="bi bi-gear me-2" aria-hidden="true"></i>
                Advanced options
                <span className="connection-route-hint" id={routeHintId}>
                  {import.meta.env.VITE_PROXY_URL && setUseProxy && useProxy !== false
                    ? 'Direct first. Retry via proxy on CORS errors.'
                    : 'Direct connection. Proxy fallback off.'}
                </span>
              </summary>
              <div className="connection-advanced-body">
                <div className="form-text connection-help">
                  <span className="connection-help-label">Connection sequence</span>
                  <ol className="connection-route" aria-label="Automatic connection negotiation sequence">
                    <li>Exact endpoint</li>
                    <li>2026 stateless discovery</li>
                    <li>2025 stateful fallback</li>
                    <li>OAuth discovery after a verified authorization challenge</li>
                  </ol>
                  <span className="connection-example">For example, https://{placeholder}/mcp or http://localhost:3001</span>
                </div>
                {import.meta.env.VITE_PROXY_URL && setUseProxy && (
                  <div className="mt-3 proxy-setting">
                    <div className="form-check">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        id="proxyFallbackCheck"
                        checked={useProxy !== false}
                        onChange={(e) => setUseProxy(e.target.checked)}
                        disabled={isConnecting}
                        aria-describedby="proxyFallbackHelp"
                      />
                      <label className="form-check-label" htmlFor="proxyFallbackCheck">
                        Automatically use proxy for CORS errors
                      </label>
                    </div>
                    <small id="proxyFallbackHelp" className="text-muted d-block mt-1">
                      {authLoading
                        ? 'Anonymous proxy use is rate limited; signed-in accounts get higher limits.'
                        : currentUser
                          ? 'Signed in: the proxy uses your higher per-account limits.'
                          : 'No sign-in needed. Anonymous proxy use is rate limited; sign in with Google to lift the limit.'}
                    </small>
                  </div>
                )}
              </div>
            </details>
          )}
        </div>
        
        {isAuthFlowActive && oauthProgress && (
          <div className="alert alert-info mt-3 d-flex align-items-center" role="status">
            <div className="spinner-border spinner-border-sm me-2" role="status">
              <span className="visually-hidden">Loading...</span>
            </div>
            <div>
              <strong>OAuth Authentication in Progress</strong>
              <p className="mb-0 small">{oauthProgress}</p>
            </div>
          </div>
        )}
        
        {connectionStages && connectionStages.some(({ status }) => status !== 'pending') && (
          <ConnectionProgress stages={connectionStages} />
        )}

        {connectionError && (
          <ConnectionErrorCard
            errorDetails={{
              ...connectionError,
              transportEvidence: connectionError.transportEvidence || diagnosticTransport || 'unknown',
              expectedAuthentication: connectionError.expectedAuthentication || (catalogAuthType === 'oauth'
                ? 'oauth'
                : catalogAuthType === 'bearer-token'
                  ? 'bearer-token'
                  : catalogAuthType === 'api-key' || catalogAuthType === 'api-token'
                    ? 'api-key'
                    : catalogAuthType === 'none'
                      ? 'none'
                      : 'unknown'),
              supportsBearerToken: connectionError.supportsBearerToken
                || catalogAuthType === 'bearer-token',
              serverReachable: connectionError.serverReachable,
            }}
            onRetry={() => handleConnect()}
            onDismiss={clearConnectionError}
            useProxy={useProxy}
            showProxyOption={!!import.meta.env.VITE_PROXY_URL}
            onRetryWithProxy={() => {
              if (setUseProxy) {
                setUseProxy(true);
                setTimeout(() => handleConnect(), 100);
              }
            }}
          />
        )}
      </div>
      )}
    </div>

    {/* OAuth User Info Modal */}
    {showUserInfoModal && (
      <div className="modal show d-block" tabIndex={-1} style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
        <div className="modal-dialog">
          <div className="modal-content">
            <div className="modal-header">
              <h5 className="modal-title">OAuth {oauthUserInfo ? 'User' : 'Session'} Information</h5>
              <button
                type="button"
                className="btn-close"
                onClick={() => setShowUserInfoModal(false)}
                aria-label="Close"
              ></button>
            </div>
            <div className="modal-body">
              {oauthUserInfo ? (
                <>
                  {oauthUserInfo.picture && (
                    <div className="text-center mb-3">
                      <img
                        src={oauthUserInfo.picture}
                        alt="User avatar"
                        className="rounded-circle"
                        style={{ width: '100px', height: '100px' }}
                      />
                    </div>
                  )}
                  <div className="table-responsive">
                    <table className="table table-sm">
                      <tbody>
                        {Object.entries(oauthUserInfo).map(([key, value]) => (
                          <tr key={key}>
                            <td className="fw-bold">{key}:</td>
                            <td>{typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div>
                  <div className="alert alert-info">
                    <i className="bi bi-shield-lock me-2"></i>
                    OAuth authentication is active for this connection
                  </div>
                  <h6>Session Details:</h6>
                  <table className="table table-sm">
                    <tbody>
                      <tr>
                        <td className="fw-bold">Status:</td>
                        <td>Authenticated</td>
                      </tr>
                      <tr>
                        <td className="fw-bold">Server:</td>
                        <td>{serverUrl}</td>
                      </tr>
                      <tr>
                        <td className="fw-bold">Token Type:</td>
                        <td>Bearer</td>
                      </tr>
                      <tr>
                        <td className="fw-bold">Connection Type:</td>
                        <td>OAuth 2.1 with PKCE</td>
                      </tr>
                    </tbody>
                  </table>
                  <p className="text-muted small mt-3">
                    User information is not available from this OAuth provider.
                  </p>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowUserInfoModal(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    )}
    </>
  );
};

export default ConnectionPanel;
