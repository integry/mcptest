import { safeParsePublicReport, type PublicReport } from './reportArtifact';
import { diffPublicReports, type ReportDiff } from './reportDiff';

/** Bound the input before running the shared recursive report validators/diff. */
export const MAX_HANDOFF_BYTES = 1_048_576;
const MAX_DEPTH = 32;
const MAX_NODES = 50_000;
const MAX_CHILDREN = 512;

const UNKNOWN = 'Not recorded';
const RUNTIMES = ['browser', 'headless'] as const;
type Runtime = typeof RUNTIMES[number] | 'unknown';
const SECTION_LABELS = {
  protocol: 'Protocol',
  transport: 'Transport',
  capabilities: 'Capability discovery',
  cors: 'CORS',
  performance: 'Performance',
  security: 'Security',
  sessionResilience: 'Session resilience',
  toolListConsistency: 'Tool list consistency',
} as const;
const PROTOCOL_VERSIONS = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25', '2026-07-28'];
const DIFF_LABELS: Array<[keyof ReportDiff['counts'], string]> = [
  ['breaking', 'Breaking'], ['risk', 'Risk'], ['unknown', 'Unknown'],
  ['removal', 'Removal'], ['addition', 'Addition'], ['change', 'Other change'],
];

export class HandoffReadError extends Error {}

export interface ReleaseHandoff {
  rows: { label: string; baseline: string; candidate: string }[];
  endpointRelation: string;
  comparison: string;
  counts?: { label: string; count: number }[];
}

const boundedTree = (root: unknown): boolean => {
  const stack = [{ value: root, depth: 0 }];
  let nodes = 0;
  while (stack.length) {
    const { value, depth } = stack.pop()!;
    if (++nodes > MAX_NODES || depth > MAX_DEPTH) return false;
    if (typeof value === 'number' && !Number.isFinite(value)) return false;
    if (value !== null && typeof value === 'object') {
      const children = Object.values(value);
      if (children.length > MAX_CHILDREN) return false;
      for (const child of children) stack.push({ value: child, depth: depth + 1 });
    }
  }
  return true;
};

export const readHandoffReport = (json: string): PublicReport => {
  // Byte rather than UTF-16 length: a multi-byte document may exceed the cap.
  if (new TextEncoder().encode(json).byteLength > MAX_HANDOFF_BYTES) {
    throw new HandoffReadError('Report exceeds the 1 MiB file limit.');
  }
  let raw: unknown;
  try { raw = JSON.parse(json); }
  catch { throw new HandoffReadError('File is not valid JSON. Export a JSON report in mcptest.'); }
  if (!boundedTree(raw)) throw new HandoffReadError('Report exceeds the supported structure limits.');
  try {
    const result = safeParsePublicReport(raw);
    if (result.success && new Set(result.data.sections.map(section => section.id)).size === result.data.sections.length
        && Number.isFinite(Date.parse(result.data.generatedAt))
        && (!result.data.capabilityInventory || Number.isFinite(Date.parse(result.data.capabilityInventory.observedAt)))) {
      return result.data;
    }
  } catch { /* Never expose a validator exception that can include input text. */ }
  throw new HandoffReadError('File is not a supported mcptest v2 JSON report. Re-export it from the current reporter or CI gate.');
};

const recordedRuntime = (report: PublicReport): Runtime => {
  // Only successful negotiation metadata explicitly records the evaluator runtime.
  // Route alone does NOT distinguish a direct headless check from browser CORS.
  const values = report.sections.filter(section => section.id === 'protocol' && section.status === 'evaluated')
    .flatMap(section => section.evidence)
    .flatMap(({ metadata }) => (
      metadata && typeof metadata === 'object' && !Array.isArray(metadata) && Object.prototype.hasOwnProperty.call(metadata, 'evaluationRuntime')
        ? [(metadata as Record<string, unknown>).evaluationRuntime] : []
    ));
  return values.length && values.every(value => value === values[0])
    && RUNTIMES.some(runtime => runtime === values[0])
    ? values[0] as Runtime : 'unknown';
};

