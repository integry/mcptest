import {
  getEvaluationPercentage,
  resolveEvaluationOutcome,
  type EvaluationReport,
} from './evaluation';
import type { ReleaseReadinessStatus } from './releaseReadiness';

export interface TestedServerHistoryEntry {
  url: string;
  score: number | null;
  timestamp: number;
  /** Status recorded when this evaluation ran; absent for older history. */
  releaseStatus?: ReleaseReadinessStatus;
  outcome?: EvaluationReport['outcome'];
  authenticationRequirement?: EvaluationReport['authenticationRequirement'];
}

const getServerUrlIdentity = (value: string): string => {
  const trimmedValue = value.trim();
  try {
    const withProtocol = /^https?:\/\//i.test(trimmedValue)
      ? trimmedValue
      : `https://${trimmedValue}`;
    return new URL(withProtocol).toString();
  } catch {
    return trimmedValue;
  }
};

export const createTestedServerHistoryEntry = (
  report: EvaluationReport,
  timestamp = Date.now(),
  releaseStatus?: ReleaseReadinessStatus
): TestedServerHistoryEntry => {
  const outcome = resolveEvaluationOutcome(report);
  const recordedVerdict = releaseStatus ? { releaseStatus } : {};
  if (outcome !== 'scored') {
    return {
      url: report.serverUrl,
      score: null,
      timestamp,
      outcome,
      ...recordedVerdict,
      ...(report.authenticationRequirement
        ? { authenticationRequirement: report.authenticationRequirement }
        : {}),
    };
  }

  return {
    url: report.serverUrl,
    score: Math.round(getEvaluationPercentage(report)),
    timestamp,
    outcome: 'scored',
    ...recordedVerdict,
  };
};

export const getTestedServerResultLabel = (
  server: TestedServerHistoryEntry
): string => {
  if (server.authenticationRequirement?.kind === 'proxy') {
    return 'mcptest login required - not scored';
  }
  if (server.outcome === 'authorization-required') {
    return 'Authorization required - not scored';
  }
  if (server.outcome === 'partial') return 'Partial evaluation - not scored';
  if (server.outcome === 'failed') return 'Evaluation failed - not scored';
  return typeof server.score === 'number' ? `Evaluation score: ${server.score}%` : 'Not scored';
};

/**
 * Describe the historical decision, not a new inference from its numeric score.
 * 'Unknown' is a recorded verdict; 'not recorded' means evidence is absent.
 */
export const getReleaseVerdictLabel = (status?: ReleaseReadinessStatus): string => {
  switch (status) {
    case 'ready': return 'Release verdict: no release blockers found';
    case 'review': return 'Release verdict: review before shipping';
    case 'blocked': return 'Release verdict: blocked';
    case 'authorization-required': return 'Release verdict: authorization required';
    case 'unknown': return 'Release verdict: unknown';
    default: return 'Release verdict: not recorded';
  }
};

export const upsertTestedServerHistoryEntry = (
  servers: readonly TestedServerHistoryEntry[],
  newServer: TestedServerHistoryEntry
): TestedServerHistoryEntry[] => {
  const newServerIdentity = getServerUrlIdentity(newServer.url);
  return [
    newServer,
    ...servers.filter((server) => getServerUrlIdentity(server.url) !== newServerIdentity),
  ];
};
