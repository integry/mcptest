import { useLayoutEffect, useRef, useState } from 'react';
import type { Client, RequestOptions } from '@modelcontextprotocol/client';
import { redactHistoryText } from '../utils/callHistory';

type ProgressCallback = NonNullable<RequestOptions['onprogress']>;

export interface ToolCallProgress {
  toolName: string;
  progress: number;
  total?: number;
  message?: string;
}

interface ProgressRequest {
  report: ProgressCallback;
  isCurrent: () => boolean;
  finish: () => boolean;
}

/** One transient, request-scoped server notification, never part of call history. */
export function useToolCallProgress(client: Client | null, connected: boolean) {
  const [progress, setProgress] = useState<ToolCallProgress>();
  const [startedAt, setStartedAt] = useState<number>();
  const current = useRef<symbol | undefined>(undefined);
  const connection = useRef({ client, connected });

  useLayoutEffect(() => {
    connection.current = { client, connected };
    current.current = undefined;
    setProgress(undefined);
    setStartedAt(undefined);
    return () => { current.current = undefined; connection.current = { client: null, connected: false }; };
  }, [client, connected]);

  const begin = (toolName: string): ProgressRequest | undefined => {
    if (!client || !connected || current.current || connection.current.client !== client || !connection.current.connected) return;
    const token = Symbol();
    current.current = token;
    setStartedAt(Date.now());
    const isCurrent = () => current.current === token;
    return {
      isCurrent,
      report: update => {
        if (!isCurrent() || !Number.isFinite(update.progress)) return;
        // A notification is a reported amount, not a percent or a completion
        // signal. Do not invent a total or infer that the operation succeeded.
        const total = Number.isFinite(update.total) ? update.total : undefined;
        const message = typeof update.message === 'string'
          ? redactHistoryText(update.message.slice(0, 1000)).slice(0, 200).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
          : undefined;
        setProgress({ toolName: toolName.slice(0, 120), progress: update.progress, total, message });
      },
      finish: () => {
        if (!isCurrent()) return false;
        current.current = undefined;
        setProgress(undefined);
        setStartedAt(undefined);
        return true;
      },
    };
  };

  return { progress, startedAt, begin };
}
