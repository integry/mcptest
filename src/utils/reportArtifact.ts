import { canonicalKey, isSensitiveQueryKey } from './urlUtils';
import { REDACTED_VALUE } from './redactionMarker';
import { z } from 'zod';
import packageJson from '../../package.json';
import type { CompatibilityMatrixV1 } from '../compatibility';
import {
  describeInputSchemaDescriptionCoverage, effectiveInputSchemaDescriptionCoverage,
  type ToolSurfaceAnalysisV1, type ToolContractEvidenceV1,
} from '../types/toolSurfaceAnalysis';
import { contextCostSummaryLines, isToolContextCost } from './toolTokenCost';
import { isToolContractEvidence, outputShapeAsSchema, reconcileToolContractEvidence, redactToolContractEvidence } from './toolContractEvidence';
import type { CapabilityInventoryV1 } from '../types/capabilityInventory';
import { validateCapabilityInventory } from './capabilityInventory';
import {
  getEvaluationMaxScore,
  hasLegacyIncompleteEvaluationEvidence,
  isLegacySkippedEvaluationSection,
  resolveEvaluationOutcome,
  type DetailItem,
  type EvaluationReport,
  type EvaluationSection,
} from './evaluation';
import type { OAuthTraceV1 } from './oauthTrace';
import type { ReleaseDecision } from './releaseReadiness';
import { VERSION_INFO } from './versionInfo';
import { getTrustedAuthorizationGuidanceForEndpoint } from './authorizationGuidanceLookup';
import { documentedEvidenceIdFor, isCanonicalReferenceUrl, referenceUrlFor, toolSurfaceReferenceId } from './referenceLinks';

export const REPORT_SCHEMA_VERSION = '2.0.0' as const;
export const REPORT_SCHEMA_URL = 'https://mcptest.io/schemas/report/v2.schema.json' as const;
export { REDACTED_VALUE } from './redactionMarker';

const SCORE_PERCENTAGE_TOLERANCE = 1e-9;
const MAX_REDACTION_PASSES = 8;
const MAX_URL_REDACTION_DEPTH = 4;
const MAX_URL_COMPONENT_DECODE_PASSES = 4;
const MAX_JSON_STRING_DECODE_PASSES = 4;

const JsonValueSchema: z.ZodType<unknown> = z.lazy(() => z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(JsonValueSchema),
  z.record(z.string(), JsonValueSchema),
]));

const StructuredJsonSchema = JsonValueSchema.refine((value) => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
), 'Expected a JSON object.');

const ReleaseDecisionSchema = z.object({
  status: z.enum(['ready', 'blocked', 'review', 'authorization-required', 'unknown']),
  answer: z.string().min(1),
  summary: z.string().min(1),
  priorities: z.array(z.object({
    id: z.string().min(1),
    severity: z.enum(['critical', 'high', 'medium', 'unknown']),
    title: z.string().min(1),
    detail: z.string(),
    remediation: z.string().min(1),
    source: z.enum(['Host compatibility', 'Tool surface', 'Evaluation']),
    referenceUrl: z.string().url().optional(),
  }).strict()),
}).strict();

const CompatibilityEvidenceArtifactSchema = z.object({
  schemaVersion: z.literal('1.0'),
  source: z.enum([
    'target-server',
    'authorization-server',
    'browser',
    'proxy',
    'configuration',
    'host-profile',
  ]),
  description: z.string(),
  location: z.string().optional(),
}).strict();

const CompatibilityRemediationArtifactSchema = z.object({
  schemaVersion: z.literal('1.0'),
  kind: z.enum([
    'server-change',
    'authorization-server-change',
    'client-configuration',
    'observation-needed',
  ]),
  action: z.string().min(1),
  documentationUrl: z.string().optional(),
}).strict();

const CompatibilityFindingArtifactSchema = z.object({
  schemaVersion: z.literal('1.0'),
  ruleId: z.string().min(1),
  scope: z.enum(['target-server', 'authorization-server', 'client-environment']),
  outcome: z.enum(['pass', 'caveat', 'fail', 'unknown']),
  severity: z.enum(['info', 'warning', 'error']),
  summary: z.string(),
  detail: z.string(),
  evidence: z.array(CompatibilityEvidenceArtifactSchema),
  remediation: CompatibilityRemediationArtifactSchema.optional(),
}).strict();

const CompatibilityArtifactSchema = z.object({
  schemaVersion: z.string().min(1),
  assessments: z.record(z.string(), z.object({
    schemaVersion: z.string().min(1),
    profileId: z.string().min(1),
    profileVersion: z.string().min(1),
    status: z.enum(['compatible', 'compatible-with-caveats', 'incompatible', 'unknown']),
    findings: z.array(CompatibilityFindingArtifactSchema),
  }).passthrough()),
}).passthrough();

const ToolSurfaceEvidenceArtifactSchema = z.object({
  tool: z.string(),
  path: z.string(),
  detail: z.string(),
}).strict();

const ToolSurfaceFindingArtifactSchema = z.object({
  id: z.string().min(1),
  category: z.enum([
    'availability',
    'context-cost',
    'ambiguity',
    'description-quality',
    'schema-quality',
    'capability-risk',
    'prompt-like-description',
    'annotations',
  ]),
  severity: z.enum(['critical', 'high', 'medium', 'low', 'info']),
  kind: z.enum(['measurement', 'quality-signal', 'capability-signal', 'review-signal']),
  title: z.string(),
  summary: z.string(),
  evidence: z.array(ToolSurfaceEvidenceArtifactSchema),
  omittedEvidenceCount: z.number().int().nonnegative(),
  remediation: z.string(),
}).strict();

// Optional and passthrough: reports made before the breakdown existed have
// none, and later versions may add fields without breaking older readers.
const ToolContextCostArtifactSchema = z.object({
  version: z.string().min(1),
  method: z.object({
    id: z.string().min(1),
    label: z.string().min(1),
    description: z.string(),
  }).passthrough(),
  estimatedTotal: z.number().nonnegative(),
  toolCount: z.number().int().nonnegative(),
  medianPerTool: z.number().nonnegative(),
  tools: z.array(z.object({
    name: z.string(),
    estimate: z.number().nonnegative(),
    share: z.number().nonnegative(),
    parts: z.record(z.string(), z.number().nonnegative()),
    parameters: z.array(z.object({
      name: z.string(),
      estimate: z.number().nonnegative(),
      required: z.boolean(),
    }).passthrough()),
    parameterCount: z.number().int().nonnegative(),
    omittedParameterCount: z.number().int().nonnegative(),
  }).passthrough()),
  omittedToolCount: z.number().int().nonnegative(),
  listingIncomplete: z.literal(true).optional(),
  findings: z.array(z.object({
    id: z.string().min(1),
    severity: z.enum(['high', 'medium', 'low', 'info']),
    title: z.string(),
    summary: z.string(),
    subject: z.string().optional(),
    remediation: z.string(),
  }).passthrough()),
}).passthrough();

const ToolSurfaceArtifactSchema = z.object({
  version: z.string().min(1),
  metrics: z.object({
    toolCount: z.number().nonnegative(),
    resourceCount: z.number().nonnegative(),
    promptCount: z.number().nonnegative(),
    estimatedContextTokens: z.number().nonnegative(),
  }).passthrough(),
  fingerprint: z.object({
    algorithm: z.string().min(1),
    value: z.string().min(1),
  }).passthrough(),
  inputSchemaDescriptionCoverage: z.object({
    version: z.literal(1),
    status: z.enum(['complete', 'partial', 'unavailable']),
  }).strict().optional(),
  toolDefinitions: z.object({
    status: z.enum(['complete', 'partial', 'unavailable']),
    namesComplete: z.boolean().optional(),
    tools: z.array(z.object({
      name: z.string().min(1),
      description: z.string().optional(),
      inputSchema: JsonValueSchema,
    }).strict()),
  }).strict().optional(),
  toolContractEvidence: z.custom<ToolContractEvidenceV1>(isToolContractEvidence, 'Invalid bounded tool contract evidence.').optional(),
  contextCost: ToolContextCostArtifactSchema.optional(),
  findings: z.object({
    critical: z.array(ToolSurfaceFindingArtifactSchema),
    high: z.array(ToolSurfaceFindingArtifactSchema),
    medium: z.array(ToolSurfaceFindingArtifactSchema),
    low: z.array(ToolSurfaceFindingArtifactSchema),
    info: z.array(ToolSurfaceFindingArtifactSchema),
  }).strict(),
  findingCount: z.number().nonnegative(),
  interpretation: z.string(),
}).passthrough().transform(surface => {
  // The optional observation is independently bounded/validated above. If it
  // disagrees with existing report evidence, withhold only its completeness,
  // just as the export/Worker redactors do. Older names-complete snapshots can
  // still prove a removal even when structural or input-schema evidence cannot.
  if (surface.toolContractEvidence?.status !== 'complete') return surface;
  return {
    ...surface,
    toolContractEvidence: reconcileToolContractEvidence(surface.toolContractEvidence, surface.metrics, surface.toolDefinitions),
  };
});

const CapabilityInventoryArgumentSchema = z.object({
  name: z.string().min(1).max(128),
  type: z.string().min(1).optional(),
  description: z.string().min(1).max(600).optional(),
  required: z.boolean(),
}).strict();

const CapabilityInventorySectionBaseSchema = z.object({
  status: z.enum(['complete', 'partial', 'unsupported', 'unavailable']),
  observedCount: z.number().int().nonnegative(),
  retainedCount: z.number().int().nonnegative(),
  omittedCount: z.number().int().nonnegative(),
  paginationComplete: z.boolean(),
});

const CapabilityInventoryResourceSchema = z.object({
  name: z.string().min(1).max(128),
  title: z.string().min(1).max(200).optional(),
  description: z.string().min(1).max(600).optional(),
  mimeType: z.string().min(1).max(128).optional(),
}).strict();

const CapabilityInventoryArtifactSchema: z.ZodType<CapabilityInventoryV1> = z.object({
  version: z.literal(1),
  observedAt: z.string().datetime({ offset: true }),
  provenance: z.object({
    testedEndpoint: z.string().url(),
    route: z.enum(['direct', 'authenticated-proxy']),
  }).strict(),
  authentication: z.enum(['authenticated', 'unauthenticated']),
  tools: CapabilityInventorySectionBaseSchema.extend({
    items: z.array(z.object({
      name: z.string().min(1).max(128),
      description: z.string().min(1).max(600).optional(),
      input: z.array(CapabilityInventoryArgumentSchema).optional(),
      outputSchema: z.boolean().optional(),
    }).strict()),
  }).strict(),
  resources: CapabilityInventorySectionBaseSchema.extend({
    items: z.array(CapabilityInventoryResourceSchema),
  }).strict(),
  resourceTemplates: CapabilityInventorySectionBaseSchema.extend({
    items: z.array(CapabilityInventoryResourceSchema),
  }).strict(),
  prompts: CapabilityInventorySectionBaseSchema.extend({
    items: z.array(z.object({
      name: z.string().min(1).max(128),
      description: z.string().min(1).max(600).optional(),
      arguments: z.array(CapabilityInventoryArgumentSchema).optional(),
    }).strict()),
  }).strict(),
}).strict().superRefine((inventory, context) => {
  for (const name of ['tools', 'resources', 'resourceTemplates', 'prompts'] as const) {
    const section = inventory[name];
    if (section.retainedCount !== section.items.length
        || section.observedCount !== section.retainedCount + section.omittedCount) {
      context.addIssue({
        code: 'custom',
        path: [name],
        message: 'Capability inventory counts must match retained items and omissions.',
      });
    }
    if ((section.status === 'complete' || section.status === 'unsupported')
        && !section.paginationComplete) {
      context.addIssue({
        code: 'custom',
        path: [name, 'paginationComplete'],
        message: 'Complete and unsupported discovery must have complete pagination.',
      });
    }
    if (section.status === 'unavailable' && section.paginationComplete) {
      context.addIssue({
        code: 'custom',
        path: [name, 'paginationComplete'],
        message: 'Unavailable discovery cannot have complete pagination.',
      });
    }
  }
});

