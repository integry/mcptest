const argv = process.argv.slice(2);
// Some wrappers (including vite-node --script) preserve argument separators.
// Honor them before looking for the offline subcommand; leave all release-gate
// arguments unchanged for its existing parser.
const commandIndex = argv.findIndex(argument => argument !== '--');
// In offline plan mode do not even load the endpoint evaluator.
process.exitCode = argv[commandIndex] === 'plan'
  ? await (await import('../src/cli/validatePlan')).runPlanValidation(argv.slice(commandIndex + 1))
  : await (await import('../src/cli/runCli')).runCli(argv);

export {};
