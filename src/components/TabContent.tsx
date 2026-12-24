import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
// Bootstrap's dropdown behaviour; loaded with this chunk rather than on every page.
import 'bootstrap';
import { ConnectionTab, LogEntry, type Resource } from '../types';
import { trackEvent, type ConnectSource } from '../utils/analytics';

const SessionResiliencePanel = React.lazy(() => import('./SessionResiliencePanel'));

// Import Components
import ConnectionPanel from './ConnectionPanel';
import { UnifiedPanel } from './UnifiedPanel';
import { RecentServersPanel } from './RecentServersPanel';
import {
  SuggestedServersPanel,
  type SuggestedServerSelection,
} from './SuggestedServersPanel';
import ParamsPanel from './ParamsPanel';
import OutputPanel from './OutputPanel';
import OAuthConfig from './OAuthConfig';
import { AwaitingConnectionPanel } from './FirstConnectionOnboarding';
import { LandingHero } from './LandingHero';
import DeterministicTestPanel from './DeterministicTestPanel';
import CallHistoryPanel from './CallHistoryPanel';
import { createTestPlanFromHistory } from '../utils/historyTestPlan';
import type { DeterministicTestPlanV1 } from '../types/deterministicTests';
import InterfaceChangeStrip from './InterfaceChangeStrip';
import WorkbenchStatusBar from './WorkbenchStatusBar';
import ConnectedSummary, { chooseNextAction, type ConnectedAuthMode } from './ConnectedSummary';
import { connectionStages, listOutcome, listStageFromDiscovery } from '../utils/connectionStages';
import { dismissHint } from '../utils/nextStepsProgress';
import { useOnboardingProgress } from '../hooks/useOnboardingProgress';

// Import Hooks
import { useLogEntries } from '../hooks/useLogEntries';
import { useConnection } from '../hooks/useConnection';
import { useToolsAndResources } from '../hooks/useToolsAndResources';
import { useResourceAccess } from '../hooks/useResourceAccess';
import { usePlaygroundHistory } from '../hooks/usePlaygroundHistory';
import { useToolCallProgress } from '../hooks/useToolCallProgress';
import { useAuth } from '../context/AuthContext';

// Import Utils
import { parseUriTemplateArgs } from '../utils/uriUtils';
import { withoutOutputSchema } from '../utils/outputContract';
import { createToolResultLogEntry } from '../utils/toolCallResult';
import {
  normalizeOAuthServerUrl,
  renderOAuthAuthorizationHeader,
} from '../utils/oauthFlow';

// Constants for localStorage keys
const TOOL_HISTORY_KEY = 'mcpToolCallHistory';
const RESOURCE_HISTORY_KEY = 'mcpResourceAccessHistory';
const MAX_HISTORY_ITEMS = 10;

const normalizeConnectionTarget = (value: string): string => {
  const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    return normalizeOAuthServerUrl(withProtocol);
  } catch {
    return withProtocol;
  }
};

// Helper to load history from localStorage
const loadData = <T extends {}>(key: string, defaultValue: T): T => {
  try {
    const stored = localStorage.getItem(key);
    if (stored) {
      let parsed = JSON.parse(stored);
      if (typeof parsed === typeof defaultValue && parsed !== null) {
        return parsed as T;
      }
    }
  } catch (e) {
    console.error(`Failed to load or parse data from localStorage key "${key}":`, e);
  }
  return defaultValue;
};

// Helper to save history to localStorage
const saveData = (key: string, data: any) => {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (e) {
    console.error(`Failed to save data to localStorage key "${key}":`, e);
  }
};

interface TabContentProps {
  tab: ConnectionTab;
  isActive: boolean;
  onUpdateTab: (tabId: string, updates: Partial<ConnectionTab>) => void;
  spaces: any[];
  onAddCardToSpace: (spaceId: string, cardData: any) => void;
  /** False when a sibling tab already has a server, so this tab is not the empty playground. */
  landingEligible: boolean;
}