const OAuthTraceArtifactSchema = z.object({
  version: z.number().int().positive(),
  traceId: z.string().min(1),
  targetFingerprint: z.string().min(1),
  targetUrl: z.string().min(1),
  startedAt: z.string().datetime({ offset: true }),
  events: z.array(z.object({
    sequence: z.number().int().positive(),
    type: z.enum([
      'target_challenge',
      'protected_resource_metadata',
      'authorization_server_metadata',
      'client_establishment',
      'cimd',
      'dynamic_client_registration',
      'pre_registered_client',
      'pkce',
      'authorization_redirect',
      'callback',
      'token_exchange',
      'refresh',
      'mcp_retry',
      'terminal_outcome',
    ]),
    outcome: z.enum([
      'started',
      'challenged',
      'succeeded',
      'failed',
      'cancelled',
      'required',
      'redirected',
      'skipped',
    ]),
    timestamp: z.string().datetime({ offset: true }),
    provenance: z.enum([
      'direct_target',
      'authenticated_proxy',
      'authorization_server',
      'browser_callback',
      'oauth_client',
    ]),
    route: z.enum(['direct', 'proxy', 'browser', 'client']),
    explanation: z.string(),
    request: z.object({
      method: z.string(),
      url: z.string(),
    }).strict().optional(),
    response: z.object({
      status: z.number().optional(),
      headers: z.record(z.string(), z.string()).optional(),
      metadata: z.record(z.string(), JsonValueSchema).optional(),
    }).strict().optional(),
    timing: z.object({
      startedAt: z.string().datetime({ offset: true }),
      durationMs: z.number().nonnegative().optional(),
    }).strict().optional(),
  }).strict()),
}).passthrough();

const SectionScoreSchema = z.object({
  earned: z.number().nonnegative().nullable(),
  maximum: z.number().nonnegative(),
}).strict();

const EvidenceSchema = z.object({
  message: z.string(),
  context: z.string().optional(),
  metadata: JsonValueSchema.optional(),
}).strict();

const ReportSectionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  status: z.enum(['evaluated', 'partial', 'failed', 'skipped', 'prerequisite']),
  score: SectionScoreSchema,
  evidence: z.array(EvidenceSchema),
}).strict();

const AuthorizationSetupArtifactSchema = z.object({
  version: z.literal(1),
  catalogId: z.string().min(1),
  status: z.enum([
    'no-registration-needed',
    'register-app-first',
    'operator-setup-required',
    'provider-approval-required',
    'alternative-credential',
    'unknown',
  ]),
  statusLabel: z.string().min(1),
  summary: z.string().min(1),
  responsibleParty: z.enum([
    'automatic',
    'user',
    'mcptest-operator',
    'provider-approval',
  ]).optional(),
  reviewedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  steps: z.array(z.string().min(1).max(300)).max(12),
  callbacks: z.array(z.string().min(1).max(500)).max(16),
  settings: z.array(z.object({
    label: z.string().min(1).max(80),
    value: z.string().min(1).max(300),
    required: z.boolean(),
  }).strict()).max(12),
  documentationUrl: z.string().url().optional(),
  registrationUrl: z.string().url().optional(),
  alternativeAuthType: z.enum(['bearer-token', 'api-token', 'api-key']).optional(),
  alternativeHeaderName: z.string().min(1).max(128).optional(),
  alternativeHeaderTemplate: z.string().min(1).max(256)
    .regex(/^[\x20-\x7e]*<[A-Z][A-Z0-9_]{1,63}>[\x20-\x7e]*$/)
    .optional(),
  provenance: z.literal('current-catalog-guidance'),
}).strict();

const PublicReportObjectSchema = z.object({
  $schema: z.literal(REPORT_SCHEMA_URL),
  artifactType: z.literal('mcptest.report'),
  schemaVersion: z.literal(REPORT_SCHEMA_VERSION),
  generatedAt: z.string().datetime({ offset: true }),
  generator: z.object({
    name: z.literal('mcptest'),
    version: z.string().min(1).optional(),
    commit: z.string().min(1).optional(),
  }).strict(),
  target: z.object({
    testedEndpoint: z.string().min(1),
    authenticationEndpoint: z.string().min(1).optional(),
    negotiatedEndpoint: z.string().min(1).optional(),
  }).strict(),
  provenance: z.object({
    route: z.enum(['direct', 'authenticated-proxy', 'unknown']),
    proxyUsed: z.boolean().nullable(),
    attempts: z.array(z.object({
      route: z.enum(['direct', 'authenticated-proxy']),
      result: z.literal('failed'),
    }).strict()).min(1).optional(),
  }).strict(),
  outcome: z.object({
    status: z.enum(['scored', 'authorization-required', 'partial', 'failed']),
    summary: z.string().min(1),
    authorizationPrerequisite: z.object({
      required: z.literal(true),
      state: z.enum(['authorization-required', 'proxy-authentication-required']),
      message: z.string().min(1),
    }).strict().optional(),
  }).strict(),
  score: z.object({
    earned: z.number().nonnegative(),
    maximum: z.number().positive(),
    percentage: z.number().min(0).max(100),
  }).strict().nullable(),
  protocol: z.object({
    era: z.string().min(1),
    version: z.string().min(1).optional(),
  }).strict().optional(),
  transport: z.object({
    type: z.string().min(1),
  }).strict().optional(),
  timings: z.object({
    negotiationMs: z.number().nonnegative().optional(),
    connectionSetupMs: z.number().nonnegative().optional(),
    checks: z.array(z.object({
      name: z.string().min(1),
      durationMs: z.number().nonnegative(),
    }).strict()),
  }).strict().optional(),
  releaseDecision: ReleaseDecisionSchema.optional(),
  compatibility: CompatibilityArtifactSchema.optional(),
  toolSurfaceAnalysis: ToolSurfaceArtifactSchema.optional(),
  capabilityInventory: CapabilityInventoryArtifactSchema.optional(),
  oauthTrace: OAuthTraceArtifactSchema.optional(),
  authorizationSetup: AuthorizationSetupArtifactSchema.optional(),
  sections: z.array(ReportSectionSchema),
}).strict();

export const PublicReportSchema = PublicReportObjectSchema.superRefine((report, context) => {
  if (report.capabilityInventory) {
    try {
      validateCapabilityInventory(report.capabilityInventory);
    } catch (error) {
      context.addIssue({
        code: 'custom',
        path: ['capabilityInventory'],
        message: error instanceof Error ? error.message : 'Capability inventory is not public-safe.',
      });
    }
  }
  const isScored = report.outcome.status === 'scored';
  if (isScored && report.score === null) {
    context.addIssue({
      code: 'custom',
      path: ['score'],
      message: 'A scored report must include an overall score.',
    });
  }
  if (!isScored && report.score !== null) {
    context.addIssue({
      code: 'custom',
      path: ['score'],
      message: 'Authorization-required, partial, and failed reports must not include an overall score.',
    });
  }
  if (report.outcome.status === 'authorization-required'
      && !report.outcome.authorizationPrerequisite) {
    context.addIssue({
      code: 'custom',
      path: ['outcome', 'authorizationPrerequisite'],
      message: 'An authorization-required report must describe its prerequisite.',
    });
  }
  if (report.outcome.status !== 'authorization-required'
      && report.outcome.authorizationPrerequisite) {
    context.addIssue({
      code: 'custom',
      path: ['outcome', 'authorizationPrerequisite'],
      message: 'Only an authorization-required report may describe an authorization prerequisite.',
    });
  }
  const expectedProxyUsed = report.provenance.route === 'direct'
    ? false
    : report.provenance.route === 'authenticated-proxy'
      ? true
      : null;
  if (report.provenance.proxyUsed !== expectedProxyUsed) {
    context.addIssue({
      code: 'custom',
      path: ['provenance', 'proxyUsed'],
      message: `proxyUsed must be ${String(expectedProxyUsed)} when route is ${report.provenance.route}.`,
    });
  }
  if (report.score && report.score.earned > report.score.maximum) {
    context.addIssue({
      code: 'custom',
      path: ['score', 'earned'],
      message: 'The earned score cannot exceed the maximum score.',
    });
  }
  if (report.score) {
    const expectedPercentage = report.score.earned / report.score.maximum * 100;
    if (Math.abs(report.score.percentage - expectedPercentage) > SCORE_PERCENTAGE_TOLERANCE) {
      context.addIssue({
        code: 'custom',
        path: ['score', 'percentage'],
        message: 'The percentage must equal earned / maximum * 100.',
      });
    }
  }
  if (isScored && report.score) {
    const sectionEarnedTotal = report.sections.reduce(
      (total, section) => total + (section.score.earned ?? 0),
      0
    );
    const sectionMaximumTotal = report.sections.reduce(
      (total, section) => total + section.score.maximum,
      0
    );
    if (Math.abs(report.score.earned - sectionEarnedTotal) > SCORE_PERCENTAGE_TOLERANCE) {
      context.addIssue({
        code: 'custom',
        path: ['score', 'earned'],
        message: 'The overall earned score must equal the sum of the section earned scores.',
      });
    }
    if (Math.abs(report.score.maximum - sectionMaximumTotal) > SCORE_PERCENTAGE_TOLERANCE) {
      context.addIssue({
        code: 'custom',
        path: ['score', 'maximum'],
        message: 'The overall maximum score must equal the sum of the section maximum scores.',
      });
    }
  }
  if (isScored) {
    for (const [index, section] of report.sections.entries()) {
      if (section.status !== 'evaluated' || section.score.earned === null) {
        context.addIssue({
          code: 'custom',
          path: ['sections', index],
          message: 'Every section in a scored report must be evaluated with an earned score.',
        });
      }
    }
  }
  for (const [index, section] of report.sections.entries()) {
    if (section.status === 'evaluated' && section.score.earned === null) {
      context.addIssue({
        code: 'custom',
        path: ['sections', index, 'score', 'earned'],
        message: 'An evaluated section must include an earned score.',
      });
    }
    if ((section.status === 'skipped' || section.status === 'failed' || section.status === 'prerequisite')
        && section.score.earned !== null) {
      context.addIssue({
        code: 'custom',
        path: ['sections', index, 'score', 'earned'],
        message: `A ${section.status} section must not include an earned score.`,
      });
    }
    if (section.score.earned !== null && section.score.earned > section.score.maximum) {
      context.addIssue({
        code: 'custom',
        path: ['sections', index, 'score', 'earned'],
        message: 'The earned section score cannot exceed its maximum score.',
      });
    }
  }
});

export type PublicReport = z.infer<typeof PublicReportSchema>;
export type PublicReportOutcome = PublicReport['outcome']['status'];

export interface CreatePublicReportOptions {
  /** Required for reproducible artifacts. Defaults to the current time. */
  generatedAt?: string | Date;
  toolVersion?: string;
  toolCommit?: string;
  releaseDecision?: ReleaseDecision;
  compatibilityMatrix?: CompatibilityMatrixV1;
  toolSurfaceAnalysis?: ToolSurfaceAnalysisV1;
  oauthTrace?: OAuthTraceV1;
}

