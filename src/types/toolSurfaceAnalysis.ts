import type { ToolContextCostV1 } from './toolContextCost';

export const TOOL_SURFACE_ANALYSIS_VERSION = '1.0.0' as const;

export type ToolSurfaceAnalysisVersion = typeof TOOL_SURFACE_ANALYSIS_VERSION;

export type ToolSurfaceSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export type ToolSurfaceFindingCategory =
  | 'availability'
  | 'context-cost'
  | 'ambiguity'
  | 'description-quality'
  | 'schema-quality'
  | 'capability-risk'
  | 'prompt-like-description'
  | 'annotations';

/**
 * Stable ids of the tool-annotation findings. Each has a section in the
 * diagnostics reference under its release-priority id (`tool.<id>`).
 */
export const TOOL_ANNOTATION_FINDING_IDS = [
  'annotations.coverage',
  'annotations.missing-safety-hints',
  'annotations.missing-title',
  'annotations.hint-name-mismatch',
  'annotations.client-treatment',
] as const;

export type ToolAnnotationFindingId = typeof TOOL_ANNOTATION_FINDING_IDS[number];

/** Stable id of the bounded input-schema description review signal. */
export const SCHEMA_PROMPT_LIKE_FINDING_ID = 'schema.prompt-like-text' as const;

/** Version 1 covers only inline input-schema descriptions visited by the bounded
 * lexical review. Absence means the report did not record this assessment. */
export interface InputSchemaDescriptionCoverageV1 {
  version: 1;
  status: 'complete' | 'partial' | 'unavailable';
}

// Public artifacts are imported data, not authenticated analyzer output. A
// claimed "complete" scan must agree with the other evidence that survived the
// report. Keep this small structural interface compatible with older parsers,
// whose additional metric fields are not necessarily known.
interface SchemaDescriptionCoverageEvidence {
  version: string;
  inputSchemaDescriptionCoverage?: InputSchemaDescriptionCoverageV1;
  findingCount: number;
  toolDefinitions?: unknown;
  toolContractEvidence?: { tools: readonly { name: string }[] };
  metrics: {
    toolCount: number;
    toolListStatus?: unknown;
    validToolCount?: unknown;
    malformedToolCount?: unknown;
    schemas?: unknown;
  };
  findings: Record<string, readonly {
    id: string;
    summary: string;
    evidence: readonly { path: string; detail: string }[];
    omittedEvidenceCount: number;
  }[]>;
}

const unrelatedBudgetEvidence = ({ path, detail }: { path: string; detail: string }): boolean =>
  path === '$.tools[*].name|description' || path === '$.tools[*].name' || path === '$.tools[*].description'
  // Canonical serialization uses the same path as tool-count omissions and
  // bounded ordering ties. Only the analyzer's fixed fingerprint-specific
  // explanation establishes that this particular budget is independent.
  || (path === '$.tools' && detail.startsWith('Canonical serialization was truncated at deterministic '));

// Contract snapshots can legitimately be partial (redaction, retention limits,
// duplicate source names) even though every source description was scanned.
// Only contradictions in the names actually retained discredit that scan.
const retainedDefinitionNamesAgree = (
  definitions: unknown, contract: SchemaDescriptionCoverageEvidence['toolContractEvidence'], toolCount: number
): boolean => {
  // A partial structural output observation still records the names it actually
  // retained. Its output/behavior completeness is independent of this scan.
  const contractNames = new Set((contract?.tools || []).map(tool => tool.name));
  if (contractNames.size > toolCount) return false;
  if (definitions === undefined) return true;
  if (!definitions || typeof definitions !== 'object' || Array.isArray(definitions)) return false;
  const { status, namesComplete, tools } = definitions as Record<string, unknown>;
  if (!Array.isArray(tools) || tools.length > toolCount) return false;
  if (status === 'unavailable') return tools.length === 0 && namesComplete !== true;
  if (status !== 'complete' && status !== 'partial') return false;
  const claimsAllNames = status === 'complete' || namesComplete === true;
  if (claimsAllNames && tools.length !== toolCount) return false;
  const seen = new Set<string>();
  for (const tool of tools) {
    const name = tool && typeof tool === 'object' && 'name' in tool ? tool.name : undefined;
    if (typeof name !== 'string' || name.trim() === '') return false;
    // Redaction can collapse distinct names to the same placeholder in an
    // incomplete public snapshot. This alone is not a discovery contradiction.
    if (!claimsAllNames && name.includes('[REDACTED]')) continue;
    if (seen.has(name)) return false;
    seen.add(name);
  }
  if (claimsAllNames && [...contractNames].some(name => !seen.has(name))) return false;
  // Even when neither projection retained every name, their known names
  // cannot collectively represent more definitions than the scan counted.
  return new Set([...seen, ...contractNames]).size <= toolCount;
};