const runtimeLabel = (report: PublicReport) => (
  { browser: 'Browser', headless: 'Headless (CLI / CI)', unknown: UNKNOWN }[recordedRuntime(report)]
);
const access = (report: PublicReport) => report.capabilityInventory?.authentication ?? UNKNOWN;
const route = (report: PublicReport) => report.provenance.route === 'unknown' ? UNKNOWN : report.provenance.route;
const recordedInventoryRoute = (report: PublicReport) => report.capabilityInventory?.provenance.route ?? UNKNOWN;
const iso = (value: string) => new Date(value).toISOString();
const countCompatibility = (report: PublicReport, status: string) => report.compatibility
  ? String(Object.values(report.compatibility.assessments).filter(assessment => assessment.status === status).length)
  : UNKNOWN;

// No endpoint, filename, tool name, request/response, free text, fingerprint,
// generator commit, arbitrary protocol version, or other untrusted string ever
// enters the preview/download. All values below are canonicalized or enums/counts.
const evidenceRows: Array<[string, (report: PublicReport) => string]> = [
  ['Artifact generated (UTC)', report => iso(report.generatedAt)],
  ['Recorded evaluator', runtimeLabel],
  ['Recorded route', route],
  ['Capability observation (UTC)', report => report.capabilityInventory ? iso(report.capabilityInventory.observedAt) : UNKNOWN],
  ['Capability observation route', recordedInventoryRoute],
  ['Capability access', access],
  ['Outcome', report => report.outcome.status],
  ['Authorization prerequisite', report => report.outcome.authorizationPrerequisite?.state ?? UNKNOWN],
  ['Release decision', report => report.releaseDecision?.status ?? UNKNOWN],
  ['Score', report => report.score ? `${report.score.percentage.toFixed(1)}% (${report.score.earned}/${report.score.maximum})` : UNKNOWN],
  ['Protocol version', report => PROTOCOL_VERSIONS.find(version => version === report.protocol?.version) ?? (report.protocol?.version ? 'Other version (withheld)' : UNKNOWN)],
  ['Transport type', report => ['streamable-http', 'legacy-sse'].find(transport => transport === report.transport?.type) ?? (report.transport?.type ? 'Other transport (withheld)' : UNKNOWN)],
  ...Object.entries(SECTION_LABELS).map(([id, label]): [string, (report: PublicReport) => string] => [
    label, report => report.sections.find(section => section.id === id)?.status ?? UNKNOWN,
  ]),
  ['Tool list', report => report.capabilityInventory?.tools.status ?? UNKNOWN],
  ['Resource list', report => report.capabilityInventory?.resources.status ?? UNKNOWN],
  ['Resource template list', report => report.capabilityInventory?.resourceTemplates.status ?? UNKNOWN],
  ['Prompt list', report => report.capabilityInventory?.prompts.status ?? UNKNOWN],
  ['Client profiles: compatible', report => countCompatibility(report, 'compatible')],
  ['Client profiles: caveats', report => countCompatibility(report, 'compatible-with-caveats')],
  ['Client profiles: incompatible', report => countCompatibility(report, 'incompatible')],
  ['Client profiles: unknown', report => countCompatibility(report, 'unknown')],
];

const comparableEndpoint = (value: string): boolean => {
  try {
    const url = new URL(value);
    // Redacted values can collapse distinct targets to the same spelling.
    // Avoid claiming identity when a URL contains components that may be hidden.
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      && !url.search && !url.hash && !/redacted/i.test(decodeURIComponent(value));
  } catch { return false; }
};