const balancedAssignmentValueEnd = (value: string, start: number): number | undefined => {
  const opening = value[start];
  if (opening !== '{' && opening !== '[') return undefined;

  const stack = [opening];
  let quote: '"' | "'" | undefined;

  for (let index = start + 1; index < value.length; index += 1) {
    const character = value[index];
    if (quote) {
      if (character === '\\') {
        index += 1;
      } else if (character === quote) {
        quote = undefined;
      }
      continue;
    }

    if (character === '"' || character === "'") {
      quote = character;
    } else if (character === '{' || character === '[') {
      stack.push(character);
    } else if (character === '}' || character === ']') {
      const expectedOpening = character === '}' ? '{' : '[';
      if (stack[stack.length - 1] !== expectedOpening) return undefined;
      stack.pop();
      if (stack.length === 0) return index + 1;
    }
  }

  return undefined;
};

const surroundingQuoteAt = (value: string, end: number): '"' | "'" | undefined => {
  let quote: '"' | "'" | undefined;
  const lineStart = Math.max(value.lastIndexOf('\n', end - 1), value.lastIndexOf('\r', end - 1)) + 1;

  for (let index = lineStart; index < end; index += 1) {
    const character = value[index];
    if (quote) {
      if (character === '\\') index += 1;
      else if (character === quote) quote = undefined;
    } else if (character === '"' || character === "'") {
      quote = character;
    }
  }

  return quote;
};

const redactSensitiveAssignments = (value: string): string => {
  const matches: Array<{ start: number; end: number; replacement: string }> = [];
  const keyPart = String.raw`[A-Za-z](?:[A-Za-z0-9_+.-]|%[A-Fa-f0-9]{2})*`;
  const compoundKey = `${keyPart}(?:\\s+${keyPart}){0,2}`;
  const assignmentStart = new RegExp(
    `(?:(['"])(` + compoundKey + `)\\1|\\b(` + compoundKey + `)\\b)\\s*([:=])\\s*`,
    'g'
  );
  const nextAssignment = new RegExp(
    `([,;&]|\\s+)(?:(['"])(` + compoundKey + `)\\2|\\b(` + compoundKey + `)\\b)\\s*[:=]\\s*`,
    'g'
  );
  let match: RegExpExecArray | null;

  while ((match = assignmentStart.exec(value)) !== null) {
    const keyQuote = match[1];
    const key = match[2] || match[3];
    if (!isSensitiveQueryKey(key)) continue;

    const assignmentStartIndex = match.index;
    const valueStart = assignmentStartIndex + match[0].length;
    let valueEnd = valueStart;
    const quote = value[valueStart];
    const surroundingQuote = surroundingQuoteAt(value, assignmentStartIndex);
    const canonical = canonicalKey(key);
    const consumesEntireLine = !keyQuote && (
      ['authorization', 'proxyauthorization', 'xmcpauthorization'].includes(canonical)
      || ['cookie', 'setcookie', 'cookies'].includes(canonical)
    );
    let replacement = `${match[0]}${REDACTED_VALUE}`;

    if (consumesEntireLine) {
      while (valueEnd < value.length && !/[\r\n]/.test(value[valueEnd])) valueEnd += 1;
    } else if (quote === '"' || quote === "'") {
      valueEnd += 1;
      while (valueEnd < value.length) {
        if (value[valueEnd] === '\\') {
          valueEnd = Math.min(valueEnd + 2, value.length);
        } else if (value[valueEnd] === quote) {
          valueEnd += 1;
          break;
        } else {
          valueEnd += 1;
        }
      }
      replacement = keyQuote
        ? `${match[0]}${quote}${REDACTED_VALUE}${quote}`
        : `${match[0]}${REDACTED_VALUE}`;
    } else if (quote === '{' || quote === '[') {
      valueEnd = balancedAssignmentValueEnd(value, valueStart) ?? valueStart;
      if (valueEnd === valueStart) {
        while (valueEnd < value.length && !/[\r\n]/.test(value[valueEnd])) valueEnd += 1;
      }
      if (keyQuote) replacement = `${match[0]}${keyQuote}${REDACTED_VALUE}${keyQuote}`;
    } else {
      while (valueEnd < value.length && !/[\r\n]/.test(value[valueEnd])) {
        const character = value[valueEnd];
        if (character === '\\') valueEnd = Math.min(valueEnd + 1, value.length);
        else if (character === surroundingQuote) break;
        valueEnd += 1;
      }

      nextAssignment.lastIndex = valueStart;
      let boundary: RegExpExecArray | null;
      while ((boundary = nextAssignment.exec(value)) !== null && boundary.index < valueEnd) {
        const delimiter = boundary[1];
        const nextKey = boundary[3] || boundary[4];
        if (/[,;&]/.test(delimiter) || isSensitiveQueryKey(nextKey)) {
          valueEnd = boundary.index;
          break;
        }
      }
    }
    if (!matches.some((assignment) => (
      assignment.start <= assignmentStartIndex && assignment.end >= valueEnd
    ))) {
      matches.push({ start: assignmentStartIndex, end: valueEnd, replacement });
    }
  }

  return matches.reduceRight((redacted, assignment) => (
    `${redacted.slice(0, assignment.start)}${assignment.replacement}${redacted.slice(assignment.end)}`
  ), value);
};

const redactEncodedUrlComponent = (
  value: string,
  depth: number,
  failClosedOnInvalidEncoding = false
): string => {
  let decoded = value;
  let decodedLayers = 0;

  for (let pass = 0; pass <= MAX_URL_COMPONENT_DECODE_PASSES; pass += 1) {
    const redacted = redactReportStringAtDepth(decoded, depth);
    if (redacted !== decoded) {
      let reencoded = redacted;
      for (let layer = 0; layer < decodedLayers; layer += 1) {
        reencoded = encodeURIComponent(reencoded);
      }
      return reencoded;
    }

    try {
      if (/^https?:$/.test(new URL(decoded).protocol)) return value;
    } catch {
      // Continue decoding non-URL component values.
    }

    let next: string;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      return failClosedOnInvalidEncoding ? REDACTED_VALUE : value;
    }
    if (next === decoded) return value;
    if (pass === MAX_URL_COMPONENT_DECODE_PASSES) return REDACTED_VALUE;
    decoded = next;
    decodedLayers += 1;
  }

  return REDACTED_VALUE;
};

const redactUrl = (value: string, depth = 0): string => {
  if (depth >= MAX_URL_REDACTION_DEPTH) return REDACTED_VALUE;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return value;
  }

  if (!/^https?:$/.test(url.protocol)) return value;
  if (url.username) url.username = REDACTED_VALUE;
  if (url.password) url.password = REDACTED_VALUE;
  url.pathname = url.pathname
    .split('/')
    .map((component) => redactEncodedUrlComponent(component, depth + 1, true))
    .join('/');
  const redactedSearchParams = new URLSearchParams();
  for (const [key, queryValue] of [...url.searchParams.entries()]) {
    if (isSensitiveQueryKey(key)) {
      redactedSearchParams.append(key, REDACTED_VALUE);
    } else {
      const redactedQueryValue = redactEncodedUrlComponent(queryValue, depth + 1);
      redactedSearchParams.append(key, redactedQueryValue);
    }
  }
  url.search = redactedSearchParams.toString();
  if (url.hash) url.hash = `#${REDACTED_VALUE}`;
  return url.toString();
};

