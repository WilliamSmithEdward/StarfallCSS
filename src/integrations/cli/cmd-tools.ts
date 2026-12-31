import fs from 'node:fs';
import path from 'node:path';
import { planRenameSymbol, type StarfallRefactorKind } from '../../core/agent-tools.js';
import { compileStarfallAst } from '../../core/compiler.js';
import { convertTailwindMarkup, tailwindToTemplate } from '../../core/converter.js';
import { migrateVanillaCssToStarfall } from '../../core/css-migrate.js';
import {
  formatStarfall,
  formatUnifiedDiff,
  StarfallFormatSafetyError,
} from '../../core/formatter.js';
import { parseStarfall } from '../../core/parser.js';
import { generateTypesFromAst } from '../../core/typegen.js';
import { startStarfallLspServer } from '../../lsp/server.js';
import { loadStarfallConfig } from '../config.js';
import {
  collectProjectFiles,
  isStarfallTemplateFile,
  loadScannedMarkup,
  loadStarfallTemplates,
} from '../fs-scan.js';
import { runHeadlessVerifyProbe } from '../verify.js';
import {
  parseFlags,
  rejectUnknownCliFlags,
  rejectUnknownOptionList,
  resolveCompileOptionsFromConfig,
  type ParsedCliFlags,
} from './flags.js';