const TabContent: React.FC<TabContentProps> = ({ tab, isActive, onUpdateTab, spaces, onAddCardToSpace, landingEligible }) => {
  const { currentUser, loading: authLoading, loginWithGoogle } = useAuth();
  // Track whether this is the first render
  const isFirstRender = useRef(true);
  const isUnmounting = useRef(false);
  const hasInitialized = useRef(false);

  // State for call history
  const [toolCallHistory, setToolCallHistory] = useState<Record<string, any[]>>(() => loadData(TOOL_HISTORY_KEY, {}));
  const [resourceAccessHistory, setResourceAccessHistory] = useState<Record<string, any[]>>(() => loadData(RESOURCE_HISTORY_KEY, {}));
  const [lastResult, setLastResult] = useState<LogEntry | null>(null);
  const [catalogCredential, setCatalogCredential] = useState('');
  const [prerequisiteBearerCredential, setPrerequisiteBearerCredential] = useState<{
    targetUrl: string;
    authorization: string;
    attemptId: number;
  } | null>(null);
  const nextBearerAttemptId = useRef(0);
  const startedBearerAttemptId = useRef<number | null>(null);
  // A keyword landing page's "Advanced options" opens the full panel on arrival (App.tsx).
  const location = useLocation();
  const [openAdvancedOnArrival] = useState(() => isActive
    && (location.state as { openAdvancedOptions?: unknown } | null)?.openAdvancedOptions === true);
  const [hasStartedFirstConnection, setHasStartedFirstConnection] = useState(() => Boolean(
    tab.serverUrl || tab.autoConnect || tab.resultShareData
  ));
  const credentialHeader = useMemo(() => {
    if (tab.catalogAuthType !== 'api-key' && tab.catalogAuthType !== 'bearer-token') {
      return undefined;
    }

    return tab.catalogRequiredHeaders?.find(({ required }) => required)?.name
      || tab.catalogRequiredHeaders?.[0]?.name
      || (tab.catalogAuthType === 'bearer-token' ? 'Authorization' : 'x-api-key');
  }, [tab.catalogAuthType, tab.catalogRequiredHeaders]);
  const requestHeaders = useMemo(() => {
    if (prerequisiteBearerCredential) {
      return { Authorization: prerequisiteBearerCredential.authorization };
    }
    const credential = catalogCredential.trim();
    if (!credentialHeader || !credential) return undefined;

    const value = tab.catalogAuthType === 'bearer-token'
      && credentialHeader.toLowerCase() === 'authorization'
      && !/^Bearer\s/i.test(credential)
        ? `Bearer ${credential}`
        : credential;

    return { [credentialHeader]: value };
  }, [catalogCredential, credentialHeader, prerequisiteBearerCredential, tab.catalogAuthType]);
  
  // Execution state
  const [otherExecuting, setIsExecuting] = useState(false);
  const [otherExecutionStartTime, setExecutionStartTime] = useState<number | null>(null);
  const [showDeterministicTests, setShowDeterministicTests] = useState(false);
  const [historyTestPlan, setHistoryTestPlan] = useState<{ plan: DeterministicTestPlanV1; notice: string } | null>(null);

  // Custom Hooks for this tab
  const {
    responses,
    setResponses,
    autoScroll,
    setAutoScroll,
    addLogEntry,
    handleClearResponse
  } = useLogEntries();

  const {
    serverUrl,
    setServerUrl,
    connectionStatus,
    transportType,
    protocolEra,
    protocolVersion,
    isConnecting,
    connectionStartTime,
    connectionError,
    clearConnectionError,
    connectionProgress,
    client,
    shareLinkNotice,
    recentServers,
    handleConnect,
    handleDisconnect,
    handleAbortConnection,
    isProxied, // Destructure from useConnection
    removeRecentServer,
    accessToken,
    isAuthFlowActive,
    oauthProgress,
    oauthUserInfo,
    isOAuthConnection,
    needsOAuthConfig,
    oauthConfigServerUrl,
    oauthPrerequisite,
    clearOAuthConfigNeed
  } = useConnection(
    addLogEntry, 
    tab.useProxy, 
    () => {
      // Notify parent that OAuth flow is starting and store tab ID
      onUpdateTab(tab.id, { isAuthFlowActive: true });
      sessionStorage.setItem('oauth_tab_id', tab.id);
    },
    requestHeaders,
    tab.serverUrl
  );

  const catalogProtocolEndpointRef = useRef(
    tab.catalogProtocolEra === 'stateless'
      || tab.catalogProtocolEra === 'stateful'
      || tab.catalogProtocolEra === 'legacy'
      ? tab.serverUrl
      : undefined
  );

  const getCatalogProtocolEraHint = useCallback((urlToConnect: string) => {
    if (urlToConnect !== catalogProtocolEndpointRef.current) return undefined;
    return tab.catalogProtocolEra === 'stateless'
      || tab.catalogProtocolEra === 'stateful'
      || tab.catalogProtocolEra === 'legacy'
      ? tab.catalogProtocolEra
      : undefined;
  }, [tab.catalogProtocolEra]);

  const getPreferredTransportHint = useCallback((urlToConnect: string) => {
    return urlToConnect === tab.serverUrl
      ? tab.preferredTransportHint
      : undefined;
  }, [tab.preferredTransportHint, tab.serverUrl]);

  const handleServerUrlChange = useCallback((nextServerUrl: string) => {
    setServerUrl(nextServerUrl);
    if (tab.originalServerUrl) onUpdateTab(tab.id, { originalServerUrl: undefined });
    if (catalogProtocolEndpointRef.current && nextServerUrl !== catalogProtocolEndpointRef.current) {
      catalogProtocolEndpointRef.current = undefined;
      onUpdateTab(tab.id, { catalogProtocolEra: undefined });
    }
    if (nextServerUrl !== tab.serverUrl && tab.preferredTransportHint) {
      onUpdateTab(tab.id, { preferredTransportHint: undefined });
    }
  }, [onUpdateTab, setServerUrl, tab.id, tab.preferredTransportHint, tab.serverUrl, tab.originalServerUrl]);

  const {
    tools,
    setTools,
    resources,
    setResources,
    resourceTemplates,
    setResourceTemplates,
    selectedTool,
    setSelectedTool,
    selectedResourceTemplate,
    setSelectedResourceTemplate,
    prompts,
    setPrompts,
    discovery,
    selectedPrompt,
    setSelectedPrompt,
    toolParams,
    setToolParams,
    resourceArgs,
    setResourceArgs,
    promptParams,
    setPromptParams,
    handleListTools,
    handleListResources,
    handleListResourceTemplates,
    handleListPrompts,
    handleExecuteTool,
    handleExecutePrompt,
    handleParamChange,
    handleResourceArgChange,
    handleSelectTool: originalHandleSelectTool,
    handleSelectResourceTemplate: originalHandleSelectResourceTemplate,
    handleSelectPrompt: originalHandleSelectPrompt
  } = useToolsAndResources(client, addLogEntry, connectionStatus, serverUrl);

  const toolCallProgress = useToolCallProgress(client, connectionStatus === 'Connected');
  // Tool executions own their lifecycle; a stale resource / prompt completion
  // cannot stop the spinner belonging to a newer tool request.
  const isExecuting = otherExecuting || toolCallProgress.startedAt !== undefined;
  const executionStartTime = toolCallProgress.startedAt ?? otherExecutionStartTime;

  const handleSelectTool = (tool: any) => {
    originalHandleSelectTool(tool);
    setLastResult(null);
  };

  // --- Guided first run: summary, stages and hints ---
  const onboarding = useOnboardingProgress();
  // Set by the first tool result without isError on this connection.
  const [hasSuccessfulRun, setHasSuccessfulRun] = useState(false);
  useEffect(() => {
    if (connectionStatus !== 'Connected') setHasSuccessfulRun(false);
  }, [connectionStatus]);
  useEffect(() => {
    if (lastResult?.type === 'tool_result' && lastResult.toolCall?.result.isError !== true) {
      setHasSuccessfulRun(true);
    }
  }, [lastResult]);
  const capabilityCounts = useMemo(() => {
    const capabilities = connectionStatus === 'Connected' ? client?.getServerCapabilities?.() : undefined;
    // Without the capability object, a non-empty list still proves the capability.
    const offered = (key: 'tools' | 'resources' | 'prompts', count: number) => (
      capabilities ? Boolean(capabilities[key]) || count > 0 : true
    );
    return {
      tools: { count: tools.length, offered: offered('tools', tools.length) },
      resources: {
        count: resources.length + resourceTemplates.length,
        offered: offered('resources', resources.length + resourceTemplates.length),
      },
      prompts: { count: prompts.length, offered: offered('prompts', prompts.length) },
    };
  }, [client, connectionStatus, tools.length, resources.length, resourceTemplates.length, prompts.length]);
  const offeredCapabilities = useMemo(() => ({
    tools: capabilityCounts.tools.offered,
    resources: capabilityCounts.resources.offered,
    prompts: capabilityCounts.prompts.offered,
  }), [capabilityCounts]);
  const listStage = listStageFromDiscovery(discovery, {
    tools: capabilityCounts.tools.count,
    resources: capabilityCounts.resources.count,
    prompts: capabilityCounts.prompts.count,
  }, offeredCapabilities);
  const stages = connectionStages(connectionProgress, listStage);
  const serverIdentity = connectionStatus === 'Connected' ? client?.getServerVersion?.() : undefined;
  const authMode: ConnectedAuthMode = isOAuthConnection
    ? 'oauth'
    : requestHeaders
      ? (tab.catalogAuthType === 'api-key' ? 'api-key' : 'bearer-token')
      : 'none';
  const nextAction = chooseNextAction({
    hasSuccessfulRun,
    toolCount: tools.length,
    listing: listStage.status !== 'done',
    toolsOutcome: listOutcome(discovery, 'tools', offeredCapabilities.tools),
  });
  const reportHref = `/report/${encodeURIComponent(tab.serverUrl || serverUrl)}`;
  /**
   * A first look at a server lands on a live form: once the lists settle with
   * tools and nothing is selected, open the first tool, once per connection.
   */
  const autoSelectedConnection = useRef<string | null>(null);
  useEffect(() => {
    if (connectionStatus !== 'Connected') {
      autoSelectedConnection.current = null;
      return;
    }
    if (listStage.status !== 'done' || tools.length === 0) return;
    const key = `${serverUrl}|${protocolVersion}|${transportType}`;
    if (autoSelectedConnection.current === key) return;
    autoSelectedConnection.current = key;
    if (!selectedTool && !selectedResourceTemplate && !selectedPrompt) handleSelectTool(tools[0]);
  }, [connectionStatus, listStage.status, tools, serverUrl, protocolVersion, transportType]);
  const showShareHint = connectionStatus === 'Connected' && hasSuccessfulRun && onboarding.isActive('share-report');
  /**
   * "Call a tool": the capabilities panel expands Tools (it owns that state)
   * and focuses the first tool once rendered, so the action lands on the choice.
   */
  const [openHistoryRequest, setOpenHistoryRequest] = useState(0);
  const [revealToolsRequest, setRevealToolsRequest] = useState(0);
  const focusFirstTool = useCallback(() => {
    document.querySelector<HTMLElement>(`.tab-content-panel[data-tab-id="${tab.id}"] .workbench-capabilities`)
      ?.scrollIntoView?.({ block: 'nearest' });
    setRevealToolsRequest((count) => count + 1);
  }, [tab.id]);
  const handleSelectResourceTemplate = (template: any) => {
    originalHandleSelectResourceTemplate(template);
    setLastResult(null);
  };
  const handleSelectResource = (resource: Resource) => {
    handleSelectResourceTemplate({
      ...resource,
      uriTemplate: resource.uri,
    });
  };
  const handleSelectPrompt = (prompt: any) => {
    originalHandleSelectPrompt(prompt);
    setLastResult(null);
  };

  const { handleAccessResource: accessResource } = useResourceAccess(client, addLogEntry, serverUrl);

  const playgroundHistory = usePlaygroundHistory({
    serverUrl,
    isConnected: connectionStatus === 'Connected',
    tools,
    resources,
    resourceTemplates,
    prompts,
    discovery,
    protocolVersion,
    transportType,
    selectedTool,
    toolParams,
    selectTool: handleSelectTool,
    setToolParams,
    // Called after render, once the wrapper below is defined.
    executeTool: () => handleExecuteToolWrapper(),
  });

  // Keep the session picker tied to the current request in each mounted tab.
  useEffect(() => {
    onUpdateTab(tab.id, { selectedTool, selectedPrompt, selectedResourceTemplate,
      toolParams, promptParams, resourceArgs });
  }, [tab.id, onUpdateTab, selectedTool, selectedPrompt, selectedResourceTemplate,
    toolParams, promptParams, resourceArgs]);

  // Initialize tab state and handle auto-connection
  const hasAutoConnected = useRef(false);
  // Delayed connect callbacks must not run after the tab unmounts (closing a
  // tab, leaving the playground, or test teardown). StrictMode's simulated
  // unmount/remount sets this back to true before the timers fire.
  const isMounted = useRef(true);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!hasInitialized.current) {
      setServerUrl(tab.serverUrl);
      hasInitialized.current = true;
    }
    
    const shouldAutoConnect = tab.resultShareData || tab.autoConnect;

    // Auto-connect if this tab requested it and we haven't already. Waits for
    // auth so a proxied connection carries the signed-in user's token.
    if (
      shouldAutoConnect &&
      !authLoading &&
      tab.serverUrl && 
      connectionStatus === 'Disconnected' && 
      !hasAutoConnected.current
    ) {
      const reason = tab.resultShareData ? 'result share' : 'catalog test';
      console.log(`[Auto-Connect] Initiating connection for ${reason} to: ${tab.serverUrl}`);
      addLogEntry({ type: 'info', data: `Auto-connecting to ${tab.serverUrl}...` });
      hasAutoConnected.current = true;

      if (tab.autoConnect) {
        onUpdateTab(tab.id, { autoConnect: undefined });
      }
      
      // Use a small timeout to ensure state is properly initialized
      setTimeout(() => {
        if (!isMounted.current) return;
        trackEvent('connect_attempt', { source: tab.resultShareData ? 'shared_link' : 'catalog', transport_hint: getPreferredTransportHint(tab.serverUrl) ?? 'auto', proxy: tab.useProxy !== false });
        handleConnect(
          setTools,
          setResources,
          setResponses,
          tab.serverUrl,
          tab.useProxy, // Pass the current tab's useProxy value
          getCatalogProtocolEraHint(tab.serverUrl),
          getPreferredTransportHint(tab.serverUrl),
          tab.forcedTransport
        );
      }, 100);
    }
  }, [
    tab.resultShareData, 
    tab.autoConnect,
    tab.serverUrl, 
    tab.useProxy,
    tab.id,
    connectionStatus, 
    authLoading,
    addLogEntry, 
    handleConnect,
    getCatalogProtocolEraHint,
    getPreferredTransportHint,
    onUpdateTab,
    setTools,
    setResources,
    setResponses
  ]);

  // Update tab when connection status changes (only if different)
  useEffect(() => {
    if (tab.connectionStatus !== connectionStatus || tab.transportType !== transportType) {
      onUpdateTab(tab.id, { 
        connectionStatus: connectionStatus as ConnectionTab['connectionStatus'],
        transportType: transportType 
      });
    }
  }, [connectionStatus, transportType, tab.id, onUpdateTab]);

  // Update tab when server URL changes (only if different)
  useEffect(() => {
    if (tab.serverUrl !== serverUrl) {
      // Update server URL and tab title when URL changes
      let newTitle = tab.title;
      if (serverUrl) {
        try {
          const hostname = new URL(serverUrl).hostname;
          newTitle = hostname;
        } catch {
          // If URL parsing fails, use the serverUrl as-is for title
          newTitle = serverUrl;
        }
      } else {
        // If serverUrl is empty, reset to "New Connection"
        newTitle = 'New Connection';
      }
      
      onUpdateTab(tab.id, {
        serverUrl, title: newTitle,
        ...(connectionStatus === 'Connected' && tab.serverUrl
          ? { originalServerUrl: tab.originalServerUrl || tab.serverUrl }
          : {}),
      });
    }
  }, [serverUrl, tab.id, onUpdateTab]);

  // Effect to automatically list items when connected and update tab title
  useEffect(() => {
    if (connectionStatus === 'Connected') {
      console.log(`[DEBUG] Tab ${tab.id}: Connection established, automatically listing capabilities.`);
      addLogEntry({ type: 'info', data: 'Connection established. Fetching lists...' });
      handleListTools();
      handleListResources();
      handleListResourceTemplates();
      handleListPrompts();
      
      // Update tab title if it's still the default "New Connection"
      if (tab.title === 'New Connection' && serverUrl) {
        try {
          const hostname = new URL(serverUrl).hostname;
          onUpdateTab(tab.id, { title: hostname });
        } catch {
          // If URL parsing fails, use the serverUrl as-is
          onUpdateTab(tab.id, { title: serverUrl });
        }
      }
    }
  }, [connectionStatus, handleListTools, handleListResources, handleListResourceTemplates, handleListPrompts, addLogEntry, tab.id, tab.title, serverUrl, onUpdateTab]);

  // Effect for cleanup on unmount
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    return () => {
      isUnmounting.current = true;
      if (connectionStatus !== 'Disconnected') {
        console.log(`Tab ${tab.id}: Cleaning up connection on component unmount.`);
        const isStrictModeCheck = document.visibilityState === 'visible' && document.hasFocus();
        if (isStrictModeCheck) {
          console.log(`Tab ${tab.id}: Skipping disconnect - detected React strict mode check`);
        } else {
          addLogEntry({ type: 'info', data: 'Disconnecting on component unmount...' });
          handleDisconnect();
        }
      }
    };
  }, [connectionStatus, addLogEntry, handleDisconnect, tab.id]);

  // Effect to clear capabilities when connection status changes
  useEffect(() => {
    if (connectionStatus === 'Connecting' || connectionStatus === 'Disconnected') {
      setTools([]);
      setResources([]);
      setResourceTemplates([]);
      setPrompts([]);
      setSelectedTool(null);
      setSelectedResourceTemplate(null);
      setSelectedPrompt(null);
      console.log(`[DEBUG] Tab ${tab.id}: Cleared all capabilities for connection status change`);
    }
  }, [connectionStatus, tab.id]);

  // Effect to handle auto-execution for result share URLs
  const autoExecutionKey = useRef<string | null>(null);
  
  useEffect(() => {
    // Create a unique key for this auto-execution request
    const currentKey = tab.resultShareData ? `${tab.id}-${tab.resultShareData.type}-${tab.resultShareData.name}` : null;
    
    // Only proceed if we have result share data and haven't executed for this specific key
    if (
      connectionStatus === 'Connected' &&
      tab.resultShareData &&
      currentKey &&
      currentKey !== autoExecutionKey.current &&
      ((tab.resultShareData.type === 'tool' && tools.length > 0) ||
       (tab.resultShareData.type === 'resource' && (resources.length > 0 || resourceTemplates.length > 0)))
    ) {
      // Mark this execution as started
      autoExecutionKey.current = currentKey;
      console.log(`[Auto-Execute] Starting execution for key: ${currentKey}`);
      
      const { type, name, params } = tab.resultShareData;
      
      if (type === 'tool') {
        // Find the tool by name
        const tool = tools.find(t => t.name === name);
        if (tool) {
          console.log(`[Auto-Execute] Found tool: ${name}, preparing execution...`);
          addLogEntry({ type: 'info', data: `Auto-executing tool: ${name}` });
          
          // Select the tool and set params
          handleSelectTool(tool);
          if (params) {
            setToolParams(params);
          }
          
          // Execute the tool
          setTimeout(async () => {
            console.log('[Auto-Execute] Executing tool now...');
            
            // Execute directly using the client instead of relying on selectedTool state
            if (client && connectionStatus === 'Connected') {
              try {
                addLogEntry({ type: 'info', data: `Executing tool: ${tool.name}...` });
                const result = await client.callTool({
                  name: tool.name,
                  arguments: params || {},
                }, { toolDefinition: withoutOutputSchema(tool) });
                
                console.log(`[DEBUG] SDK Client: Tool "${tool.name}" execution result:`, result);
                
                // Process and log the result
                if (result?.content && Array.isArray(result.content)) {
                  const resultLogEntry = createToolResultLogEntry(tool, result, {
                    serverUrl: tab.serverUrl || serverUrl,
                    type: 'tool',
                    name: tool.name,
                    params: params || {}
                  });
                  addLogEntry(resultLogEntry);
                  setLastResult(resultLogEntry);
                } else {
                  const resultText = JSON.stringify(result);
                  const warningLogEntry: LogEntry = { type: 'warning', data: `Tool ${tool.name} result (unexpected format): ${resultText}`, timestamp: new Date().toLocaleTimeString() };
                  addLogEntry(warningLogEntry);
                  setLastResult(warningLogEntry);
                }
                
                // Clear the resultShareData after execution
                onUpdateTab(tab.id, { resultShareData: undefined });
              } catch (error: any) {
                console.error(`[DEBUG] Error executing tool "${tool.name}" via SDK:`, error);
                const errorLogEntry: LogEntry = { type: 'error', data: `Failed to execute tool ${tool.name}: ${error.message || error}`, timestamp: new Date().toLocaleTimeString() };
                addLogEntry(errorLogEntry);
                setLastResult(errorLogEntry);
              }
            }
          }, 1000); // Delay to ensure state updates
        } else {
          addLogEntry({ type: 'error', data: `Tool not found: ${name}` });
        }
      } else if (type === 'resource') {
        // First check if it's a direct resource
        const resource = resources.find(r => r.uri === name);
        if (resource) {
          console.log(`[Auto-Execute] Found direct resource: ${name}, preparing access...`);
          addLogEntry({ type: 'info', data: `Auto-accessing resource: ${name}` });
          
          // For direct resources, we need to create a pseudo-template
          const pseudoTemplate = { uriTemplate: name };
          handleSelectResourceTemplate(pseudoTemplate);
          
          // Access the resource
          setTimeout(async () => {
            console.log('[Auto-Execute] Accessing resource now...');
            
            if (client && connectionStatus === 'Connected') {
              try {
                addLogEntry({ type: 'info', data: `Accessing resource: ${name}...` });
                const result = await client.readResource({ uri: name });
                
                console.log(`[DEBUG] SDK Client: Resource "${name}" access result:`, result);
                
                // Process and log the result
                if (result?.contents && Array.isArray(result.contents)) {
                  const resultLogEntry: LogEntry = {
                    type: 'resource_result',
                    data: result.contents,
                    timestamp: new Date().toLocaleTimeString(),
                    callContext: {
                      serverUrl: tab.serverUrl || serverUrl,
                      type: 'resource',
                      name: name,
                      params: {}
                    }
                  };
                  addLogEntry(resultLogEntry);
                  setLastResult(resultLogEntry);
                } else {
                  const resultText = JSON.stringify(result);
                  const warningLogEntry: LogEntry = { type: 'warning', data: `Resource ${name} result (unexpected format): ${resultText}`, timestamp: new Date().toLocaleTimeString() };
                  addLogEntry(warningLogEntry);
                  setLastResult(warningLogEntry);
                }
                
                // Clear the resultShareData after execution
                onUpdateTab(tab.id, { resultShareData: undefined });
              } catch (error: any) {
                console.error(`[DEBUG] Error accessing resource "${name}" via SDK:`, error);
                const errorLogEntry: LogEntry = { type: 'error', data: `Failed to access resource ${name}: ${error.message || error}`, timestamp: new Date().toLocaleTimeString() };
                addLogEntry(errorLogEntry);
                setLastResult(errorLogEntry);
              }
            }
          }, 1000);
        } else {
          // Check resource templates
          const template = resourceTemplates.find(rt => {
            // Match based on the URI pattern
            const templatePattern = rt.uriTemplate.replace(/{[^}]+}/g, '[^/]+');
            const regex = new RegExp(`^${templatePattern}$`);
            return regex.test(name);
          });
          
          if (template) {
            console.log(`[Auto-Execute] Found resource template: ${template.uriTemplate}, preparing access...`);
            addLogEntry({ type: 'info', data: `Auto-accessing resource template: ${name}` });
            
            // Select the template and set args
            handleSelectResourceTemplate(template);
            if (params) {
              setResourceArgs(params);
            }
            
            // Access the resource
            setTimeout(async () => {
              console.log('[Auto-Execute] Accessing resource template now...');
              
              if (client && connectionStatus === 'Connected') {
                try {
                  // Build the final URI from template
                  let finalUri = template.uriTemplate;
                  const templateArgs = parseUriTemplateArgs(finalUri);
                  
                  templateArgs.forEach(arg => {
                    const value = params?.[arg];
                    if (value !== undefined && value !== null && value !== '') {
                      const pathRegex = new RegExp(`\\{${arg}\\}`, 'g');
                      finalUri = finalUri.replace(pathRegex, encodeURIComponent(String(value)));
                    }
                  });
                  
                  addLogEntry({ type: 'info', data: `Accessing resource: ${finalUri}...` });
                  const result = await client.readResource({ uri: finalUri });
                  
                  console.log(`[DEBUG] SDK Client: Resource "${finalUri}" access result:`, result);
                  
                  // Process and log the result
                  if (result?.contents && Array.isArray(result.contents)) {
                    const resultLogEntry: LogEntry = {
                      type: 'resource_result',
                      data: result.contents,
                      timestamp: new Date().toLocaleTimeString(),
                      callContext: {
                        serverUrl: tab.serverUrl || serverUrl,
                        type: 'resource',
                        name: finalUri,
                        params: params || {}
                      }
                    };
                    addLogEntry(resultLogEntry);
                    setLastResult(resultLogEntry);
                  } else {
                    const resultText = JSON.stringify(result);
                    const warningLogEntry: LogEntry = { type: 'warning', data: `Resource ${finalUri} result (unexpected format): ${resultText}`, timestamp: new Date().toLocaleTimeString() };
                    addLogEntry(warningLogEntry);
                    setLastResult(warningLogEntry);
                  }
                  
                  // Clear the resultShareData after execution
                  onUpdateTab(tab.id, { resultShareData: undefined });
                } catch (error: any) {
                  console.error(`[DEBUG] Error accessing resource template "${template.uriTemplate}" via SDK:`, error);
                  const errorLogEntry: LogEntry = { type: 'error', data: `Failed to access resource: ${error.message || error}`, timestamp: new Date().toLocaleTimeString() };
                  addLogEntry(errorLogEntry);
                  setLastResult(errorLogEntry);
                }
              }
            }, 1000);
          } else {
            addLogEntry({ type: 'error', data: `Resource not found: ${name}` });
          }
        }
      }
    }
  }, [
    connectionStatus,
    tools,
    resources, 
    resourceTemplates,
    tab.resultShareData,
    tab.id,
    client,
    serverUrl
  ]);

  // Wrapper function to handle resource access and save history
  // Effect to handle OAuth callback reconnection
  const isHandlingReconnect = useRef(false);
  useEffect(() => {
    if (!tab.shouldReconnect) {
      isHandlingReconnect.current = false;
      return;
    }

    if (tab.shouldReconnect && !isConnecting && connectionStatus === 'Disconnected') {
      if (isHandlingReconnect.current) return;
      // Result-share and catalog tabs may already have scheduled their normal
      // auto-connect effect. Let that path win instead of connecting twice.
      if (hasAutoConnected.current) {
        onUpdateTab(tab.id, { shouldReconnect: false });
        return;
      }
      isHandlingReconnect.current = true;
      hasAutoConnected.current = true;
      console.log('[OAuth] Reconnecting after successful authentication...');
      // Clear the shouldReconnect flag
      onUpdateTab(tab.id, { shouldReconnect: false });
      
      // Add a small delay to ensure token is properly stored and available
      setTimeout(() => {
        if (!isMounted.current) return;
        console.log('[OAuth] Triggering reconnection after delay...');
        // Trigger reconnection
        trackEvent('connect_attempt', { source: 'reconnect', transport_hint: getPreferredTransportHint(tab.serverUrl) ?? 'auto', proxy: tab.useProxy !== false });
        handleConnect(
          setTools,
          setResources,
          setResponses,
          tab.serverUrl,
          tab.useProxy,
          getCatalogProtocolEraHint(tab.serverUrl),
          getPreferredTransportHint(tab.serverUrl),
          tab.forcedTransport
        );
      }, 500); // 500ms delay to ensure token is available
    }
  }, [tab.shouldReconnect, isConnecting, connectionStatus, tab.id, tab.serverUrl, tab.useProxy, handleConnect, getCatalogProtocolEraHint, getPreferredTransportHint, setTools, setResources, setResponses, onUpdateTab]);
  
  // Effect to handle OAuth callback logs
  useEffect(() => {
    if (tab.oauthCallbackLogs && tab.oauthCallbackLogs.length > 0) {
      console.log('[OAuth] Adding OAuth callback logs to tab output...');
      // Add OAuth callback logs to the response panel
      tab.oauthCallbackLogs.forEach((log: LogEntry) => {
        addLogEntry(log);
      });
      
      // Clear the OAuth callback logs from the tab
      onUpdateTab(tab.id, { oauthCallbackLogs: undefined });
    }
  }, [tab.oauthCallbackLogs, tab.id, addLogEntry, onUpdateTab]);

  const handleAccessResource = async () => {
    if (!selectedResourceTemplate) return;
    trackEvent('access_resource');
    
    setIsExecuting(true);
    setExecutionStartTime(Date.now());
    
    const uri = selectedResourceTemplate.uriTemplate;
    const result = await accessResource(selectedResourceTemplate, resourceArgs);
    setLastResult(result);
    
    setIsExecuting(false);
    setExecutionStartTime(null);

    if (Object.keys(resourceArgs).length > 0) {
      setResourceAccessHistory(prevHistory => {
        const uriKey = uri as string ?? '';
        const currentList = prevHistory[uriKey] || [];
        if (JSON.stringify(currentList[0]) === JSON.stringify(resourceArgs)) {
          return prevHistory;
        }
        const updatedList = [resourceArgs, ...currentList].slice(0, MAX_HISTORY_ITEMS);
        const newHistory = { ...prevHistory, [uriKey]: updatedList };
        saveData(RESOURCE_HISTORY_KEY, newHistory);
        return newHistory;
      });
    }
  };

  // Wrapper for handleParamChange to determine type
  const handleParamChangeWrapper = (paramName: string, value: any) => {
    if (selectedTool) {
      handleParamChange(paramName, value, 'tool');
    } else if (selectedPrompt) {
      handleParamChange(paramName, value, 'prompt');
    }
  };

  // Wrapper function to handle connect
  const handleConnectWrapper = (
    urlToConnect?: string,
    protocolEraHint?: string,
    preferredTransportHint?: ConnectionTab['preferredTransportHint'],
    source: ConnectSource = 'manual'
  ) => {
    const requestedUrl = urlToConnect || serverUrl;
    trackEvent('connect_attempt', { source, transport_hint: preferredTransportHint ?? getPreferredTransportHint(requestedUrl) ?? 'auto', proxy: tab.useProxy !== false });
    return handleConnect(
      setTools,
      setResources,
      setResponses,
      urlToConnect,
      tab.useProxy, // Pass the current tab's useProxy value
      protocolEraHint === 'stateless'
        || protocolEraHint === 'stateful'
        || protocolEraHint === 'legacy'
        ? protocolEraHint
        : getCatalogProtocolEraHint(requestedUrl),
      preferredTransportHint ?? getPreferredTransportHint(requestedUrl),
      tab.forcedTransport
    );
  };

  const handleSuggestedServerSelect = ({
    endpoint,
    protocolEra,
  }: SuggestedServerSelection) => {
    let title = endpoint.url;
    try {
      title = new URL(endpoint.url).hostname;
    } catch {
      // Catalog validation reports malformed URLs; retain the URL as a safe fallback.
    }
    setServerUrl(endpoint.url);
    onUpdateTab(tab.id, {
      serverUrl: endpoint.url,
      title,
      preferredTransportHint: endpoint.transport,
    });
    return handleConnectWrapper(endpoint.url, protocolEra, endpoint.transport, 'quick_pick');
  };

  useEffect(() => {
    if (!prerequisiteBearerCredential) return;
    if (startedBearerAttemptId.current === prerequisiteBearerCredential.attemptId) return;

    if (normalizeConnectionTarget(serverUrl) !== prerequisiteBearerCredential.targetUrl) {
      setPrerequisiteBearerCredential(null);
      return;
    }

    startedBearerAttemptId.current = prerequisiteBearerCredential.attemptId;
    void handleConnectWrapper(prerequisiteBearerCredential.targetUrl, undefined, undefined, 'reconnect');
    setPrerequisiteBearerCredential((current) => (
      current?.attemptId === prerequisiteBearerCredential.attemptId ? null : current
    ));
  }, [prerequisiteBearerCredential, serverUrl]);

  // Wrapper for handleExecuteTool to save history and display correlated progress.
  const handleExecuteToolWrapper = async () => {
    if (!selectedTool || !client || otherExecuting) return;
    const toolName = selectedTool.name;
    const request = toolCallProgress.begin(toolName);
    if (!request) return;

    const startedAt = Date.now();
    // History keeps the arguments as sent, so copy and replay match the wire.
    let sentArguments: Record<string, unknown> | undefined;
    try {
      const result = await handleExecuteTool((args) => { sentArguments = args; }, request.report);
      // A stale request cannot clear a newer spinner or populate a reconnected tab.
      if (!request.isCurrent()) return;
      setLastResult(result);
      if (sentArguments) playgroundHistory.recordCall(toolName, sentArguments, result, Date.now() - startedAt);

      if (Object.keys(toolParams).length > 0) {
        setToolCallHistory(prevHistory => {
          const toolNameKey = toolName as string ?? '';
          const currentList = prevHistory[toolNameKey] || [];
          if (JSON.stringify(currentList[0]) === JSON.stringify(toolParams)) {
            return prevHistory;
          }
          const updatedList = [toolParams, ...currentList].slice(0, MAX_HISTORY_ITEMS);
          const newHistory = { ...prevHistory, [toolNameKey]: updatedList };
          saveData(TOOL_HISTORY_KEY, newHistory);
          return newHistory;
        });
      }
    } finally {
      request.finish();
    }
  };

  // Wrapper for handleExecutePrompt
  const handleExecutePromptWrapper = async () => {
    if (!selectedPrompt || !client) return;
    
    setIsExecuting(true);
    setExecutionStartTime(Date.now());
    
    const result = await handleExecutePrompt();
    setLastResult(result);
    
    setIsExecuting(false);
    setExecutionStartTime(null);
  };

  // Wrapper for handleDisconnect to include state cleanup
  const handleDisconnectWrapper = async () => {
    await handleDisconnect();
    setTools([]);
    setResources([]);
    setPrompts([]);
    setSelectedTool(null);
    setSelectedResourceTemplate(null);
    setSelectedPrompt(null);
    setToolParams({});
    setResourceArgs({});
    setPromptParams({});
    console.log(`[DEBUG] Tab ${tab.id}: Cleared state after disconnect.`);
  };

  // Handler for "Run again" functionality
  const handleRunAgain = async (callContext?: LogEntry['callContext']) => {
    if (!callContext || !client || connectionStatus !== 'Connected') {
      console.error('[Run Again] Missing call context, client, or not connected');
      return;
    }

    const { type, name, params } = callContext;
    
    if (type === 'tool') {
      // Find and select the tool
      const tool = tools.find(t => t.name === name);
      if (tool) {
        console.log(`[Run Again] Re-executing tool: ${name}`);
        addLogEntry({ type: 'info', data: `Re-executing tool: ${name}...` });
        
        // Select the tool and set params
        handleSelectTool(tool);
        setToolParams(params || {});
        
        // Execute after a small delay to ensure state updates
        setTimeout(() => {
          handleExecuteToolWrapper();
        }, 100);
      } else {
        addLogEntry({ type: 'error', data: `Tool not found: ${name}` });
      }
    } else if (type === 'resource') {
      // Check if it's a direct resource or template
      const resource = resources.find(r => r.uri === name);
      const template = resourceTemplates.find(rt => rt.uriTemplate === name);
      
      if (resource || template) {
        console.log(`[Run Again] Re-accessing resource: ${name}`);
        addLogEntry({ type: 'info', data: `Re-accessing resource: ${name}...` });
        
        // Select the resource/template and set args
        if (resource) {
          handleSelectResourceTemplate({ uriTemplate: name });
        } else if (template) {
          handleSelectResourceTemplate(template);
        }
        setResourceArgs(params || {});
        
        // Access after a small delay to ensure state updates
        setTimeout(() => {
          handleAccessResource();
        }, 100);
      } else {
        addLogEntry({ type: 'error', data: `Resource not found: ${name}` });
      }
    }
  };

  // Determine button disabled states
  const isConnected = connectionStatus === 'Connected';
  const isDisconnected = connectionStatus === 'Disconnected';
  const isFirstConnection = recentServers.length === 0
    && !serverUrl.trim()
    && isDisconnected
    && !connectionError
    && !isAuthFlowActive;
  // Recent servers are loaded synchronously by useConnection. Returning
  // visitors start in the workspace on the first commit.
  const showLanding = landingEligible
    && recentServers.length === 0
    && !hasStartedFirstConnection
    && isDisconnected
    && !connectionError
    && !isAuthFlowActive;

  const handleLandingConnect = (selection?: SuggestedServerSelection) => {
    setHasStartedFirstConnection(true);
    return selection ? handleSuggestedServerSelect(selection) : handleConnectWrapper();
  };

  // Recent chips reconnect the way RecentServersPanel does: set the URL, then connect to it.
  const handleLandingRecentConnect = (url: string) => {
    if (isConnecting) return;
    setHasStartedFirstConnection(true);
    handleServerUrlChange(url);
    return handleConnectWrapper(url, undefined, undefined, 'recent_chip');
  };

  // Wrapper function for the refresh button
  const handleRefreshAllLists = () => {
    if (!isConnected) return;
    trackEvent('refresh_capabilities');
    addLogEntry({ type: 'info', data: 'Refreshing all lists...' });
    handleListTools('refresh');
    handleListResources('refresh');
    handleListResourceTemplates('refresh');
    handleListPrompts('refresh');
  };

  // Rendered on its own for tabs with a server, and inside the landing's
  // "Advanced options" disclosure for empty tabs.
  const connectionPanel = (
    <ConnectionPanel
      serverUrl={serverUrl}
      setServerUrl={handleServerUrlChange}
      connectionStatus={connectionStatus}
      transportType={transportType}
      protocolEra={protocolEra}
      protocolVersion={protocolVersion}
      isConnecting={isConnecting}
      isConnected={isConnected}
      isDisconnected={isDisconnected}
      connectionStartTime={connectionStartTime}
      handleConnect={handleConnectWrapper}
      handleDisconnect={handleDisconnectWrapper}
      handleAbortConnection={handleAbortConnection}
      recentServers={recentServers}
      connectionError={connectionError}
      clearConnectionError={clearConnectionError}
      useProxy={tab.useProxy}
      setUseProxy={(useProxy: boolean) => onUpdateTab(tab.id, { useProxy })}
      isProxied={isProxied} // Pass the new prop
      isAuthFlowActive={isAuthFlowActive}
      oauthProgress={oauthProgress}
      oauthUserInfo={oauthUserInfo}
      isOAuthConnection={isOAuthConnection}
      catalogAuthType={tab.catalogAuthType}
      diagnosticTransport={tab.preferredTransportHint || 'unknown'}
      credentialHeader={credentialHeader}
      credentialValue={catalogCredential}
      setCredentialValue={setCatalogCredential}
      credentialInputId={`${tab.id}-catalog-credential`}
      autoFocusUrl={isFirstConnection && hasStartedFirstConnection}
      connectionStages={stages}
      connectedSummary={isConnected ? (actions => (
        <ConnectedSummary
          actions={actions}
          resilienceAction={transportType === 'streamable-http' && (
            <React.Suspense fallback={null}>
              <SessionResiliencePanel key={`${serverUrl}-${isProxied}-${protocolVersion}`}
                endpoint={normalizeConnectionTarget(serverUrl)} stateless={protocolEra === 'modern'}
                protocolVersion={protocolVersion} headers={requestHeaders} oauthToken={isOAuthConnection ? accessToken : undefined}
                proxyUrl={isProxied ? import.meta.env.VITE_PROXY_URL : undefined}
                getFirebaseToken={async () => currentUser ? currentUser.getIdToken() : undefined} />
            </React.Suspense>
          )}
          originalServerUrl={tab.serverUrl === serverUrl ? tab.originalServerUrl : undefined}
          serverName={serverIdentity?.title || serverIdentity?.name}
          serverVersion={serverIdentity?.version}
          serverDescription={serverIdentity?.description || client?.getInstructions?.()}
          serverUrl={serverUrl}
          protocolVersion={protocolVersion}
          transportType={transportType}
          authMode={authMode}
          isProxied={isProxied}
          counts={capabilityCounts}
          discovery={discovery}
          listStage={listStage}
          nextAction={nextAction}
          reportHref={reportHref}
          onCallTool={focusFirstTool}
          onRetryLists={handleRefreshAllLists}
          connectionKey={`${serverUrl}|${protocolVersion}|${transportType}`}
        />
      )) : undefined}
      showConnectionShare={nextAction !== 'share-report'}
      defaultAdvancedOpen={openAdvancedOnArrival}
    />
  );

  const workbenchRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const workbench = workbenchRef.current;
    if (!workbench || !isConnected || !isActive) return;
    const scroller = workbench.closest('.main-content');
    const updateHeight = () => {
      const top = workbench.getBoundingClientRect().top + (scroller?.scrollTop ?? 0);
      workbench.style.setProperty('--workbench-top', `${top}px`);
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    // Header content can wrap or expand independently of the viewport.
    let ancestor = workbench.parentElement;
    while (ancestor) {
      observer.observe(ancestor);
      for (const sibling of ancestor.children) {
        if (!sibling.contains(workbench)) observer.observe(sibling);
      }
      ancestor = ancestor.parentElement;
    }
    window.addEventListener('resize', updateHeight);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateHeight);
    };
  }, [isConnected, isActive]);

  return (
    <div 
      className={`tab-content-panel ${isActive ? '' : 'd-none'}`}
      data-tab-id={tab.id}
      style={{ 
        height: '100%',
        position: isActive ? 'static' : 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        display: 'flex',
        flexDirection: 'column'
      }}
    >
      {showLanding ? (
        <LandingHero
          isActive={isActive}
          serverUrl={serverUrl}
          onServerUrlChange={handleServerUrlChange}
          onConnect={handleLandingConnect}
          isConnecting={isConnecting}
          recentServers={recentServers}
          onConnectRecent={handleLandingRecentConnect}
          onRemoveRecentServer={removeRecentServer}
          advancedOptions={connectionPanel}
          defaultShowAdvanced={openAdvancedOnArrival}
        />
      ) : connectionPanel}

      {shareLinkNotice && <p role="status" className="small text-muted px-3">{shareLinkNotice}</p>}

      {/* OAuth authorization prerequisite */}
      {needsOAuthConfig && oauthConfigServerUrl && (
        <OAuthConfig
          serverUrl={oauthConfigServerUrl}
          prerequisite={oauthPrerequisite || undefined}
          onSignIn={oauthPrerequisite?.kind === 'proxy_authentication_required'
            || (oauthPrerequisite?.kind === 'proxy_limit_reached' && !currentUser)
            ? loginWithGoogle
            : undefined}
          onBearerToken={oauthPrerequisite?.supportsBearerToken ? async (token) => {
            setPrerequisiteBearerCredential({
              targetUrl: normalizeConnectionTarget(oauthConfigServerUrl),
              authorization: renderOAuthAuthorizationHeader(
                oauthPrerequisite.authorizationHeaderTemplate,
                token
              ),
              attemptId: ++nextBearerAttemptId.current,
            });
            clearOAuthConfigNeed();
          } : undefined}
          onConfigured={async () => {
            clearOAuthConfigNeed();
            try {
              const activeTabs = localStorage.getItem('mcpConnectionTabs');
              if (activeTabs) sessionStorage.setItem('oauth_tabs_before_redirect', activeTabs);
              sessionStorage.setItem('oauth_tab_id', tab.id);
              sessionStorage.setItem('oauth_return_view', JSON.stringify({
                activeView: 'playground',
                activeTabId: tab.id,
                timestamp: Date.now()
              }));

              addLogEntry({
                type: 'info',
                data: '🔐 OAuth client configured. Continuing secure authorization...'
              });
              handleConnectWrapper(undefined, undefined, undefined, 'reconnect');
            } catch (error) {
              console.error('[OAuth Config] Failed to continue auth flow:', error);
              addLogEntry({
                type: 'error',
                data: `Failed to continue OAuth authorization: ${error instanceof Error ? error.message : 'Unknown error'}`
              });
            }
          }}
          onCancel={() => {
            clearOAuthConfigNeed();
          }}
        />
      )}

      {!showLanding && isConnected && playgroundHistory.interfaceDiff && (
        <InterfaceChangeStrip
          diff={playgroundHistory.interfaceDiff}
          onDismiss={playgroundHistory.dismissInterfaceDiff}
        />
      )}
      {!showLanding && (
      <div ref={workbenchRef} className={`playground-layout flex-grow-1 ${isConnected ? 'playground-workbench' : 'playground-idle'}`}>
        {!isConnected && (
          <div className="w-100 idle-onboarding-layout">
            {isFirstConnection ? (
              <SuggestedServersPanel
                onServerSelect={handleSuggestedServerSelect}
                isConnected={isConnected}
                isConnecting={isConnecting}
              />
            ) : (
              <div className="row g-3">
                {recentServers.length > 0 && (
                  <div className="col-12">
                    <RecentServersPanel
                      recentServers={recentServers}
                      setServerUrl={handleServerUrlChange}
                      handleConnect={(url) => handleConnectWrapper(url, undefined, undefined, 'recent_chip')}
                      removeRecentServer={removeRecentServer}
                      isConnected={isConnected}
                      isConnecting={isConnecting}
                    />
                  </div>
                )}
                <div className="col-12">
                  <SuggestedServersPanel
                    onServerSelect={handleSuggestedServerSelect}
                    isConnected={isConnected}
                    isConnecting={isConnecting}
                  />
                </div>
              </div>
            )}
            <AwaitingConnectionPanel showSteps={recentServers.length === 0 && !onboarding.completed.includes('tool')} />
          </div>
        )}
        {isConnected && (
          <>
            <section className="workbench-pane workbench-capabilities" aria-label="Server capabilities">
            <UnifiedPanel
              tools={tools}
              resources={resources}
              resourceTemplates={resourceTemplates}
              prompts={prompts}
              selectedTool={selectedTool}
              selectedResourceTemplate={selectedResourceTemplate}
              selectedPrompt={selectedPrompt}
              handleSelectTool={handleSelectTool}
              handleSelectResource={handleSelectResource}
              handleSelectResourceTemplate={handleSelectResourceTemplate}
              handleSelectPrompt={handleSelectPrompt}
              connectionStatus={connectionStatus}
              onRefreshLists={handleRefreshAllLists}
              isConnecting={isConnecting}
              onOpenTestPlan={() => {
                setHistoryTestPlan(null);
                setShowDeterministicTests(true);
              }}
              shortcutEnabled={isActive}
              discovery={discovery}
              offered={offeredCapabilities}
              revealToolsRequest={revealToolsRequest}
            />
            </section>
            <section className="workbench-pane workbench-request" aria-label="Request builder">
              <ParamsPanel
                selectedTool={selectedTool}
                selectedResourceTemplate={selectedResourceTemplate}
                selectedPrompt={selectedPrompt}
                toolParams={toolParams}
                resourceArgs={resourceArgs}
                promptParams={promptParams}
                isConnected={isConnected}
                isConnecting={isConnecting}
                handleParamChange={handleParamChangeWrapper}
                handleResourceArgChange={handleResourceArgChange}
                handleExecuteTool={handleExecuteToolWrapper}
                handleExecutePrompt={handleExecutePromptWrapper}
                handleAccessResource={handleAccessResource}
                parseUriTemplateArgs={parseUriTemplateArgs}
                toolHistory={toolCallHistory[selectedTool?.name as string ?? ''] || []}
                resourceHistory={resourceAccessHistory[selectedResourceTemplate?.uriTemplate as string ?? ''] || []}
                setToolParams={setToolParams}
                setResourceArgs={setResourceArgs}
                isExecuting={isExecuting}
                executionStartTime={executionStartTime}
                toolCallProgress={toolCallProgress.progress}
                firstToolName={tools[0]?.name}
                onOpenFirstTool={() => { if (tools[0]) handleSelectTool(tools[0]); }}
                openHistoryRequest={openHistoryRequest}
                callHistoryCount={playgroundHistory.calls.length}
                renderCallHistory={(showRequest) => (
                  <CallHistoryPanel
                    calls={playgroundHistory.calls}
                    availableToolNames={new Set(tools.map((tool) => tool.name))}
                    canRun={isConnected && !isConnecting && !isExecuting}
                    onReplay={(entry) => {
                      playgroundHistory.replayCall(entry);
                      if (entry.argumentsRedacted) showRequest();
                    }}
                    onClearServer={playgroundHistory.clearServerHistory}
                    onClearAll={playgroundHistory.clearAllHistory}
                    onCreateTestPlan={(callIds) => {
                      const converted = createTestPlanFromHistory(playgroundHistory.calls, tools, tab.serverUrl || serverUrl, { callIds });
                      const skipped = [
                        converted.duplicateCount > 0 ? `${converted.duplicateCount} repeated` : '',
                        converted.unavailableCount > 0 ? `${converted.unavailableCount} for tools no longer listed` : '',
                      ].filter(Boolean).join(', ');
                      setHistoryTestPlan({
                        plan: converted.plan,
                        notice: `Created ${converted.convertedCount} ${converted.convertedCount === 1 ? 'case' : 'cases'} from call history`
                          + `${skipped ? ` (skipped ${skipped})` : ''}.`
                          + `${converted.redactedCount > 0 ? ` ${converted.redactedCount} with redacted arguments are unselected; edit them before running.` : ''}`
                          + ' Review the assertions, then save the plan to run it again later.',
                      });
                      setShowDeterministicTests(true);
                    }}
                  />
                )}
              />
            </section>
            <section className="workbench-pane workbench-response" aria-label="Server response">
              <OutputPanel
                callHistoryCount={playgroundHistory.calls.length}
                onOpenHistory={() => setOpenHistoryRequest((count) => count + 1)}
                onCallTool={focusFirstTool}
                lastResult={lastResult}
                responses={responses}
                autoScroll={autoScroll}
                setAutoScroll={setAutoScroll}
                handleClearResponse={handleClearResponse}
                isConnected={isConnected}
                spaces={spaces}
                onAddCardToSpace={onAddCardToSpace}
                serverUrl={tab.serverUrl || serverUrl}
                selectedTool={selectedTool}
                selectedResourceTemplate={selectedResourceTemplate}
                toolParams={toolParams}
                resourceArgs={resourceArgs}
                onRunAgain={handleRunAgain}
                useProxy={isProxied}
                shareReportHref={showShareHint ? reportHref : undefined}
                onDismissShareHint={() => dismissHint('share-report')}
              />
            </section>
          </>
        )}
      </div>
      )}
      {!showLanding && isConnected && <WorkbenchStatusBar isProxied={isProxied} />}
      <DeterministicTestPanel
        open={showDeterministicTests}
        onClose={() => {
          setShowDeterministicTests(false);
          setHistoryTestPlan(null);
        }}
        initialPlan={historyTestPlan?.plan ?? null}
        initialNotice={historyTestPlan?.notice}
        tools={tools}
        client={client}
        serverUrl={tab.serverUrl || serverUrl}
        connectionSummary={`${transportType === 'legacy-sse' ? 'Legacy SSE' : 'Streamable HTTP'} · ${protocolEra || 'negotiated session'}${isOAuthConnection ? ' · OAuth' : ''}${isProxied ? ' · proxy' : ''}`}
      />
    </div>
  );
};

export default TabContent;