const redactUrlsInText = (value: string, depth: number): string => value.replace(
  /https?:\/\/[^\s<>]+/gi,
  (candidate) => {
    const trailing = candidate.match(/["'),.;!?]+$/)?.[0] || '';
    const url = trailing ? candidate.slice(0, -trailing.length) : candidate;
    return `${redactUrl(url, depth)}${trailing}`;
  }
);

const redactStandaloneJwtValues = (value: string): string => value.replace(
  /(^|[^A-Za-z0-9_-])(eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)(?=$|[^A-Za-z0-9_-])/g,
  `$1${REDACTED_VALUE}`
);

const redactJsonShapedString = (value: string): string => {
  const trimmed = value.trim();
  let candidate = trimmed;
  const encodings: Array<'literal' | 'content'> = [];
  let isStructured = false;

  for (let pass = 0; pass <= MAX_JSON_STRING_DECODE_PASSES; pass += 1) {
    const isObjectOrArray = (candidate.startsWith('{') && candidate.endsWith('}'))
      || (candidate.startsWith('[') && candidate.endsWith(']'));
    if (!isObjectOrArray && !candidate.startsWith('"')) return value;
    isStructured ||= isObjectOrArray;

    let parsed: unknown;
    try {
      parsed = JSON.parse(candidate) as unknown;
    } catch {
      if (!isObjectOrArray) return value;
      if (pass === MAX_JSON_STRING_DECODE_PASSES) return REDACTED_VALUE;
      try {
        parsed = JSON.parse(`"${candidate}"`) as unknown;
      } catch {
        return value;
      }
      if (parsed === candidate) return value;
      encodings.push('content');
    }

    if (typeof parsed === 'string') {
      const decoded = parsed.trim();
      const decodedIsStructured = (decoded.startsWith('{') && decoded.endsWith('}'))
        || (decoded.startsWith('[') && decoded.endsWith(']'));
      if (!decodedIsStructured && !decoded.startsWith('"')) return value;
      if (pass === MAX_JSON_STRING_DECODE_PASSES) {
        return isStructured || decodedIsStructured ? REDACTED_VALUE : value;
      }
      candidate = decoded;
      if (encodings.length === 0 || encodings[encodings.length - 1] !== 'content') {
        encodings.push('literal');
      }
      isStructured ||= decodedIsStructured;
      continue;
    }

    if (!parsed || typeof parsed !== 'object') return value;
    const redacted = redactReportValueAtPath(parsed, undefined, []);
    let serialized = JSON.stringify(redacted);
    if (serialized === JSON.stringify(parsed)) return value;
    for (const encoding of [...encodings].reverse()) {
      const encoded = JSON.stringify(serialized);
      serialized = encoding === 'literal' ? encoded : encoded.slice(1, -1);
    }
    const start = value.indexOf(trimmed);
    return `${value.slice(0, start)}${serialized}${value.slice(start + trimmed.length)}`;
  }

  return isStructured ? REDACTED_VALUE : value;
};

const redactJsonEncodedStringLiterals = (value: string): string => value.replace(
  /"(?:\\["\\/bfnrt]|\\u[A-Fa-f0-9]{4}|[^"\\\u0000-\u001f])*"/g,
  (literal) => {
    let decoded: unknown;
    try {
      decoded = JSON.parse(literal) as unknown;
    } catch {
      return literal;
    }
    if (typeof decoded !== 'string') return literal;
    const redacted = redactJsonShapedString(decoded);
    return redacted === decoded ? literal : JSON.stringify(redacted);
  }
);

const redactEmbeddedJsonFragments = (value: string): string => {
  const matches: Array<{ start: number; end: number; replacement: string }> = [];

  for (let start = 0; start < value.length; start += 1) {
    const opening = value[start];
    const closing = opening === '{' ? '}' : opening === '[' ? ']' : undefined;
    if (!closing) continue;

    for (let end = start + 1; end < value.length; end += 1) {
      if (value[end] !== closing) continue;
      const fragment = value.slice(start, end + 1);
      const redacted = redactJsonShapedString(fragment);
      if (redacted === fragment) continue;
      matches.push({ start, end: end + 1, replacement: redacted });
      start = end;
      break;
    }
  }

  return matches.reduceRight((redacted, match) => (
    `${redacted.slice(0, match.start)}${match.replacement}${redacted.slice(match.end)}`
  ), value);
};

const redactReportStringAtDepth = (value: string, urlDepth: number): string => {
  let redacted = redactEmbeddedJsonFragments(
    redactJsonEncodedStringLiterals(redactJsonShapedString(value))
  );
  for (let pass = 0; pass < MAX_REDACTION_PASSES; pass += 1) {
    const redactedAssignments = redactSensitiveAssignments(redacted)
      .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${REDACTED_VALUE}`);
    const redactedCredentials = redactStandaloneJwtValues(redactedAssignments);
    const next = redactUrlsInText(redactedCredentials, urlDepth);
    if (next === redacted) break;
    redacted = next;
  }
  return redacted;
};

export const redactReportString = (value: string): string => redactReportStringAtDepth(value, 0);

const isAuthorizationPrerequisiteSchemaField = (path: readonly string[]): boolean => (
  (path.length === 2
    && path[0] === 'outcome'
    && path[1] === 'authorizationPrerequisite')
  || (path.length === 3
    && path[0] === 'outcome'
    && path[1] === 'authorizationPrerequisite'
    && path[2] === 'state')
);

const isAuthorizationSetupSchemaField = (path: readonly string[]): boolean => (
  path.length > 0 && path[0] === 'authorizationSetup'
);

const isAuthorizationSetupHeaderTemplateField = (path: readonly string[]): boolean => (
  path.length === 2
    && path[0] === 'authorizationSetup'
    && path[1] === 'alternativeHeaderTemplate'
);

const isCapabilityInventoryAuthenticationField = (path: readonly string[]): boolean => (
  path.length === 2 && path[0] === 'capabilityInventory' && path[1] === 'authentication'
);

const isJsonRpcErrorCode = (
  value: unknown,
  key: string,
  path: readonly string[]
): boolean => (
  canonicalKey(key) === 'code'
  && canonicalKey(path[path.length - 2] || '') === 'error'
  && typeof value === 'number'
  && Number.isInteger(value)
);

const isToolInputSchemaPropertyDeclaration = (
  key: string,
  path: readonly string[]
): boolean => {
  const propertyIndex = path.length - 2;
  return propertyIndex >= 0
    && path[propertyIndex] === 'properties'
    && path[path.length - 1] === key
    && path.includes('toolDefinitions')
    && path.includes('inputSchema');
};

// Stored schemas use a closed keyword vocabulary. Arbitrary keywords are omitted,
// and keywords whose values may contain free-form data are retained only as a
// redaction marker. Property and definition names remain as structural map keys.
const TOOL_INPUT_SCHEMA_REDACTED_VALUE_KEYS = new Set([
  '$anchor',
  '$comment',
  '$dynamicAnchor',
  '$dynamicRef',
  '$id',
  '$recursiveRef',
  '$ref',
  '$schema',
  '$vocabulary',
  'const',
  'contentEncoding',
  'contentMediaType',
  'default',
  'description',
  'enum',
  'examples',
  'exclusiveMaximum',
  'exclusiveMinimum',
  'format',
  'maximum',
  'minimum',
  'multipleOf',
  'pattern',
  'title',
]);

const TOOL_INPUT_SCHEMA_MAP_KEYS = new Set([
  '$defs',
  'definitions',
  'dependentSchemas',
  'patternProperties',
  'properties',
]);

const TOOL_INPUT_SCHEMA_SINGLE_SCHEMA_KEYS = new Set([
  'additionalItems',
  'additionalProperties',
  'contains',
  'contentSchema',
  'else',
  'if',
  'items',
  'not',
  'propertyNames',
  'then',
  'unevaluatedItems',
  'unevaluatedProperties',
]);

const TOOL_INPUT_SCHEMA_ARRAY_SCHEMA_KEYS = new Set([
  'allOf',
  'anyOf',
  'oneOf',
  'prefixItems',
]);

const TOOL_INPUT_SCHEMA_NONNEGATIVE_INTEGER_KEYS = new Set([
  'maxContains',
  'maxItems',
  'maxLength',
  'maxProperties',
  'minContains',
  'minItems',
  'minLength',
  'minProperties',
]);

const TOOL_INPUT_SCHEMA_BOOLEAN_KEYS = new Set([
  '$recursiveAnchor',
  'deprecated',
  'readOnly',
  'uniqueItems',
  'writeOnly',
]);

const TOOL_INPUT_SCHEMA_TYPES = new Set([
  'array',
  'boolean',
  'integer',
  'null',
  'number',
  'object',
  'string',
]);

const isSchemaObject = (value: unknown): value is Record<string, unknown> => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

const sanitizeStoredSchemaValue = (value: unknown): unknown => (
  typeof value === 'boolean' || isSchemaObject(value)
    ? sanitizeStoredInputSchema(value)
    : REDACTED_VALUE
);

const isUniqueStringArray = (value: unknown): value is string[] => (
  Array.isArray(value)
  && value.every((item) => typeof item === 'string')
  && new Set(value).size === value.length
);

const isValidSchemaType = (value: unknown): boolean => (
  typeof value === 'string'
    ? TOOL_INPUT_SCHEMA_TYPES.has(value)
    : Array.isArray(value)
      && value.length > 0
      && isUniqueStringArray(value)
      && value.every((type) => TOOL_INPUT_SCHEMA_TYPES.has(type))
);

const sanitizeStoredInputSchema = (value: unknown): unknown => {
  if (typeof value === 'boolean') return value;
  if (!isSchemaObject(value)) return REDACTED_VALUE;

  const sanitized: Record<string, unknown> = {};
  for (const [keyword, keywordValue] of Object.entries(value)) {
    if (TOOL_INPUT_SCHEMA_REDACTED_VALUE_KEYS.has(keyword)) {
      sanitized[keyword] = REDACTED_VALUE;
      continue;
    }
    if (TOOL_INPUT_SCHEMA_MAP_KEYS.has(keyword)) {
      if (!isSchemaObject(keywordValue)) {
        sanitized[keyword] = REDACTED_VALUE;
        continue;
      }
      sanitized[keyword] = Object.fromEntries(Object.entries(keywordValue).map(
        ([name, childSchema]) => [name, sanitizeStoredSchemaValue(childSchema)]
      ));
      continue;
    }
    if (TOOL_INPUT_SCHEMA_SINGLE_SCHEMA_KEYS.has(keyword)) {
      sanitized[keyword] = sanitizeStoredSchemaValue(keywordValue);
      continue;
    }
    if (TOOL_INPUT_SCHEMA_ARRAY_SCHEMA_KEYS.has(keyword)) {
      sanitized[keyword] = Array.isArray(keywordValue) && keywordValue.length > 0
        ? keywordValue.map(sanitizeStoredSchemaValue)
        : REDACTED_VALUE;
      continue;
    }
    if (keyword === 'required') {
      sanitized[keyword] = isUniqueStringArray(keywordValue)
        ? keywordValue
        : REDACTED_VALUE;
      continue;
    }
    if (keyword === 'dependentRequired') {
      sanitized[keyword] = isSchemaObject(keywordValue)
        ? Object.fromEntries(Object.entries(keywordValue).map(([name, dependency]) => [
          name,
          isUniqueStringArray(dependency) ? dependency : REDACTED_VALUE,
        ]))
        : REDACTED_VALUE;
      continue;
    }
    if (keyword === 'dependencies') {
      if (!isSchemaObject(keywordValue)) {
        sanitized[keyword] = REDACTED_VALUE;
        continue;
      }
      sanitized[keyword] = Object.fromEntries(Object.entries(keywordValue).map(
        ([name, dependency]) => [
          name,
          isUniqueStringArray(dependency)
            ? dependency
            : typeof dependency === 'boolean' || isSchemaObject(dependency)
              ? sanitizeStoredInputSchema(dependency)
              : REDACTED_VALUE,
        ]
      ));
      continue;
    }
    if (keyword === 'type') {
      sanitized[keyword] = isValidSchemaType(keywordValue)
        ? keywordValue
        : REDACTED_VALUE;
      continue;
    }
    if (TOOL_INPUT_SCHEMA_NONNEGATIVE_INTEGER_KEYS.has(keyword)) {
      sanitized[keyword] = typeof keywordValue === 'number'
        && Number.isInteger(keywordValue)
        && keywordValue >= 0
        ? keywordValue
        : REDACTED_VALUE;
      continue;
    }
    if (TOOL_INPUT_SCHEMA_BOOLEAN_KEYS.has(keyword)) {
      sanitized[keyword] = typeof keywordValue === 'boolean'
        ? keywordValue
        : REDACTED_VALUE;
    }
  }
  return sanitized;
};

const isToolInputSchemaRedactedValue = (
  key: string,
  path: readonly string[]
): boolean => (
  TOOL_INPUT_SCHEMA_REDACTED_VALUE_KEYS.has(key)
  && path.includes('toolDefinitions')
  && path.includes('inputSchema')
);

const sameReportValue = (left: unknown, right: unknown): boolean => {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left)
      && Array.isArray(right)
      && left.length === right.length
      && left.every((item, index) => sameReportValue(item, right[index]));
  }
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord);
  const rightKeys = Object.keys(rightRecord);
  return leftKeys.length === rightKeys.length
    && leftKeys.every((childKey) => (
      Object.prototype.hasOwnProperty.call(rightRecord, childKey)
      && sameReportValue(leftRecord[childKey], rightRecord[childKey])
    ));
};

const retainedToolNamesAreComplete = (
  original: Record<string, unknown>,
  redacted: Record<string, unknown>
): boolean => {
  if (original.status !== 'complete' && original.namesComplete !== true) return false;
  if (!Array.isArray(original.tools) || !Array.isArray(redacted.tools)) return false;
  return original.tools.length === redacted.tools.length
    && original.tools.every((tool, index) => {
      const redactedTool = redacted.tools[index];
      return isSchemaObject(tool)
        && isSchemaObject(redactedTool)
        && typeof tool.name === 'string'
        && tool.name === redactedTool.name;
    });
};

const stableReportValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stableReportValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([childKey, childValue]) => [childKey, stableReportValue(childValue)]));
  }
  return value;
};

const redactedContractFingerprint = (value: unknown): { value: string; canonicalBytes: number } => {
  const canonical = JSON.stringify(stableReportValue(value));
  const bytes = new TextEncoder().encode(canonical);
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = (hash * prime) & mask;
  }
  return {
    value: hash.toString(16).padStart(16, '0'),
    canonicalBytes: bytes.length,
  };
};

const localSchemaReferencePath = (reference: string): string[] | undefined => {
  if (reference === '#') return [];
  if (!reference.startsWith('#/')) return undefined;
  try {
    return decodeURIComponent(reference.slice(2))
      .split('/')
      .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'));
  } catch {
    return undefined;
  }
};

const localSchemaAnchorName = (reference: string): string | undefined => {
  if (!reference.startsWith('#') || reference === '#' || reference.startsWith('#/')) {
    return undefined;
  }
  try {
    return decodeURIComponent(reference.slice(1));
  } catch {
    return undefined;
  }
};

const localSchemaAnchorPaths = (
  root: unknown,
  anchorName: string,
  path: readonly string[] = [],
  seen: Set<unknown> = new Set()
): string[][] => {
  if (!root || typeof root !== 'object' || seen.has(root)) return [];
  seen.add(root);
  if (Array.isArray(root)) {
    return root.flatMap((item, index) => localSchemaAnchorPaths(
      item,
      anchorName,
      [...path, String(index)],
      seen
    ));
  }
  const record = root as Record<string, unknown>;
  const paths = record.$anchor === anchorName || record.$dynamicAnchor === anchorName
    ? [[...path]]
    : [];
  return Object.entries(record).reduce<string[][]>((matches, [childKey, childValue]) => [
    ...matches,
    ...localSchemaAnchorPaths(childValue, anchorName, [...path, childKey], seen),
  ], paths);
};

const localSchemaReferencePaths = (root: unknown, reference: string): string[][] => {
  const pointerPath = localSchemaReferencePath(reference);
  if (pointerPath) return [pointerPath];
  const anchorName = localSchemaAnchorName(reference);
  return anchorName === undefined ? [] : localSchemaAnchorPaths(root, anchorName);
};

const schemaValueAtPath = (
  root: unknown,
  path: readonly string[]
): { found: boolean; value?: unknown } => {
  let current = root;
  for (const segment of path) {
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(segment) || Number(segment) >= current.length) return { found: false };
      current = current[Number(segment)];
      continue;
    }
    if (!current || typeof current !== 'object' || !Object.prototype.hasOwnProperty.call(current, segment)) {
      return { found: false };
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return { found: true, value: current };
};

const schemaPathCrossesScopedIdentifier = (
  root: unknown,
  path: readonly string[]
): boolean => path.some((_, index) => {
  const candidate = schemaValueAtPath(root, path.slice(0, index + 1));
  return candidate.found
    && Boolean(candidate.value)
    && typeof candidate.value === 'object'
    && !Array.isArray(candidate.value)
    && Object.prototype.hasOwnProperty.call(candidate.value, '$id');
});

const collectLocalSchemaReferences = (
  value: unknown,
  references: Set<string>,
  seen: Set<unknown>,
  state: { unsafe: boolean },
  hasScopedIdentifier = false
): void => {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((item) => collectLocalSchemaReferences(
      item,
      references,
      seen,
      state,
      hasScopedIdentifier
    ));
    return;
  }
  const record = value as Record<string, unknown>;
  const referenceHasScopedIdentifier = hasScopedIdentifier
    || Object.prototype.hasOwnProperty.call(record, '$id');
  for (const [childKey, childValue] of Object.entries(value)) {
    if (childKey === '$ref' || childKey === '$dynamicRef') {
      if (
        typeof childValue === 'string'
        && childValue.startsWith('#')
        && !referenceHasScopedIdentifier
      ) {
        references.add(childValue);
      } else {
        state.unsafe = true;
      }
    } else if (childKey === '$recursiveRef') {
      state.unsafe = true;
    }
    collectLocalSchemaReferences(
      childValue,
      references,
      seen,
      state,
      referenceHasScopedIdentifier
    );
  }
};

const redactSchemaValuesAtPaths = (
  value: unknown,
  redactedPaths: ReadonlySet<string>,
  path: readonly string[] = []
): unknown => {
  if (redactedPaths.has(JSON.stringify(path))) return REDACTED_VALUE;
  if (Array.isArray(value)) {
    return value.map((item, index) => redactSchemaValuesAtPaths(
      item,
      redactedPaths,
      [...path, String(index)]
    ));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([childKey, childValue]) => [
      childKey,
      redactSchemaValuesAtPaths(childValue, redactedPaths, [...path, childKey]),
    ]));
  }
  return value;
};

const SCHEMA_VALUE_APPLICATOR_KEYS = new Set([
  'additionalProperties',
  'allOf',
  'anyOf',
  'contains',
  'dependentSchemas',
  'else',
  'if',
  'items',
  'not',
  'oneOf',
  'patternProperties',
  'prefixItems',
  'then',
  'unevaluatedItems',
  'unevaluatedProperties',
]);

const COMPOSED_SCHEMA_APPLICATOR_KEYS = new Set([
  'allOf',
  'anyOf',
  'else',
  'if',
  'oneOf',
  'then',
]);

const schemaPatternMentionsSensitiveProperty = (pattern: string): boolean => (
  isSensitiveQueryKey(pattern)
);

const schemaNameConstraintMentionsSensitiveProperty = (value: unknown): boolean => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.const === 'string' && isSensitiveQueryKey(record.const)) return true;
  if (typeof record.pattern === 'string' && schemaPatternMentionsSensitiveProperty(record.pattern)) {
    return true;
  }
  if (
    Array.isArray(record.enum)
    && record.enum.some((candidate) => (
      typeof candidate === 'string' && isSensitiveQueryKey(candidate)
    ))
  ) {
    return true;
  }
  return ['allOf', 'anyOf', 'oneOf', 'if', 'then', 'else']
    .some((keyword) => {
      const child = record[keyword];
      return Array.isArray(child)
        ? child.some(schemaNameConstraintMentionsSensitiveProperty)
        : schemaNameConstraintMentionsSensitiveProperty(child);
    });
};

const hasSchemaValuedApplicator = (record: Record<string, unknown>): boolean => (
  Object.entries(record).some(([keyword, value]) => (
    SCHEMA_VALUE_APPLICATOR_KEYS.has(keyword)
    && value !== null
    && typeof value === 'object'
  ))
);

const hasComposedSchemaApplicator = (record: Record<string, unknown>): boolean => (
  Object.entries(record).some(([keyword, value]) => (
    COMPOSED_SCHEMA_APPLICATOR_KEYS.has(keyword)
    && value !== null
    && typeof value === 'object'
  ))
);

const dependencyKeywordMentionsUntraceableSensitiveProperty = (
  value: unknown,
  declaredProperties: Record<string, unknown> | undefined
): boolean => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).some(([propertyName, dependencies]) => (
    Array.isArray(dependencies)
    && [propertyName, ...dependencies].some((candidate) => (
      typeof candidate === 'string'
      && isSensitiveQueryKey(candidate)
      && !Object.prototype.hasOwnProperty.call(declaredProperties ?? {}, candidate)
    ))
  ));
};

const hasUntraceableSensitiveSchemaProperty = (
  value: unknown,
  root: unknown = value,
  seen: Map<unknown, number> = new Map(),
  hasComposedAncestor = false,
  hasScopedIdentifier = false
): boolean => {
  if (!value || typeof value !== 'object') return false;
  // A reference target may need another visit when reached under a stricter
  // composition or resource scope than during ordinary tree traversal.
  const traversalMode = 1 << (
    Number(hasComposedAncestor) + (2 * Number(hasScopedIdentifier))
  );
  const visitedModes = seen.get(value) ?? 0;
  if ((visitedModes & traversalMode) !== 0) return false;
  seen.set(value, visitedModes | traversalMode);
  if (Array.isArray(value)) {
    return value.some((item) => hasUntraceableSensitiveSchemaProperty(
      item,
      root,
      seen,
      hasComposedAncestor,
      hasScopedIdentifier
    ));
  }
  const record = value as Record<string, unknown>;
  const childHasScopedIdentifier = hasScopedIdentifier
    || (value !== root && Object.prototype.hasOwnProperty.call(record, '$id'));
  const declaredProperties = record.properties
    && typeof record.properties === 'object'
    && !Array.isArray(record.properties)
    ? record.properties as Record<string, unknown>
    : undefined;
  const crossesComposition = hasComposedAncestor || hasComposedSchemaApplicator(record);
  if (
    crossesComposition
    && Object.keys(declaredProperties ?? {}).some(isSensitiveQueryKey)
  ) {
    return true;
  }
  if (schemaNameConstraintMentionsSensitiveProperty(record.propertyNames)) return true;
  if (
    record.patternProperties
    && typeof record.patternProperties === 'object'
    && !Array.isArray(record.patternProperties)
    && Object.keys(record.patternProperties).some(schemaPatternMentionsSensitiveProperty)
  ) {
    return true;
  }
  if (hasSchemaValuedApplicator(record) || hasComposedAncestor) {
    // A required/dependency declaration in one composed or conditional branch can
    // make a value constrained by another branch sensitive. JSON Schema does not
    // provide a reliable local property relationship across those branches, so
    // fail closed instead of trusting a same-object `properties` declaration.
    const locallyTraceableProperties = crossesComposition ? undefined : declaredProperties;
    if (Array.isArray(record.required) && record.required.some((propertyName) => (
      typeof propertyName === 'string'
      && isSensitiveQueryKey(propertyName)
      && !Object.prototype.hasOwnProperty.call(locallyTraceableProperties ?? {}, propertyName)
    ))) {
      return true;
    }
    if (
      dependencyKeywordMentionsUntraceableSensitiveProperty(
        record.dependentRequired,
        locallyTraceableProperties
      )
      || dependencyKeywordMentionsUntraceableSensitiveProperty(
        record.dependencies,
        locallyTraceableProperties
      )
    ) {
      return true;
    }
  }
  const referenceCrossesComposition = hasComposedAncestor || hasSchemaValuedApplicator(record);
  for (const referenceKeyword of ['$ref', '$dynamicRef']) {
    const reference = record[referenceKeyword];
    if (typeof reference !== 'string' || !reference.startsWith('#')) continue;
    if (childHasScopedIdentifier && referenceCrossesComposition) return true;
    for (const referencePath of localSchemaReferencePaths(root, reference)) {
      const target = schemaValueAtPath(root, referencePath);
      if (
        target.found
        && hasUntraceableSensitiveSchemaProperty(
          target.value,
          root,
          seen,
          referenceCrossesComposition,
          schemaPathCrossesScopedIdentifier(root, referencePath)
        )
      ) {
        return true;
      }
    }
  }
  return Object.entries(record).some(([keyword, child]) => (
    hasUntraceableSensitiveSchemaProperty(
      child,
      root,
      seen,
      hasComposedAncestor || COMPOSED_SCHEMA_APPLICATOR_KEYS.has(keyword),
      childHasScopedIdentifier
    )
  ));
};

const redactSensitiveSchemaReferences = (schema: unknown): unknown => {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return schema;
  if (hasUntraceableSensitiveSchemaProperty(schema)) return REDACTED_VALUE;
  const pendingReferences = new Set<string>();
  const seenSchemaNodes = new Set<unknown>();
  const referenceState = { unsafe: false };

  const visitProperties = (value: unknown, hasScopedIdentifier = false): void => {
    if (!value || typeof value !== 'object' || seenSchemaNodes.has(value)) return;
    seenSchemaNodes.add(value);
    if (Array.isArray(value)) {
      value.forEach((item) => visitProperties(item, hasScopedIdentifier));
      return;
    }
    const record = value as Record<string, unknown>;
    const childHasScopedIdentifier = hasScopedIdentifier
      || (value !== schema && Object.prototype.hasOwnProperty.call(record, '$id'));
    if (record.properties && typeof record.properties === 'object' && !Array.isArray(record.properties)) {
      for (const [propertyName, declaration] of Object.entries(record.properties)) {
        if (isSensitiveQueryKey(propertyName)) {
          collectLocalSchemaReferences(
            declaration,
            pendingReferences,
            new Set(),
            referenceState,
            childHasScopedIdentifier
          );
        }
      }
    }
    Object.values(record).forEach((child) => visitProperties(child, childHasScopedIdentifier));
  };
  visitProperties(schema);
  if (referenceState.unsafe) return REDACTED_VALUE;

  const redactedPaths = new Set<string>();
  for (const reference of pendingReferences) {
    const referencePaths = localSchemaReferencePaths(schema, reference);
    if (referencePaths.length === 0) return REDACTED_VALUE;
    for (const referencePath of referencePaths) {
      if (schemaPathCrossesScopedIdentifier(schema, referencePath)) return REDACTED_VALUE;
      const pathKey = JSON.stringify(referencePath);
      if (redactedPaths.has(pathKey)) continue;
      const target = schemaValueAtPath(schema, referencePath);
      if (!target.found) return REDACTED_VALUE;
      redactedPaths.add(pathKey);
      collectLocalSchemaReferences(
        target.value,
        pendingReferences,
        new Set(),
        referenceState
      );
      if (referenceState.unsafe) return REDACTED_VALUE;
    }
  }

  return redactedPaths.size > 0
    ? redactSchemaValuesAtPaths(schema, redactedPaths)
    : schema;
};

const redactReportValueAtPath = (
  value: unknown,
  key: string | undefined,
  path: readonly string[],
  schemaReferencesRedacted = false,
  inputSchemaSanitized = false
): unknown => {
  if (key === 'toolContractEvidence' && path.length === 2 && path[0] === 'toolSurfaceAnalysis') {
    return redactToolContractEvidence(
      value,
      name => redactReportString(name) === name,
      shape => {
        const schema = outputShapeAsSchema(shape);
        return sameReportValue(schema, redactReportValueAtPath(schema, 'inputSchema', ['toolDefinitions', 'inputSchema']));
      },
    );
  }
  if (key && isToolInputSchemaRedactedValue(key, path)) return REDACTED_VALUE;
  if (key
      && isSensitiveQueryKey(key)
      && isToolInputSchemaPropertyDeclaration(key, path)) {
    return REDACTED_VALUE;
  }
  if (key
    && isSensitiveQueryKey(key)
    && !isAuthorizationPrerequisiteSchemaField(path)
    && !isAuthorizationSetupSchemaField(path)
    && !isCapabilityInventoryAuthenticationField(path)
    && !isToolInputSchemaPropertyDeclaration(key, path)
    && !isJsonRpcErrorCode(value, key, path)) {
    return REDACTED_VALUE;
  }
  if (
    key === 'inputSchema'
    && path.includes('toolDefinitions')
    && !schemaReferencesRedacted
  ) {
    const redactedReferences = redactSensitiveSchemaReferences(value);
    if (redactedReferences !== value) {
      return redactReportValueAtPath(redactedReferences, key, path, true);
    }
  }
  if (
    key === 'inputSchema'
    && path.includes('toolDefinitions')
    && !inputSchemaSanitized
  ) {
    const sanitizedSchema = sanitizeStoredInputSchema(value);
    if (!sameReportValue(sanitizedSchema, value)) {
      return redactReportValueAtPath(
        sanitizedSchema,
        key,
        path,
        schemaReferencesRedacted,
        true
      );
    }
    inputSchemaSanitized = true;
  }
  if (value === undefined) return undefined;
  // Generated reference links carry a public anchor, not a credential; only
  // the exact canonical URLs are exempt from fragment redaction.
  if (key === 'referenceUrl' && isCanonicalReferenceUrl(value)) return value;
  if (typeof value === 'string') {
    // This field is generated only from catalog templates that validation has
    // proved contain one named placeholder and no credential value. Preserve
    // syntax such as `Token token=<PAGERDUTY_API_TOKEN>` verbatim.
    return isAuthorizationSetupHeaderTemplateField(path) ? value : redactReportString(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) {
    return value.map((item, index) => redactReportValueAtPath(item, undefined, [
      ...path,
      String(index),
    ], schemaReferencesRedacted, inputSchemaSanitized));
  }
  if (value && typeof value === 'object') {
    const redactedKeys = new Set<string>();
    // Sort the source keys so collision suffixes do not depend on insertion order.
    const redactedObject = Object.fromEntries(Object.entries(value)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .filter(([, childValue]) => childValue !== undefined)
      .map(([childKey, childValue]) => {
        const redactedKey = redactReportString(childKey);
        let uniqueKey = redactedKey;
        for (let collision = 2; redactedKeys.has(uniqueKey); collision += 1) {
          uniqueKey = `${redactedKey}#${collision}`;
        }
        redactedKeys.add(uniqueKey);
        return [
          uniqueKey,
          redactReportValueAtPath(
            childValue,
            childKey,
            [...path, childKey],
            schemaReferencesRedacted,
            inputSchemaSanitized
          ),
        ];
      }));
    if (
      key === 'toolDefinitions'
      && path.includes('toolSurfaceAnalysis')
      && !sameReportValue(value, redactedObject)
    ) {
      return {
        ...redactedObject,
        status: 'partial',
        namesComplete: retainedToolNamesAreComplete(
          value as Record<string, unknown>,
          redactedObject
        ),
      };
    }
    if (key === 'toolSurfaceAnalysis' && path.length === 1 && redactedObject.toolContractEvidence !== undefined) {
      redactedObject.toolContractEvidence = reconcileToolContractEvidence(
        redactedObject.toolContractEvidence, redactedObject.metrics, redactedObject.toolDefinitions,
      );
    }
    const redactedDefinitions = redactedObject.toolDefinitions;
    const redactedFingerprint = redactedObject.fingerprint;
    if (
      key === 'toolSurfaceAnalysis'
      && redactedDefinitions
      && typeof redactedDefinitions === 'object'
      && !Array.isArray(redactedDefinitions)
      && (redactedDefinitions as Record<string, unknown>).status === 'partial'
      && redactedFingerprint
      && typeof redactedFingerprint === 'object'
      && !Array.isArray(redactedFingerprint)
    ) {
      return {
        ...redactedObject,
        fingerprint: {
          ...(redactedFingerprint as Record<string, unknown>),
          ...redactedContractFingerprint(redactedDefinitions),
        },
      };
    }
    return redactedObject;
  }
  return String(value);
};

