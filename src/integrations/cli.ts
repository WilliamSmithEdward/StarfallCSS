#!/usr/bin/env node
import path from 'node:path';
import { runAuditCommand } from './cli/cmd-audit.js';
import { runBuildCommand, runInitCommand } from './cli/cmd-build.js';
import { runCheckCommand } from './cli/cmd-check.js';
import {
  runContextCommand,
  runContrastCommand,
  runExplainCommand,
  runFindCommand,
  runImpactCommand,
  runSchemaCommand,
  runTypesCommand,
} from './cli/cmd-inspect.js';
import {
  runFormatCommand,
  runLspCommand,
  runMigrateCommand,
  runRefactorCommand,
  runVerifyCommand,
} from './cli/cmd-tools.js';
import { parseFlags, printHelp } from './cli/flags.js';
import { getStarfallPackageVersion } from './version.js';

export function runCli(
  argv: string[] = process.argv.slice(2),
  rootDir: string = process.cwd()
): number {
  if (argv.includes('-h') || argv.includes('--help')) {
    printHelp();
    return 0;
  }

  if (
    argv.length > 0 &&
    (argv[0] === '-v' || argv[0] === '--version' || argv.includes('--version'))
  ) {
    console.log(getStarfallPackageVersion());
    return 0;
  }

  const subcommand = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'build';
  const flagArgs = argv[0] && !argv[0].startsWith('-') ? argv.slice(1) : argv;

  switch (subcommand) {
    case 'init':
      return runInitCommand(flagArgs, rootDir);
    case 'types':
      return runTypesCommand(flagArgs, rootDir);
    case 'format':
    case 'fmt':
      return runFormatCommand(flagArgs, rootDir);
    case 'explain':
      return runExplainCommand(flagArgs, rootDir);
    case 'schema':
      return runSchemaCommand(flagArgs, rootDir);
    case 'migrate':
      return runMigrateCommand(flagArgs, rootDir);
    case 'contrast':
      return runContrastCommand(flagArgs, rootDir);
    case 'find':
      return runFindCommand(parseFlags(flagArgs, rootDir));
    case 'refactor':
      return runRefactorCommand(flagArgs, rootDir);
    case 'impact':
      return runImpactCommand(parseFlags(flagArgs, rootDir));
    case 'context':
      return runContextCommand(parseFlags(flagArgs, rootDir));
    case 'verify':
      return runVerifyCommand(parseFlags(flagArgs, rootDir));
    case 'lsp':
      return runLspCommand(flagArgs, rootDir);
    case 'audit':
      return runAuditCommand(parseFlags(flagArgs, rootDir));
    case 'check':
      return runCheckCommand(parseFlags(flagArgs, rootDir));
    case 'build':
      return runBuildCommand(parseFlags(flagArgs, rootDir));
    default:
      console.error(
        `Unknown subcommand "${subcommand}". Expected "init", "build", "check", "audit", "find", "refactor", "impact", "context", "types", "format", "explain", "schema", "migrate", "contrast", "verify", or "lsp".`
      );
      printHelp();
      return 1;
  }
}

const invokedFile = process.argv[1] ? path.basename(process.argv[1]) : '';
if (invokedFile === 'cli.js' || invokedFile === 'cli.ts' || invokedFile === 'starfall') {
  process.exitCode = runCli();
}