export function runMigrateCommand(flagArgs: string[], rootDir: string): number {
  const writeInPlace = flagArgs.includes('--write') || flagArgs.includes('-w');
  const jsonOutput = flagArgs.includes('--json');

  // Vanilla CSS -> Starfall `.sf.css` starter codemod (`starfall migrate --css <file.css>`, #118.7)
  const cssFlagIdx = flagArgs.indexOf('--css');
  if (cssFlagIdx !== -1) {
    const unknownFlags: string[] = [];
    for (let i = 0; i < flagArgs.length; i++) {
      const arg = flagArgs[i];
      if (arg === '--css' || arg === '-o' || arg === '--out') {
        if (flagArgs[i + 1] !== undefined) i++;
      } else if (arg === '--write' || arg === '-w' || arg === '--json') {
        continue;
      } else if (arg.startsWith('-')) {
        unknownFlags.push(arg);
      }
    }
    if (rejectUnknownOptionList(unknownFlags)) return 1;
    const cssInput = flagArgs[cssFlagIdx + 1] ?? '';
    if (!cssInput || cssInput.startsWith('-')) {
      console.error(
        'Usage: starfall migrate --css <file.css> [--out <file.sf.css>] [--write] [--json]'
      );
      return 1;
    }
    const absCss = path.resolve(rootDir, cssInput);
    let rawCss: string;
    try {
      rawCss = fs.readFileSync(absCss, 'utf8');
    } catch {
      console.error(`CSS file not found: ${cssInput}`);
      return 1;
    }
    const migrated = migrateVanillaCssToStarfall(rawCss);

    const outFlagIdx = flagArgs.findIndex((a) => a === '-o' || a === '--out');
    const explicitOut = outFlagIdx !== -1 ? flagArgs[outFlagIdx + 1] : undefined;
    let writtenOut: string | undefined;
    if (explicitOut || writeInPlace) {
      const defaultOut = absCss.endsWith('.css')
        ? `${absCss.slice(0, -4)}.sf.css`
        : `${absCss}.sf.css`;
      const absOut = explicitOut ? path.resolve(rootDir, explicitOut) : defaultOut;
      fs.mkdirSync(path.dirname(absOut), { recursive: true });
      fs.writeFileSync(absOut, migrated.sfCss, 'utf8');
      writtenOut = path.relative(rootDir, absOut).replace(/\\/g, '/');
    }

    if (jsonOutput) {
      console.log(
        JSON.stringify(
          {
            input: path.relative(rootDir, absCss).replace(/\\/g, '/'),
            ...(writtenOut ? { out: writtenOut } : {}),
            ...migrated,
          },
          null,
          2
        )
      );
    } else if (writtenOut) {
      console.log(
        `Migrated ${cssInput} -> ${writtenOut} (${Object.keys(migrated.extractedTokens).length} token(s), ${migrated.extractedMacros.length} macro(s), ${migrated.extractedTemplates.length} template(s), ${migrated.layeredRulesCount} layered rule(s)).`
      );
    } else {
      process.stdout.write(migrated.sfCss);
    }
    return 0;
  }

  const tplFlagIdx = flagArgs.indexOf('--template');
  if (tplFlagIdx !== -1) {
    const unknownFlags: string[] = [];
    for (let i = 0; i < flagArgs.length; i++) {
      const arg = flagArgs[i];
      if (arg === '--template') {
        if (flagArgs[i + 1] !== undefined) i++;
      } else if (arg === '--write' || arg === '-w' || arg === '--json') {
        continue;
      } else if (arg.startsWith('--')) {
        // Reject unknown long CLI flags while still allowing Tailwind negative classes (e.g. `-mt-4`).
        unknownFlags.push(arg);
      }
    }
    if (rejectUnknownOptionList(unknownFlags)) return 1;
    const tplName = flagArgs[tplFlagIdx + 1] ?? '';
    const rawClasses = flagArgs
      .filter(
        (a, idx) =>
          idx !== tplFlagIdx &&
          idx !== tplFlagIdx + 1 &&
          a !== '--write' &&
          a !== '-w' &&
          a !== '--json'
      )
      .join(' ')
      .trim();
    if (!tplName || !rawClasses) {
      console.error('Usage: starfall migrate --template <name> "<tailwind-classes>" [--json]');
      return 1;
    }
    const refactored = tailwindToTemplate(tplName, rawClasses);
    if (jsonOutput) {
      console.log(
        JSON.stringify(
          {
            name: tplName,
            templateCss: refactored.templateCss,
            usageHtml: refactored.usageHtml,
            unmapped: refactored.conversion.unmapped,
          },
          null,
          2
        )
      );
    } else {
      console.log(refactored.templateCss);
      console.log(`\n// Usage:\n// ${refactored.usageHtml}`);
    }
    return 0;
  }

  const unknownFlags: string[] = [];
  let explicitAttr: string | undefined;
  const targetArgs: string[] = [];
  for (let i = 0; i < flagArgs.length; i++) {
    const a = flagArgs[i];
    if (a === '--write' || a === '-w' || a === '--json') continue;
    if ((a === '-a' || a === '--attr') && flagArgs[i + 1] !== undefined) {
      explicitAttr = flagArgs[i + 1];
      i++;
    } else if (a.startsWith('-')) {
      unknownFlags.push(a);
    } else {
      targetArgs.push(a);
    }
  }
  if (rejectUnknownOptionList(unknownFlags)) return 1;

  const { config } = loadStarfallConfig(rootDir);
  const effectiveAttr = explicitAttr ?? config.attribute ?? 'data-sf';
  const scanned = loadScannedMarkup(rootDir, targetArgs.length > 0 ? targetArgs : undefined);
  let touchedFiles = 0;
  let totalAttrs = 0;
  let totalClassesBefore = 0;
  let totalTokensAfter = 0;
  const migratedFiles: Array<{
    file: string;
    convertedAttributes: number;
    classesBefore: number;
    tokensAfter: number;
    unmapped: string[];
  }> = [];

  for (const { filePath, content } of scanned) {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.ts' || ext === '.js') continue;
    const migrated = convertTailwindMarkup(content, { attribute: effectiveAttr });
    if (migrated.convertedAttributes > 0) {
      touchedFiles++;
      totalAttrs += migrated.convertedAttributes;
      totalClassesBefore += migrated.classesBefore;
      totalTokensAfter += migrated.tokensAfter;
      const relFile = path.relative(rootDir, filePath);
      migratedFiles.push({
        file: relFile,
        convertedAttributes: migrated.convertedAttributes,
        classesBefore: migrated.classesBefore,
        tokensAfter: migrated.tokensAfter,
        unmapped: migrated.unmapped,
      });
      if (writeInPlace) {
        fs.writeFileSync(filePath, migrated.code, 'utf8');
      }
      if (!jsonOutput) {
        console.log(
          `${writeInPlace ? 'Migrated' : 'Would migrate'} ${relFile} (${migrated.convertedAttributes} attribute(s): ${migrated.classesBefore} classes -> ${migrated.tokensAfter} tokens)`
        );
      }
    }
  }

  if (jsonOutput) {
    console.log(
      JSON.stringify(
        {
          dryRun: !writeInPlace,
          touchedFiles,
          convertedAttributes: totalAttrs,
          classesBefore: totalClassesBefore,
          tokensAfter: totalTokensAfter,
          files: migratedFiles,
        },
        null,
        2
      )
    );
    return 0;
  }

  if (touchedFiles === 0) {
    console.log('No Tailwind class/className attributes found to migrate.');
  } else if (!writeInPlace) {
    console.log(
      `Dry run complete (${totalAttrs} attribute(s) across ${touchedFiles} file(s)). Re-run with --write to save changes.`
    );
  }
  return 0;
}