/** Recursively redacts sensitive keys and values while retaining JSON-safe evidence. */
export const redactReportValue = (value: unknown, key?: string): unknown => (
  redactReportValueAtPath(value, key, key ? [key] : [])
);

const metadataRecords = (report: EvaluationReport): Record<string, unknown>[] => (
  Object.values(report.sections).flatMap((section) => section.details)
    .map((detail) => detail.metadata)
    .filter((metadata): metadata is Record<string, unknown> => (
      Boolean(metadata) && typeof metadata === 'object' && !Array.isArray(metadata)
    ))
);

const metadataString = (
  records: readonly Record<string, unknown>[],
  key: string
): string | undefined => {
  for (const record of records) {
    if (typeof record[key] === 'string' && record[key]) return record[key] as string;
  }
  return undefined;
};

const metadataNumber = (
  records: readonly Record<string, unknown>[],
  key: string
): number | undefined => {
  for (const record of records) {
    if (typeof record[key] === 'number' && record[key] >= 0) return record[key] as number;
  }
  return undefined;
};

const publicRoute = (value: unknown): PublicReport['provenance']['route'] => (
  value === 'direct'
    ? 'direct'
    : value === 'proxy' || value === 'authenticated proxy' || value === 'authenticated-proxy'
      ? 'authenticated-proxy'
      : 'unknown'
);