export const effectiveInputSchemaDescriptionCoverage = (
  analysis?: SchemaDescriptionCoverageEvidence
): InputSchemaDescriptionCoverageV1 | undefined => {
  const claimed = analysis?.inputSchemaDescriptionCoverage;
  if (!analysis || !claimed || claimed.version !== 1) return undefined;
  if (claimed.status !== 'complete') return claimed;
  const { metrics } = analysis;
  const findings = Object.values(analysis.findings).flat();
  const schemas = metrics.schemas;
  const malformedSchemas = schemas && typeof schemas === 'object' && 'malformedSchemaCount' in schemas
    ? schemas.malformedSchemaCount : undefined;
  const knownCompleteTools = analysis.version === TOOL_SURFACE_ANALYSIS_VERSION
    && Number.isSafeInteger(metrics.toolCount) && metrics.toolCount >= 0
    && metrics.toolListStatus === (metrics.toolCount === 0 ? 'empty' : 'present')
    && metrics.validToolCount === metrics.toolCount && metrics.malformedToolCount === 0
    && malformedSchemas === 0;
  const consistentFindings = findings.length === analysis.findingCount
    && new Set(findings.map(finding => finding.id)).size === findings.length;
  const incompleteScope = findings.some(finding => {
    if (finding.id === 'availability.malformed-tool-list' || finding.id === 'schema.malformed-definitions') return true;
    if (finding.id === 'analysis.incomplete-pagination') {
      return finding.omittedEvidenceCount !== 0 || !finding.evidence.length
        || finding.evidence.some(evidence => evidence.path !== '$.resources' && evidence.path !== '$.prompts');
    }
    if (finding.id === 'analysis.incomplete-budget') {
      return finding.omittedEvidenceCount !== 0 || !finding.evidence.length
        || finding.summary.includes('Input-schema description text was not fully scanned')
        || finding.evidence.some(evidence => !unrelatedBudgetEvidence(evidence));
    }
    return false;
  });
  return knownCompleteTools && retainedDefinitionNamesAgree(analysis.toolDefinitions, analysis.toolContractEvidence, metrics.toolCount)
    && consistentFindings && !incompleteScope
    ? claimed
    : { version: 1, status: 'partial' };
};

export const describeInputSchemaDescriptionCoverage = (coverage?: InputSchemaDescriptionCoverageV1): string => {
  switch (coverage?.status) {
    case 'complete': return 'Complete within the bounded inline scan; not a safety guarantee.';
    case 'partial': return 'Partial — some input-schema description coverage is incomplete or could not be established.';
    case 'unavailable': return 'Unavailable — no inspectable tool list.';
    default: return 'Not recorded — this report does not establish scan coverage.';
  }
};

export type ToolSurfaceFindingKind =
  | 'measurement'
  | 'quality-signal'
  | 'capability-signal'
  | 'review-signal';

export interface ToolSurfaceEvidenceV1 {
  tool: string;
  path: string;
  detail: string;
}

export interface ToolSurfaceFindingV1 {
  id: string;
  category: ToolSurfaceFindingCategory;
  severity: ToolSurfaceSeverity;
  kind: ToolSurfaceFindingKind;
  title: string;
  summary: string;
  evidence: ToolSurfaceEvidenceV1[];
  omittedEvidenceCount: number;
  remediation: string;
}

export interface ToolDescriptionMetricsV1 {
  describedToolCount: number;
  missingToolDescriptionCount: number;
  shortDescriptionCount: number;
  genericDescriptionCount: number;
  longDescriptionCount: number;
  totalCharacters: number;
  averageCharacters: number;
  minimumCharacters: number;
  maximumCharacters: number;
  qualityScore: number;
}

export interface ToolSchemaMetricsV1 {
  schemaNodeCount: number;
  propertyCount: number;
  requiredPropertyCount: number;
  optionalPropertyCount: number;
  requiredPropertyRatio: number;
  propertiesMissingDescriptions: number;
  unconstrainedStringCount: number;
  unconstrainedObjectCount: number;
  maximumDepth: number;
  maximumWidth: number;
  malformedSchemaCount: number;
}

export interface ToolAmbiguityMetricsV1 {
  duplicateNameGroupCount: number;
  overlappingNamePairCount: number;
  duplicateDescriptionGroupCount: number;
  overlappingDescriptionPairCount: number;
}

export interface ToolRiskSignalMetricsV1 {
  writeCapabilityToolCount: number;
  destructiveCapabilityToolCount: number;
  promptLikeDescriptionCount: number;
}

/** Server-level annotation coverage: how many analyzed tools declare each field. */
export interface ToolAnnotationMetricsV1 {
  /** Named tool definitions the annotation checks covered. */
  analyzedToolCount: number;
  annotatedToolCount: number;
  readOnlyHintCount: number;
  destructiveHintCount: number;
  idempotentHintCount: number;
  openWorldHintCount: number;
  annotationTitleCount: number;
  titleCount: number;
  /** Tools that declare readOnlyHint: true. */
  readOnlyToolCount: number;
  /** Tools that state their retry safety: readOnlyHint: true, idempotentHint: true, or both readOnlyHint and idempotentHint declared. */
  retryHintDeclaredCount: number;
  /** Tools with readOnlyHint: true or idempotentHint: true. */
  retryEligibleToolCount: number;
  hintMismatchToolCount: number;
}