export function runFormatCommand(flagArgs: string[], rootDir: string): number {
  let checkOnly = false;
  let diffOnly = false;
  let jsonOutput = false;
  let indentSize = 2;
  let lineEnding: 'lf' | 'crlf' = 'lf';
  const targets: string[] = [];
  const unknownFlags: string[] = [];

  for (let i = 0; i < flagArgs.length; i++) {
    const arg = flagArgs[i];
    if (arg === '--check') {
      checkOnly = true;
    } else if (arg === '--diff') {
      diffOnly = true;
    } else if (arg === '--write') {
      checkOnly = false;
      diffOnly = false;
    } else if (arg === '--json') {
      jsonOutput = true;
    } else if (arg === '--crlf') {
      lineEnding = 'crlf';
    } else if (arg === '--indent' && flagArgs[i + 1] !== undefined) {
      const parsed = Number.parseInt(flagArgs[i + 1], 10);
      if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 8) {
        indentSize = parsed;
      }
      i++;
    } else if (arg.startsWith('-')) {
      unknownFlags.push(arg);
    } else {
      targets.push(path.resolve(rootDir, arg));
    }
  }
  if (rejectUnknownOptionList(unknownFlags)) return 1;

  const scanTargets = targets.length > 0 ? targets : [rootDir];
  const files = collectProjectFiles(scanTargets, isStarfallTemplateFile).sort();
  const mode = diffOnly ? 'diff' : checkOnly ? 'check' : 'write';

  const fileReports: Array<{
    file: string;
    changed: boolean;
    verified: boolean;
    diff?: string;
    error?: string;
  }> = [];
  let changedCount = 0;
  let errorCount = 0;

  for (const absPath of files) {
    const relPath = path.relative(rootDir, absPath).replace(/\\/g, '/') || path.basename(absPath);
    let raw: string;
    try {
      raw = fs.readFileSync(absPath, 'utf8');
    } catch (err) {
      errorCount++;
      const message = err instanceof Error ? err.message : String(err);
      fileReports.push({ file: relPath, changed: false, verified: false, error: message });
      if (!jsonOutput) {
        console.error(`[${relPath}] Could not read file: ${message}`);
      }
      continue;
    }

    try {
      const result = formatStarfall(raw, {
        indentSize,
        lineEnding,
        verifySafety: true,
      });

      if (result.changed) {
        changedCount++;
        if (diffOnly) {
          const diff = formatUnifiedDiff(relPath, raw, result.output);
          fileReports.push({ file: relPath, changed: true, verified: result.verified, diff });
          if (!jsonOutput) {
            process.stdout.write(diff);
          }
        } else if (checkOnly) {
          fileReports.push({ file: relPath, changed: true, verified: result.verified });
          if (!jsonOutput) {
            console.log(`Would format: ${relPath}`);
          }
        } else {
          fs.writeFileSync(absPath, result.output, 'utf8');
          fileReports.push({ file: relPath, changed: true, verified: result.verified });
          if (!jsonOutput) {
            console.log(`Formatted: ${relPath}`);
          }
        }
      } else {
        fileReports.push({ file: relPath, changed: false, verified: result.verified });
      }
    } catch (err) {
      errorCount++;
      const message =
        err instanceof StarfallFormatSafetyError || err instanceof Error
          ? err.message
          : String(err);
      fileReports.push({ file: relPath, changed: false, verified: false, error: message });
      if (!jsonOutput) {
        console.error(`[${relPath}] ${message}`);
      }
    }
  }

  const ok = errorCount === 0 && (mode === 'write' || changedCount === 0);

  if (jsonOutput) {
    console.log(
      JSON.stringify(
        {
          ok,
          mode,
          checked: files.length,
          changed: changedCount,
          errors: errorCount,
          files: fileReports,
        },
        null,
        2
      )
    );
  } else if (errorCount === 0) {
    if (mode === 'check') {
      if (changedCount === 0) {
        console.log(`Starfall format check passed: ${files.length} file(s) already formatted.`);
      } else {
        console.error(
          `Starfall format check failed: ${changedCount} of ${files.length} file(s) need formatting. Run "npx starfall format" to fix.`
        );
      }
    } else if (mode === 'write') {
      console.log(
        `Starfall formatted ${changedCount} of ${files.length} file(s) (AST & comments verified).`
      );
    }
  }

  if (errorCount > 0) return 2;
  if ((checkOnly || diffOnly) && changedCount > 0) return 1;
  return 0;
}

