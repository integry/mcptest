const argv = process.argv.slice(2);
// In offline plan mode do not even load the endpoint evaluator.
process.exitCode = argv[0] === 'plan'
  ? await (await import('../src/cli/validatePlan')).runPlanValidation(argv.slice(1))
  : await (await import('../src/cli/runCli')).runCli(argv);

export {};