export interface ToolSurfaceMetricsV1 {
  toolListStatus: 'present' | 'empty' | 'missing' | 'malformed';
  toolCount: number;
  validToolCount: number;
  malformedToolCount: number;
  resourceCount: number;
  promptCount: number;
  serializedDefinitionBytes: number;
  /** Equals `contextCost.estimatedTotal` when present; bytes / 4 in reports made before it. */
  estimatedContextTokens: number;
  descriptions: ToolDescriptionMetricsV1;
  schemas: ToolSchemaMetricsV1;
  ambiguity: ToolAmbiguityMetricsV1;
  riskSignals: ToolRiskSignalMetricsV1;
  /** Absent on analyses produced before annotation checks existed. */
  annotations?: ToolAnnotationMetricsV1;
}

export interface ToolSurfaceFingerprintV1 {
  algorithm: 'fnv1a-64-v1';
  value: string;
  canonicalBytes: number;
}

export interface ToolDefinitionSnapshotV1 {
  name: string;
  description?: string;
  inputSchema: unknown;
}

/**
 * A bounded copy of the contracts used for local semantic drift comparisons.
 * `partial` means at least one definition could not be retained losslessly, so
 * callers must report unknown instead of inferring removals from this list.
 */
export interface ToolDefinitionSnapshotSetV1 {
  status: 'complete' | 'partial' | 'unavailable';
  tools: ToolDefinitionSnapshotV1[];
}

/**
 * Presence of the presentation and safety metadata directories check: a
 * `title` (top-level or `annotations.title`), a non-empty description, and each
 * boolean hint exactly as declared. Hints the tool omitted stay absent.
 */
export interface ToolAnnotationRecordV1 {
  name: string;
  title: boolean;
  description: boolean;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

/** `partial` means at least one tool could not be recorded, so a missing tool proves nothing. */
export interface ToolAnnotationSummaryV1 {
  status: 'complete' | 'partial' | 'unavailable';
  tools: ToolAnnotationRecordV1[];
}

/** Exact, bounded structural evidence for the supported output schema subset.
 * This is not a raw JSON Schema or a promise of tool behavior. */
export type ContractJsonType = 'array' | 'boolean' | 'integer' | 'null' | 'number' | 'object' | 'string';

export interface OutputSchemaShapeV1 {
  type: ContractJsonType | ContractJsonType[];
  /** Records avoid putting untrusted property names in artifact object keys. */
  properties?: { name: string; schema: OutputSchemaShapeV1 }[];
  required?: string[];
  items?: OutputSchemaShapeV1;
  additionalProperties?: boolean;
}

export type OutputSchemaEvidenceV1 =
  | { status: 'observed'; schema: OutputSchemaShapeV1 }
  | { status: 'absent' | 'unknown' | 'truncated' };

export type ToolBehaviorEvidenceV1 =
  | { status: 'observed'; hints: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  } }
  | { status: 'unknown' };

export interface ToolContractRecordV1 {
  name: string;
  output: OutputSchemaEvidenceV1;
  behavior: ToolBehaviorEvidenceV1;
}

export interface ToolContractEvidenceV1 {
  version: 1;
  /** Complete means exact tool identities, all supported output schemas (or
   * known absence), and all four standard hints observed including omissions.
   * Partial/unavailable must not establish contract compatibility. */
  status: 'complete' | 'partial' | 'unavailable';
  tools: ToolContractRecordV1[];
}

export type ToolSurfaceFindingsBySeverityV1 = Record<
  ToolSurfaceSeverity,
  ToolSurfaceFindingV1[]
>;

export interface ToolSurfaceAnalysisV1 {
  version: ToolSurfaceAnalysisVersion;
  metrics: ToolSurfaceMetricsV1;
  fingerprint: ToolSurfaceFingerprintV1;
  toolDefinitions: ToolDefinitionSnapshotSetV1;
  /** Optional for existing reports that predate this specific review check. */
  inputSchemaDescriptionCoverage?: InputSchemaDescriptionCoverageV1;
  /** Absent in analyses recorded before annotation metadata was kept. */
  toolAnnotations?: ToolAnnotationSummaryV1;
  /** Optional v1 evidence; missing in earlier artifacts means unknown. */
  toolContractEvidence?: ToolContractEvidenceV1;
  /** Per-tool and per-parameter breakdown; absent from reports made before it existed. */
  contextCost?: ToolContextCostV1;
  findings: ToolSurfaceFindingsBySeverityV1;
  findingCount: number;
  interpretation: string;
}

export type ToolSurfaceDiscoveryCapability = 'tools' | 'resources' | 'prompts';

/**
 * The analyzer accepts a raw tools array, a tools/list-shaped result, or a
 * capability snapshot containing resources/prompts but no tools.
 */
export type ToolSurfaceAnalyzerInput =
  | readonly unknown[]
  | {
      tools?: unknown;
      resources?: unknown;
      prompts?: unknown;
      nextCursor?: string;
      incompleteDiscovery?: readonly ToolSurfaceDiscoveryCapability[];
    }
  | null
  | undefined;