const failedRouteAttempts = (
  records: readonly Record<string, unknown>[]
): NonNullable<PublicReport['provenance']['attempts']> => records.flatMap((record) => (
  Array.isArray(record.routeFailures)
    ? record.routeFailures.flatMap((failure) => {
      if (!failure || typeof failure !== 'object' || Array.isArray(failure)) return [];
      const route = publicRoute((failure as Record<string, unknown>).route);
      return route === 'unknown' ? [] : [{ route, result: 'failed' as const }];
    })
    : []
));

const sectionStatus = (
  id: string,
  section: EvaluationSection,
  outcome: PublicReportOutcome,
  inferLegacyStatus: boolean
): PublicReport['sections'][number]['status'] => {
  if (id === 'auth') return 'prerequisite';
  if (section.status) return section.status;
  if (!inferLegacyStatus && outcome === 'scored') return 'evaluated';
  if (isLegacySkippedEvaluationSection(section)) return outcome === 'failed' && id === 'protocol'
    ? 'failed'
    : 'skipped';
  if (hasLegacyIncompleteEvaluationEvidence(section)) return 'partial';
  return 'evaluated';
};

/**
 * Adds `referenceUrl` next to the documented id recorded in evidence metadata:
 * inside `transportDiagnostic` for a transport diagnostic, or beside a
 * top-level `findingId` such as `tool.output-contract-violation`.
 */
const withDiagnosticReferenceUrl = (metadata: unknown): unknown => {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return metadata;
  const diagnostic = (metadata as { transportDiagnostic?: unknown }).transportDiagnostic;
  if (diagnostic && typeof diagnostic === 'object' && !Array.isArray(diagnostic)) {
    const id = (diagnostic as { id?: unknown }).id;
    const referenceUrl = typeof id === 'string' ? referenceUrlFor(id) : undefined;
    if (referenceUrl) return { ...metadata, transportDiagnostic: { ...diagnostic, referenceUrl } };
  }
  const findingId = (metadata as { findingId?: unknown }).findingId;
  const referenceUrl = typeof findingId === 'string' ? referenceUrlFor(findingId) : undefined;
  return referenceUrl ? { ...metadata, referenceUrl } : metadata;
};

const redactEvidence = (detail: DetailItem): PublicReport['sections'][number]['evidence'][number] => ({
  message: detail.text,
  ...(detail.context ? { context: detail.context } : {}),
  ...(detail.metadata !== undefined ? { metadata: withDiagnosticReferenceUrl(detail.metadata) } : {}),
});

/** Adds the canonical reference URL next to each documented priority id. */
const withReferenceUrls = (decision: ReleaseDecision): ReleaseDecision => ({
  ...decision,
  priorities: decision.priorities.map((priority) => {
    const referenceUrl = referenceUrlFor(priority.id);
    return referenceUrl ? { ...priority, referenceUrl } : priority;
  }),
});

const normalizeGeneratedAt = (generatedAt: string | Date | undefined): string => {
  const value = generatedAt instanceof Date
    ? generatedAt
    : generatedAt === undefined
      ? new Date()
      : new Date(generatedAt);
  if (Number.isNaN(value.getTime())) throw new Error('generatedAt must be a valid date');
  return value.toISOString();
};

const outcomeSummary = (
  outcome: PublicReportOutcome,
  proxyAuthenticationRequired = false
): string => {
  switch (outcome) {
    case 'authorization-required':
      return proxyAuthenticationRequired
        ? 'The mcptest proxy rejected an invalid or expired mcptest login; this run was not scored.'
        : 'Authorization is a prerequisite; this run was not scored.';
    case 'partial':
      return 'The run was only partially evaluated and no overall grade was assigned.';
    case 'failed':
      return 'The evaluation did not complete and no overall grade was assigned.';
    default:
      return 'The evaluation completed and was scored.';
  }
};