export function runRefactorCommand(flagArgs: string[], rootDir: string): number {
  const flags = parseFlags(flagArgs, rootDir);
  if (rejectUnknownCliFlags(flags)) return 1;
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const effectiveAttr = flags.attributeSpecified
    ? flags.attribute
    : (config.attribute ?? flags.attribute);
  const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
  const contentPaths = flags.content.length > 0 ? flags.content : config.content;

  const [action, kindRaw, oldName, newName] = flags.positionals;
  const validKinds = new Set<StarfallRefactorKind>([
    'template',
    'variant',
    'slot',
    'macro',
    'token',
    'interface',
  ]);
  if (
    action !== 'rename' ||
    !kindRaw ||
    !validKinds.has(kindRaw as StarfallRefactorKind) ||
    !oldName ||
    !newName
  ) {
    console.error(
      'Usage: starfall refactor rename <template|variant|slot|macro|token|interface> <oldName> <newName> [--write] [--json]'
    );
    return 1;
  }

  const { files: templateAbsFiles } = loadStarfallTemplates(rootDir, templatePaths);
  const scannedMarkup = loadScannedMarkup(rootDir, contentPaths);

  const templateEntries = templateAbsFiles
    .map((abs) => {
      try {
        return {
          absPath: abs,
          file: path.relative(rootDir, abs).replace(/\\/g, '/'),
          content: fs.readFileSync(abs, 'utf8'),
        };
      } catch {
        return null;
      }
    })
    .filter((x): x is { absPath: string; file: string; content: string } => x !== null);

  const markupEntries = scannedMarkup.map((m) => ({
    absPath: m.filePath,
    file: path.relative(rootDir, m.filePath).replace(/\\/g, '/'),
    content: m.content,
  }));

  const absLookup = new Map<string, string>();
  for (const e of templateEntries) absLookup.set(e.file, e.absPath);
  for (const e of markupEntries) absLookup.set(e.file, e.absPath);

  const plan = planRenameSymbol({
    kind: kindRaw as StarfallRefactorKind,
    oldName,
    newName,
    templateFiles: templateEntries,
    markupFiles: markupEntries,
    attribute: effectiveAttr,
  });

  if (flags.write) {
    for (const change of plan.files) {
      const abs = absLookup.get(change.file);
      if (abs) {
        fs.writeFileSync(abs, change.after, 'utf8');
      }
    }
  }

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          dryRun: !flags.write,
          kind: plan.kind,
          oldName: plan.oldName,
          newName: plan.newName,
          totalReplacements: plan.totalReplacements,
          changedFiles: plan.changedFiles,
          files: plan.files.map((f) => ({
            file: f.file,
            replacements: f.replacements,
            diff: f.diff,
          })),
        },
        null,
        2
      )
    );
    return 0;
  }

  if (plan.totalReplacements === 0) {
    console.log(`No occurrences of ${kindRaw} "${oldName}" found.`);
    return 0;
  }

  if (flags.write) {
    console.log(
      `Renamed ${kindRaw} "${oldName}" -> "${newName}" (${plan.totalReplacements} replacement(s) across ${plan.changedFiles} file(s)).`
    );
  } else {
    for (const f of plan.files) {
      process.stdout.write(f.diff);
    }
    console.log(
      `Dry run: ${plan.totalReplacements} replacement(s) across ${plan.changedFiles} file(s). Re-run with --write to apply.`
    );
  }
  return 0;
}

