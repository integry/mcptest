import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import Ajv2020 from 'ajv/dist/2020';
import planSchema from '../../public/schemas/test-plan/v1.schema.json';
import { containsRedaction } from '../utils/redactionMarker';
import { inferToolSafety, validateDeterministicTestPlan } from '../utils/deterministicTests';
import type { DeterministicTestPlanV1 } from '../types/deterministicTests';

const HELP = 'Usage: mcptest plan validate <local-plan.json>\nCheck an exported Playground test plan without connecting or running any cases.\n'
  + 'Use mcptest plan run --help for the separate, explicitly authorized execution command.\n';
const MAX_BYTES = 1024 * 1024;
// Compile only our bundled schema, synchronously. A plan's serverUrl, $schema
// and any $ref inside its captured outputSchema are data, not fetch targets.
const validStructure = new Ajv2020().compile(planSchema);
class PlanDiagnostic extends Error {}

// Open before inspecting, so the file checked is the file read. Non-blocking
// keeps a mistaken FIFO path from hanging CI; cap the read even if a file grows.
async function readPlan(path: string): Promise<string> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw new PlanDiagnostic('Provide a regular local JSON file.');
    if (stat.size > MAX_BYTES) throw new PlanDiagnostic('The plan exceeds the 1 MiB validation limit.');
    const bytes = Buffer.alloc(Math.min(stat.size + 1, MAX_BYTES + 1));
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== stat.size) throw new PlanDiagnostic('The plan changed while it was being read. Retry with a stable file.');
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, offset));
    } catch {
      throw new PlanDiagnostic('The plan must be UTF-8 encoded JSON.');
    }
  } finally {
    await file.close();
  }
}

function validatePlanText(text: string): DeterministicTestPlanV1 {
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new PlanDiagnostic('Invalid JSON. Export a JSON test plan from the Playground.'); }
  if (!validStructure(value)) {
    // All traversed properties and keywords come from our closed schema. Do not
    // print error params, content, identifiers, or filenames into a CI log.
    const { instancePath, keyword } = validStructure.errors![0];
    throw new PlanDiagnostic(`Does not match the v1 test-plan schema at ${instancePath || '/'} (${keyword}).`);
  }
  try { validateDeterministicTestPlan(value); } catch {
    throw new PlanDiagnostic('Invalid Playground plan: check for duplicate case IDs, cases targeting a different tool, or invalid assertion paths.');
  }

  return value;
}

/** The local-file and v1 semantic checks are shared by preview and execution. */
export async function readValidatedPlan(path: string): Promise<DeterministicTestPlanV1> {
  if (!isLocalPlanPath(path)) throw new PlanDiagnostic('Provide a regular local JSON file.');
  return validatePlanText(await readPlan(path));
}

export const isLocalPlanPath = (path: string): boolean => (
  Boolean(path) && !path.startsWith('-') && !/^(?:[a-z][a-z0-9+.-]*:\/\/|[\\/]{2})/i.test(path)
);

function preview(value: DeterministicTestPlanV1): string {
  let total = 0, selected = 0, writeRisk = 0, redacted = 0;
  for (const tool of value.tools) {
    // As in the Playground runner, trust neither a negative snapshot flag nor a
    // benign name as evidence that the actual, possibly changed, tool is safe.
    const inferred = inferToolSafety({ name: tool.toolName, description: tool.description, annotations: { readOnlyHint: true } });
    for (const item of tool.cases) {
      total++;
      if (!item.selected) continue;
      selected++;
      if (tool.safety.writeCapable || tool.safety.destructive || inferred.writeCapable || inferred.destructive) writeRisk++;
      if (containsRedaction(item.arguments) || containsRedaction(item.assertions)) redacted++;
    }
  }
  return `Valid v1 test plan (offline). Tools: ${value.tools.length}. Cases: ${total}; selected: ${selected}.\n`
    + `Selected cases with saved or inferred write risk: ${writeRisk}; with redacted arguments or assertions: ${redacted}. These counts can overlap.\n`
    + 'No endpoint was contacted and no cases ran. Live tool safety and test results are unknown.\n';
}

export async function runPlanValidation(argv: readonly string[]): Promise<0 | 3> {
  if ((argv.length === 1 && argv[0] === '--help') || (argv.length === 2 && argv[0] === 'validate' && argv[1] === '--help')) {
    process.stdout.write(HELP);
    return 0;
  }
  if (argv.length !== 2 || argv[0] !== 'validate' || !isLocalPlanPath(argv[1])) {
    process.stderr.write(HELP);
    return 3;
  }
  try {
    process.stdout.write(preview(await readValidatedPlan(argv[1])));
    return 0;
  } catch (error) {
    process.stderr.write(`mcptest: ${error instanceof PlanDiagnostic ? error.message : 'Could not read or validate the local test plan.'}\n`);
    return 3;
  }
}