export const createPublicReport = (
  report: EvaluationReport,
  options: CreatePublicReportOptions = {}
): PublicReport => {
  const outcome = resolveEvaluationOutcome(report);
  const proxyAuthenticationRequired = report.authenticationRequirement?.kind === 'proxy';
  const metadata = metadataRecords(report);
  const routeValue = metadataString(metadata, 'route');
  const route = publicRoute(routeValue);
  const routeAttempts = outcome === 'failed' ? failedRouteAttempts(metadata) : [];
  const protocolEra = metadataString(metadata, 'protocolEra');
  const protocolVersion = metadataString(metadata, 'protocolVersion');
  const transportType = metadataString(metadata, 'transportType');
  const negotiationMetadata = ['protocol', 'transport'].flatMap((sectionId) => (
    report.sections[sectionId]?.details || []
  )).map((detail) => detail.metadata)
    .filter((value): value is Record<string, unknown> => (
      Boolean(value) && typeof value === 'object' && !Array.isArray(value)
    ));
  const negotiatedEndpoint = outcome === 'failed'
    ? undefined
    : metadataString(negotiationMetadata, 'endpoint');
  const negotiationMs = metadataNumber(metadata, 'negotiationMs');
  const connectionSetupMs = report.sections.performance?.details
    .map((detail) => (detail.metadata as { durationMs?: unknown } | undefined)?.durationMs)
    .find((duration): duration is number => typeof duration === 'number' && duration >= 0);
  const checks = Object.values(report.sections).flatMap((section) => section.details)
    .flatMap((detail) => {
      const detailMetadata = detail.metadata as { method?: unknown; durationMs?: unknown } | undefined;
      return typeof detailMetadata?.method === 'string' && typeof detailMetadata.durationMs === 'number'
        ? [{ name: detailMetadata.method, durationMs: detailMetadata.durationMs }]
        : [];
    });
  const maximum = getEvaluationMaxScore(report);
  const generatorVersion = options.toolVersion ?? packageJson.version;
  const generatorCommit = options.toolCommit ?? (
    VERSION_INFO.commitHash && VERSION_INFO.commitHash !== 'unknown' ? VERSION_INFO.commitHash : undefined
  );
  const toolSurfaceAnalysis = options.toolSurfaceAnalysis ?? report.toolSurfaceAnalysis;
  const capabilityInventory = report.capabilityInventory
    ? validateCapabilityInventory(report.capabilityInventory)
    : undefined;
  const authorizationGuidance = getTrustedAuthorizationGuidanceForEndpoint(report.serverUrl);

  const artifact: PublicReport = {
    $schema: REPORT_SCHEMA_URL,
    artifactType: 'mcptest.report',
    schemaVersion: REPORT_SCHEMA_VERSION,
    generatedAt: normalizeGeneratedAt(options.generatedAt),
    generator: {
      name: 'mcptest',
      ...(generatorVersion ? { version: generatorVersion } : {}),
      ...(generatorCommit ? { commit: generatorCommit } : {}),
    },
    target: {
      testedEndpoint: redactReportString(report.serverUrl),
      ...(report.authenticationUrl
        ? { authenticationEndpoint: redactReportString(report.authenticationUrl) }
        : {}),
      ...(negotiatedEndpoint
        ? { negotiatedEndpoint: redactReportString(negotiatedEndpoint) }
        : {}),
    },
    provenance: {
      route,
      proxyUsed: route === 'unknown' ? null : route === 'authenticated-proxy',
      ...(routeAttempts.length > 0 ? { attempts: routeAttempts } : {}),
    },
    outcome: {
      status: outcome,
      summary: outcomeSummary(outcome, proxyAuthenticationRequired),
      ...(outcome === 'authorization-required' ? {
        authorizationPrerequisite: {
          required: true,
          state: proxyAuthenticationRequired
            ? 'proxy-authentication-required' as const
            : 'authorization-required' as const,
          message: proxyAuthenticationRequired
            ? 'Sign in to mcptest again, then rerun the evaluation. Target OAuth has not started.'
            : 'Authorize access to the MCP server, then run the evaluation again.',
        },
      } : {}),
    },
    score: outcome === 'scored' && maximum > 0 ? {
      earned: report.finalScore,
      maximum,
      percentage: report.finalScore / maximum * 100,
    } : null,
    ...(protocolEra ? {
      protocol: {
        era: protocolEra,
        ...(protocolVersion ? { version: protocolVersion } : {}),
      },
    } : {}),
    ...(transportType ? { transport: { type: transportType } } : {}),
    ...(negotiationMs !== undefined || connectionSetupMs !== undefined || checks.length > 0 ? {
      timings: {
        ...(negotiationMs !== undefined ? { negotiationMs } : {}),
        ...(connectionSetupMs !== undefined ? { connectionSetupMs } : {}),
        checks,
      },
    } : {}),
    ...(options.releaseDecision ? { releaseDecision: withReferenceUrls(options.releaseDecision) } : {}),
    ...(options.compatibilityMatrix ? {
      compatibility: options.compatibilityMatrix as unknown as NonNullable<PublicReport['compatibility']>,
    } : {}),
    ...(toolSurfaceAnalysis ? {
      toolSurfaceAnalysis: toolSurfaceAnalysis as unknown as NonNullable<PublicReport['toolSurfaceAnalysis']>,
    } : {}),
    ...(capabilityInventory ? { capabilityInventory } : {}),
    ...(options.oauthTrace ? {
      oauthTrace: options.oauthTrace as unknown as NonNullable<PublicReport['oauthTrace']>,
    } : {}),
    ...(authorizationGuidance?.catalogId ? {
      authorizationSetup: {
        version: 1,
        catalogId: authorizationGuidance.catalogId,
        status: authorizationGuidance.status,
        statusLabel: authorizationGuidance.statusLabel,
        summary: authorizationGuidance.summary,
        ...(authorizationGuidance.responsibleParty
          ? { responsibleParty: authorizationGuidance.responsibleParty }
          : {}),
        ...(authorizationGuidance.reviewedAt
          ? { reviewedAt: authorizationGuidance.reviewedAt }
          : {}),
        steps: authorizationGuidance.steps,
        callbacks: authorizationGuidance.callbacks,
        settings: authorizationGuidance.settings,
        ...(authorizationGuidance.documentationUrl
          ? { documentationUrl: authorizationGuidance.documentationUrl }
          : {}),
        ...(authorizationGuidance.registrationUrl
          ? { registrationUrl: authorizationGuidance.registrationUrl }
          : {}),
        ...(authorizationGuidance.alternativeAuthType
          && ['bearer-token', 'api-token', 'api-key'].includes(
            authorizationGuidance.alternativeAuthType
          )
          ? { alternativeAuthType: authorizationGuidance.alternativeAuthType as 'bearer-token' | 'api-token' | 'api-key' }
          : {}),
        ...(authorizationGuidance.alternativeHeaderName
          ? { alternativeHeaderName: authorizationGuidance.alternativeHeaderName }
          : {}),
        ...(authorizationGuidance.alternativeHeaderTemplate
          ? { alternativeHeaderTemplate: authorizationGuidance.alternativeHeaderTemplate }
          : {}),
        provenance: 'current-catalog-guidance',
      },
    } : {}),
    sections: Object.entries(report.sections).map(([id, section]) => {
      const status = sectionStatus(id, section, outcome, report.outcome === undefined);
      return {
        id,
        name: section.name,
        description: section.description,
        status,
        score: {
          earned: status === 'skipped' || status === 'failed' || status === 'prerequisite'
            ? null
            : section.score,
          maximum: section.maxScore,
        },
        evidence: section.details.map(redactEvidence),
      };
    }),
  };

  return PublicReportSchema.parse(redactReportValue(artifact));
};

const stableValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).sort(([left], [right]) => (
        left < right ? -1 : left > right ? 1 : 0
      ))
        .map(([key, child]) => [key, stableValue(child)])
    );
  }
  return value;
};

/** Produces byte-stable JSON for the same report artifact. */
export const serializePublicReportJson = (report: PublicReport): string => {
  const validated = PublicReportSchema.parse(report);
  const redacted = PublicReportSchema.parse(redactReportValue(validated));
  return `${JSON.stringify(stableValue(redacted), null, 2)}\n`;
};