export const createReleaseHandoff = (baseline: PublicReport, candidate: PublicReport): ReleaseHandoff => {
  const equalEndpoint = baseline.target.testedEndpoint === candidate.target.testedEndpoint;
  const comparableTarget = equalEndpoint && comparableEndpoint(baseline.target.testedEndpoint);
  const result: ReleaseHandoff = {
    rows: evidenceRows.map(([label, project]) => ({
      label, baseline: project(baseline), candidate: project(candidate),
    })),
    endpointRelation: !equalEndpoint
      ? 'Recorded endpoint strings differ (both withheld).'
      : !comparableTarget
        ? 'Recorded endpoint strings match but identity is uncertain (both withheld).'
        : 'Recorded endpoint strings match (both withheld); deployment identity is not verified.',
    comparison: '',
  };
  if (!comparableTarget) {
    result.comparison = 'Change counts omitted: the recorded endpoints cannot be reliably matched.';
  } else if (Date.parse(baseline.generatedAt) >= Date.parse(candidate.generatedAt)) {
    result.comparison = 'Change counts omitted: the selected baseline must precede the candidate.';
  } else if (recordedRuntime(baseline) === 'unknown' || recordedRuntime(baseline) !== recordedRuntime(candidate)
      || route(baseline) === UNKNOWN || route(baseline) !== route(candidate)
      || access(baseline) === UNKNOWN || access(baseline) !== access(candidate)) {
    result.comparison = 'Change counts omitted: evaluator runtime, route and capability access must match and be recorded in both reports.';
  } else if (!baseline.capabilityInventory || !candidate.capabilityInventory
      || recordedInventoryRoute(baseline) !== route(baseline) || recordedInventoryRoute(candidate) !== route(candidate)
      || baseline.capabilityInventory.provenance.testedEndpoint !== candidate.capabilityInventory.provenance.testedEndpoint
      || !comparableEndpoint(baseline.capabilityInventory.provenance.testedEndpoint)
      || [baseline, candidate].some(report => (report.target.negotiatedEndpoint ?? report.target.testedEndpoint)
        !== report.capabilityInventory?.provenance.testedEndpoint)) {
    result.comparison = 'Change counts omitted: capability observation provenance does not establish a matching endpoint and route.';
  } else if (Date.parse(baseline.capabilityInventory.observedAt) >= Date.parse(candidate.capabilityInventory.observedAt)) {
    result.comparison = 'Change counts omitted: capability observation times do not establish baseline-before-candidate chronology.';
  } else {
    const diff = diffPublicReports(baseline, candidate);
    result.counts = DIFF_LABELS.map(([key, label]) => ({ label, count: diff.counts[key] }));
    result.comparison = 'Changes classified by the report comparator. Counts cover only comparable retained evidence; zero is not proof of compatibility.';
  }
  return result;
};

export const HANDOFF_LIMITATIONS = [
  'Local handoff of two imported, operator-selected v2 reports. No probes were performed or data uploaded by this tool.',
  'Artifact timestamps are generation times, not proof of live availability. Runtime and route come from recorded evidence; unrecorded fields stay unknown.',
  'Client profile assessments are inference, not live verification in those client applications. Evaluated sections do not prove all optional behaviors were tested. Score bases can differ between runtimes and report versions.',
  'Reports are not signed or independently authenticated here. Matching endpoint strings and access modes do not establish deployment, credential scope or artifact authenticity.',
  'No endpoint URLs, filenames, tool names, argument values, response contents, findings text or credentials are included.',
] as const;

export const releaseHandoffMarkdown = (handoff: ReleaseHandoff): string => [
  '# MCP release handoff',
  '',
  handoff.endpointRelation,
  '',
  '| Evidence | Selected baseline | Candidate |',
  '| --- | --- | --- |',
  ...handoff.rows.map(row => `| ${row.label} | ${row.baseline} | ${row.candidate} |`),
  '',
  '## Change summary',
  '',
  handoff.comparison,
  ...(handoff.counts ? ['', ...handoff.counts.map(({ label, count }) => `- ${label}: ${count}`)] : []),
  '',
  '## Limits of this evidence',
  '',
  ...HANDOFF_LIMITATIONS.map(note => `- ${note}`),
  '',
].join('\n');
