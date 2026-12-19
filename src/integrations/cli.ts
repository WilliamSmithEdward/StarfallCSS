#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { compileStarfall } from '../core/compiler.js';

const SCAN_EXTS = new Set([
  '.html',
  '.htm',
  '.jsx',
  '.tsx',
  '.js',
  '.ts',
  '.vue',
  '.svelte',
  '.astro',
  '.twig',
  '.php',
  '.erb',
]);

function walkFiles(targetPath: string, out: string[] = []): string[] {
  if (!fs.existsSync(targetPath)) return out;
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    out.push(targetPath);
    return out;
  }
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) {
      continue;
    }
    const full = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (SCAN_EXTS.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

function printHelp(): void {
  console.log(
    [
      'StarfallCSS CLI',
      '',
      'Usage:',
      '  starfall build [--templates <file.sf.css>] [--content <dirOrFile>] [--out <starfall.css>] [--attr <data-sf>]',
      '',
      'Options:',
      '  -t, --templates   Path to .sf or .sf.css template file (repeatable)',
      '  -c, --content     Directory or file to scan for markup tokens (repeatable, default: .)',
      '  -o, --out         Output CSS file path (default: starfall.css)',
      '  -a, --attr        HTML attribute name (default: data-sf)',
      '  -h, --help        Display this help message',
    ].join('\n')
  );
}

export function runCli(argv: string[] = process.argv.slice(2)): number {
  if (argv.length === 0 || argv.includes('-h') || argv.includes('--help')) {
    printHelp();
    return 0;
  }

  const subcommand = argv[0];
  if (subcommand !== 'build') {
    console.error(`Unknown subcommand "${subcommand}". Expected "build".`);
    printHelp();
    return 1;
  }

  const templatePaths: string[] = [];
  const contentPaths: string[] = [];
  let outPath = 'starfall.css';
  let attribute = 'data-sf';

  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if ((arg === '-t' || arg === '--templates') && next) {
      templatePaths.push(next);
      i++;
    } else if ((arg === '-c' || arg === '--content') && next) {
      contentPaths.push(next);
      i++;
    } else if ((arg === '-o' || arg === '--out') && next) {
      outPath = next;
      i++;
    } else if ((arg === '-a' || arg === '--attr') && next) {
      attribute = next;
      i++;
    }
  }

  const templateSource = templatePaths
    .map((p) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8'))
    .join('\n\n');

  const scanTargets = contentPaths.length > 0 ? contentPaths : ['.'];
  const markupFiles: string[] = [];
  for (const target of scanTargets) {
    walkFiles(path.resolve(process.cwd(), target), markupFiles);
  }
  const content = markupFiles.map((f) => fs.readFileSync(f, 'utf8'));

  const compiled = compileStarfall(templateSource, {
    attribute,
    content,
  });

  const resolvedOut = path.resolve(process.cwd(), outPath);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  fs.writeFileSync(resolvedOut, compiled.css, 'utf8');

  console.log(
    `Compiled ${compiled.templates.length} template(s) and ${compiled.matchedUtilities.length} utility token(s) -> ${outPath}`
  );
  return 0;
}

// Execute when invoked directly from Node CLI
const invokedFile = process.argv[1] ? path.basename(process.argv[1]) : '';
if (invokedFile === 'cli.js' || invokedFile === 'cli.ts' || invokedFile === 'starfall') {
  process.exitCode = runCli();
}