const markdownInline = (value: string): string => value
  .replace(/\\/g, '\\\\')
  .replace(/([`*_{}\[\]<>])/g, '\\$1')
  .replace(/[\r\n]+/g, ' ');

/** An id as a Markdown link to its reference section, or escaped text when it has none. */
const markdownFindingId = (id: string): string => {
  const url = referenceUrlFor(id);
  return url ? `[${markdownInline(id)}](${url})` : markdownInline(id);
};

/**
 * Links the documented id of an evidence item to its reference section: the
 * `(id)` suffix of the message when present, otherwise an appended link.
 */
const markdownEvidenceMessage = (message: string, metadata: unknown): string => {
  const text = markdownInline(message);
  const id = documentedEvidenceIdFor(metadata);
  if (!id) return text;
  const suffix = `(${markdownInline(id)})`;
  return text.endsWith(suffix)
    ? `${text.slice(0, -suffix.length)}(${markdownFindingId(id)})`
    : `${text} (${markdownFindingId(id)})`;
};

const scoreLabel = (section: PublicReport['sections'][number]): string => (
  section.score.earned === null
    ? `Not scored (maximum ${section.score.maximum})`
    : `${section.score.earned} / ${section.score.maximum}`
);

const inventoryStatusLabel = (
  section: NonNullable<PublicReport['capabilityInventory']>['tools']
): string => {
  const omitted = section.omittedCount > 0 ? `; ${section.omittedCount} omitted` : '';
  const counts = `${section.retainedCount} retained of ${section.observedCount} observed`;
  if (section.status === 'complete') return `Complete discovery: ${counts}${omitted}.`;
  if (section.status === 'partial' && !section.paginationComplete) {
    return `Partial discovery: ${counts}${omitted}. More capabilities may exist.`;
  }
  if (section.status === 'partial' && section.omittedCount > 0) {
    return `Discovery completed; bounded inventory: ${counts}${omitted}.`;
  }
  if (section.status === 'partial') {
    return `Discovery completed; sanitized inventory: ${counts}. Capability details were sanitized for public display.`;
  }
  if (section.status === 'unsupported') return 'This discovery method is unsupported.';
  return 'Discovery was unavailable. This does not mean the server provides no capabilities.';
};

const emptyInventoryLabel = (
  section: NonNullable<PublicReport['capabilityInventory']>['tools']
): string => {
  if (section.status === 'complete') return 'No capabilities were reported.';
  if (section.status === 'unsupported') return 'This discovery method is unsupported.';
  if (section.status === 'unavailable') {
    return 'Capabilities are unavailable; this does not mean the server provides none.';
  }
  if (!section.paginationComplete) {
    return 'No retained capabilities are available from this incomplete discovery.';
  }
  return section.omittedCount > 0
    ? 'No capabilities were retained in this completed, bounded inventory.'
    : 'No capabilities were retained in this completed, sanitized inventory.';
};

const argumentSummary = (
  argument: { name: string; type?: string; required: boolean }
): string => `${markdownInline(argument.name)}${argument.type ? `: ${markdownInline(argument.type)}` : ''}${argument.required ? ' (required)' : ' (optional)'}`;

/** Produces deterministic, standalone human-readable Markdown. */
export const serializePublicReportMarkdown = (report: PublicReport): string => {
  const validated = PublicReportSchema.parse(report);
  const value = PublicReportSchema.parse(redactReportValue(validated));
  const lines = [
    '# mcptest Evaluation Report',
    '',
    `- Schema: ${value.schemaVersion}`,
    `- Generated: ${value.generatedAt}`,
    `- Generator: ${value.generator.name}${value.generator.version ? ` ${markdownInline(value.generator.version)}` : ''}${value.generator.commit ? ` (${markdownInline(value.generator.commit)})` : ''}`,
    `- Tested endpoint: ${markdownInline(value.target.testedEndpoint)}`,
    '',
    '## Outcome',
    '',
    `**${markdownInline(value.outcome.status)}** — ${markdownInline(value.outcome.summary)}`,
    '',
  ];

  if (value.outcome.authorizationPrerequisite) {
    const proxyAuthenticationRequired = value.outcome.authorizationPrerequisite.state
      === 'proxy-authentication-required';
    lines.push(
      proxyAuthenticationRequired
        ? '> The mcptest proxy rejected an invalid or expired mcptest login. This is not a target authorization failure. This run was not scored.'
        : '> Authorization is a prerequisite, not a failed 0% grade. This run was not scored.',
      '',
      markdownInline(value.outcome.authorizationPrerequisite.message),
      ''
    );
  }

  if (value.authorizationSetup) {
    const setup = value.authorizationSetup;
    lines.push(
      '## Authorization setup',
      '',
      `**${markdownInline(setup.statusLabel)}** — ${markdownInline(setup.summary)}`,
      '',
      `- Catalog entry: ${markdownInline(setup.catalogId)}`,
      ...(setup.responsibleParty
        ? [`- Responsible party: ${markdownInline(setup.responsibleParty)}`]
        : []),
      `- Provenance: Current catalog guidance${setup.reviewedAt ? `, reviewed ${setup.reviewedAt}` : ''}; not evidence observed during this report run.`,
      ...(setup.callbacks.map(callback => `- Callback URI: ${markdownInline(callback)}`)),
      ...(setup.settings.map(setting => `- ${markdownInline(setting.label)}: ${markdownInline(setting.value)}${setting.required ? ' (required)' : ' (optional)'}`)),
      ...(setup.alternativeAuthType ? [`- Alternative credential: ${markdownInline(setup.alternativeAuthType)}`] : []),
      ...(setup.alternativeHeaderName && setup.alternativeHeaderTemplate
        ? [`- Safe header template: ${markdownInline(setup.alternativeHeaderName)}: ${markdownInline(setup.alternativeHeaderTemplate)}`]
        : []),
      ''
    );
    if (setup.steps.length > 0) {
      lines.push(...setup.steps.map((step, index) => `${index + 1}. ${markdownInline(step)}`), '');
    }
    if (setup.registrationUrl) {
      lines.push(`[Provider setup or application page](${setup.registrationUrl})`, '');
    }
    if (setup.documentationUrl) {
      lines.push(`[Publisher documentation](${setup.documentationUrl})`, '');
    }
  }

  lines.push('## Score', '');
  if (value.score) {
    lines.push(`${value.score.earned} / ${value.score.maximum} (${value.score.percentage.toFixed(2)}%)`, '');
  } else {
    lines.push('Not scored.', '');
  }

  lines.push(
    '## Endpoint and provenance',
    '',
    `- Tested endpoint: ${markdownInline(value.target.testedEndpoint)}`,
    ...(value.target.authenticationEndpoint
      ? [`- Authorization endpoint: ${markdownInline(value.target.authenticationEndpoint)}`]
      : []),
    ...(value.target.negotiatedEndpoint
      ? [`- Negotiated endpoint: ${markdownInline(value.target.negotiatedEndpoint)}`]
      : []),
    `- Route: ${value.provenance.route}`,
    `- Proxy used: ${value.provenance.proxyUsed === null ? 'unknown' : value.provenance.proxyUsed ? 'yes' : 'no'}`,
    ...((value.provenance.attempts || []).map((attempt) => (
      `- Attempt: ${attempt.route} (${attempt.result})`
    ))),
    ''
  );

  if (value.protocol || value.transport) {
    lines.push('## Protocol and transport', '');
    if (value.protocol) {
      lines.push(`- Protocol era: ${markdownInline(value.protocol.era)}`);
      if (value.protocol.version) lines.push(`- Protocol version: ${markdownInline(value.protocol.version)}`);
    }
    if (value.transport) lines.push(`- Transport: ${markdownInline(value.transport.type)}`);
    lines.push('');
  }

  if (value.capabilityInventory) {
    const inventory = value.capabilityInventory;
    lines.push(
      '## Capabilities provided',
      '',
      `Observed ${inventory.observedAt} at ${markdownInline(inventory.provenance.testedEndpoint)} via ${inventory.provenance.route}; ${inventory.authentication}.`,
      ''
    );
    const groups = [
      ['Tools', inventory.tools, (item: typeof inventory.tools.items[number]) => (
        `${markdownInline(item.name)}${item.description ? ` — ${markdownInline(item.description)}` : ''}${item.input?.length ? ` (${item.input.map(argumentSummary).join(', ')})` : ''}`
      )],
      ['Resources', inventory.resources, (item: typeof inventory.resources.items[number]) => (
        `${markdownInline(item.name)}${item.title ? ` — ${markdownInline(item.title)}` : ''}${item.description ? `: ${markdownInline(item.description)}` : ''}${item.mimeType ? ` [${markdownInline(item.mimeType)}]` : ''}`
      )],
      ['Resource templates', inventory.resourceTemplates, (item: typeof inventory.resourceTemplates.items[number]) => (
        `${markdownInline(item.name)}${item.title ? ` — ${markdownInline(item.title)}` : ''}${item.description ? `: ${markdownInline(item.description)}` : ''}${item.mimeType ? ` [${markdownInline(item.mimeType)}]` : ''}`
      )],
      ['Prompts', inventory.prompts, (item: typeof inventory.prompts.items[number]) => (
        `${markdownInline(item.name)}${item.description ? ` — ${markdownInline(item.description)}` : ''}${item.arguments?.length ? ` (${item.arguments.map(argumentSummary).join(', ')})` : ''}`
      )],
    ] as const;
    for (const [label, section, formatItem] of groups) {
      lines.push(`### ${label}`, '', inventoryStatusLabel(section), '');
      if (section.items.length > 0) {
        lines.push(...section.items.map((item) => `- ${formatItem(item as never)}`), '');
      } else {
        lines.push(emptyInventoryLabel(section), '');
      }
    }
  }

  if (value.timings) {
    lines.push('## Timings', '');
    if (value.timings.negotiationMs !== undefined) {
      lines.push(`- Negotiation: ${value.timings.negotiationMs} ms`);
    }
    if (value.timings.connectionSetupMs !== undefined) {
      lines.push(`- Connection setup (endpoint selection through MCP negotiation): ${value.timings.connectionSetupMs} ms`);
    }
    for (const check of value.timings.checks) {
      lines.push(`- ${markdownInline(check.name)}: ${check.durationMs} ms`);
    }
    lines.push('');
  }

  if (value.releaseDecision) {
    lines.push(
      '## Release readiness',
      '',
      `**${markdownInline(value.releaseDecision.status)}** — ${markdownInline(value.releaseDecision.answer)}`,
      '',
      markdownInline(value.releaseDecision.summary),
      ''
    );
    for (const priority of value.releaseDecision.priorities) {
      lines.push(
        `- [${priority.severity}] ${markdownInline(priority.title)} (${markdownInline(priority.source)})`,
        `  - Id: ${markdownFindingId(priority.id)}`,
        `  - ${markdownInline(priority.detail)}`,
        `  - Remediation: ${markdownInline(priority.remediation)}`
      );
    }
    if (value.releaseDecision.priorities.length > 0) lines.push('');
  }

  if (value.compatibility) {
    const compatibility = value.compatibility as unknown as CompatibilityMatrixV1;
    lines.push('## Host compatibility', '');
    for (const assessment of Object.values(compatibility.assessments || {})) {
      lines.push(`- ${markdownInline(assessment.profileId)}: ${markdownInline(assessment.status)}`);
      for (const finding of assessment.findings.filter((item) => item.outcome !== 'pass')) {
        lines.push(`  - ${markdownInline(finding.summary)}: ${markdownInline(finding.detail)}`);
        if (finding.remediation) {
          lines.push(`    - Remediation: ${markdownInline(finding.remediation.action)}`);
        }
      }
    }
    lines.push('');
  }

  if (value.toolSurfaceAnalysis) {
    const analysis = value.toolSurfaceAnalysis as unknown as ToolSurfaceAnalysisV1;
    lines.push(
      '## Tool surface analysis',
      '',
      `- Tools: ${analysis.metrics.toolCount}`,
      `- Resources: ${analysis.metrics.resourceCount}`,
      `- Prompts: ${analysis.metrics.promptCount}`,
      `- Estimated context tokens: ${analysis.metrics.estimatedContextTokens}${isToolContextCost(analysis.contextCost) ? '' : ' (bytes / 4)'}`,
      `- Fingerprint: ${markdownInline(analysis.fingerprint.algorithm)}:${markdownInline(analysis.fingerprint.value)}`,
      `- Input-schema description scan: ${describeInputSchemaDescriptionCoverage(effectiveInputSchemaDescriptionCoverage(analysis))}`,
      ''
    );
    if (isToolContextCost(analysis.contextCost)) {
      const cost = analysis.contextCost;
      const [total, ...heaviest] = contextCostSummaryLines(cost, 10);
      lines.push('### Context cost (estimated)', '', markdownInline(total), '', markdownInline(cost.method.description), '');
      if (heaviest.length > 0) {
        lines.push('Heaviest tools:', '', ...heaviest.map((line) => markdownInline(line)), '');
      }
      // A large total is already reported above with its tool-count context.
      const surfaceReportsTotal = Object.values(analysis.findings).flat()
        .some((finding) => finding.id === 'context.large-tool-surface');
      const costFindings = cost.findings.filter((finding) => (
        !surfaceReportsTotal || finding.id !== 'context-cost.total-above-threshold'
      ));
      for (const finding of costFindings) {
        lines.push(
          `- [${finding.severity}] ${markdownInline(finding.title)}`,
          `  - ${markdownInline(finding.summary)}`,
          `  - Remediation: ${markdownInline(finding.remediation)}`
        );
      }
      if (costFindings.length > 0) lines.push('');
    }
    for (const severity of ['critical', 'high', 'medium', 'low', 'info'] as const) {
      for (const finding of analysis.findings[severity]) {
        lines.push(
          `- [${severity}] ${markdownInline(finding.title)}`,
          `  - ${markdownInline(finding.summary)}`,
          `  - Remediation: ${markdownInline(finding.remediation)}`
        );
        // Documented findings carry per-tool evidence the summary does not repeat.
        const referenceId = toolSurfaceReferenceId(finding.id);
        if (referenceUrlFor(referenceId)) {
          lines.push(`  - Reference: ${markdownFindingId(referenceId)}`);
          for (const item of finding.evidence) {
            lines.push(`  - Evidence: ${markdownInline(item.tool)} at ${markdownInline(item.path)}: ${markdownInline(item.detail)}`);
          }
          if (finding.omittedEvidenceCount > 0) {
            lines.push(`  - ${finding.omittedEvidenceCount} more evidence items omitted.`);
          }
        }
      }
    }
    if (analysis.findingCount > 0) lines.push('');
  }

  if (value.oauthTrace) {
    const trace = value.oauthTrace as unknown as OAuthTraceV1;
    lines.push('## OAuth trace (redacted)', '');
    for (const event of trace.events) {
      lines.push(
        `- ${event.sequence}. ${markdownInline(event.type)} — ${markdownInline(event.outcome)} (${markdownInline(event.provenance)})`,
        `  - ${markdownInline(event.explanation)}`
      );
    }
    if (trace.events.length === 0) lines.push('- No trace events were recorded.');
    lines.push('');
  }

  lines.push('## Sections', '');
  for (const section of value.sections) {
    lines.push(
      `### ${markdownInline(section.name)}`,
      '',
      `Status: ${section.status}`,
      '',
      `Score: ${scoreLabel(section)}`,
      '',
      markdownInline(section.description),
      ''
    );
    for (const evidence of section.evidence) {
      lines.push(`- ${markdownEvidenceMessage(evidence.message, evidence.metadata)}`);
      if (evidence.context) lines.push(`  - Context: ${markdownInline(evidence.context)}`);
      if (evidence.metadata !== undefined) {
        lines.push('  - Metadata:', '', '    ```json');
        for (const metadataLine of JSON.stringify(stableValue(evidence.metadata), null, 2).split('\n')) {
          lines.push(`    ${metadataLine}`);
        }
        lines.push('    ```');
      }
    }
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
};

export const parsePublicReportJson = (json: string): PublicReport => (
  PublicReportSchema.parse(JSON.parse(json))
);

export const validatePublicReport = (value: unknown): PublicReport => (
  PublicReportSchema.parse(value)
);

export const safeParsePublicReport = (value: unknown) => PublicReportSchema.safeParse(value);