export function runVerifyCommand(flags: ParsedCliFlags): number {
  if (rejectUnknownCliFlags(flags)) return 1;
  const { rootDir } = flags;
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const compileOpts = resolveCompileOptionsFromConfig(config, flags);
  const effectiveAttr = compileOpts.attribute ?? 'data-sf';
  const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
  const contentPaths = flags.content.length > 0 ? flags.content : config.content;

  const { source } = loadStarfallTemplates(rootDir, templatePaths);
  const scannedMarkup = loadScannedMarkup(rootDir, contentPaths);
  const ast = parseStarfall(source);
  const compiled = compileStarfallAst(ast, {
    ...compileOpts,
    attribute: effectiveAttr,
    treeShakeTemplates: false,
    content: scannedMarkup.map((m) => m.content),
  });
  const typegen = generateTypesFromAst(ast, { attribute: effectiveAttr, augmentJsx: false });
  const projectTemplates = (
    flags.stdlib ? typegen.schema : typegen.schema.filter((s) => !s.isStdlib)
  ).filter((s) => !s.isAbstract);

  const probe = runHeadlessVerifyProbe(compiled.css, projectTemplates, {
    themes: flags.themesFilter.length > 0 ? flags.themesFilter : undefined,
    contrastThemes: compileOpts.contrastThemes,
    dirs: flags.dirsFilter.length > 0 ? flags.dirsFilter : undefined,
    attribute: effectiveAttr,
    browserPath: flags.browserPath || config.verify?.browser || undefined,
    timeoutMs: flags.timeoutMs ?? config.verify?.timeoutMs,
  });

  if (flags.json) {
    console.log(JSON.stringify(probe, null, 2));
    return probe.ok ? 0 : 1;
  }

  if (probe.skippedReason) {
    console.error(`Starfall verify skipped: ${probe.skippedReason}`);
    return 1;
  }

  for (const s of probe.scenarios) {
    console.log(
      `[${s.ok ? 'PASS' : 'FAIL'}] theme=${s.theme} dir=${s.dir} ${s.viewport.name}(${s.viewport.width}x${s.viewport.height}) overflow=${s.horizontalOverflowPx}px bg=${s.bodyBackground}${s.zeroSizeTemplates.length > 0 ? ` zeroSize=[${s.zeroSizeTemplates.join(', ')}]` : ''}${s.error ? ` error=${s.error}` : ''}`
    );
  }
  return probe.ok ? 0 : 1;
}

export function runLspCommand(flagArgs: string[], rootDir: string): number {
  let targetRoot = rootDir;
  let attribute: string | undefined;
  for (let i = 0; i < flagArgs.length; i++) {
    const arg = flagArgs[i];
    if ((arg === '--root' || arg === '-r') && flagArgs[i + 1]) {
      targetRoot = path.resolve(rootDir, flagArgs[i + 1]);
      i++;
    } else if ((arg === '-a' || arg === '--attr') && flagArgs[i + 1]) {
      attribute = flagArgs[i + 1];
      i++;
    }
  }
  startStarfallLspServer(targetRoot, { attribute });
  return 0;
}

/**
 * Programmatic entry point for the `starfall` CLI (`init`, `build`, `check`, `audit`, `find`,
 * `refactor`, `impact`, `context`, `types`, `format`, `explain`, `schema`, `migrate`, `contrast`,
 * `verify`, and `lsp`), returning the process exit code (`0` on success).
 */
