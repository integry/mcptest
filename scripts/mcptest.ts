const argv = process.argv.slice(2);
// Some wrappers (including vite-node --script) preserve argument separators.
// Honor them before looking for a plan command; leave all release-gate
// arguments unchanged for its existing parser.
const commandIndex = argv.findIndex(argument => argument !== '--');
// The offline preview never loads an endpoint evaluator or plan runner.
process.exitCode = argv[commandIndex] === 'plan'
  ? argv[commandIndex + 1] === 'run'
    ? await (await import('../src/cli/runPlan')).runPlanExecution(argv.slice(commandIndex + 2))
    : await (await import('../src/cli/validatePlan')).runPlanValidation(argv.slice(commandIndex + 1))
  : await (await import('../src/cli/runCli')).runCli(argv);

export {};
