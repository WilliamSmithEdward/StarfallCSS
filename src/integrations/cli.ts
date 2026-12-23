#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { compileStarfallAst, resolveThemePalettes } from '../core/compiler.js';
import { convertTailwindMarkup, tailwindToTemplate } from '../core/converter.js';
import {
  expandGroupedTokens,
  extractCheckableSpans,
  tokenizeAttributeValue,
} from '../core/extractor.js';
import { formatStarfall, formatUnifiedDiff, StarfallFormatSafetyError } from '../core/formatter.js';
import { parseStarfall } from '../core/parser.js';
import { DEFAULT_THEME_DARK, DEFAULT_THEME_LIGHT } from '../core/theme.js';
import type { RuleStatement, StarfallAST, StarfallDiagnostic } from '../core/types.js';
import {
  analyzeStarfallAttribute,
  auditInlineAttributeContrast,
  auditThemeContrast,
  auditThemeContrastFromAst,
  evaluateContrastPair,
  findAttributeConflicts,
  fixStarfallAttribute,
  generateTypesFromAst,
  inspectStarfallCapabilities,
  inspectStarfallSchema,
  inspectStarfallTemplate,
  validateStarfallAttribute,
  type StarfallAttributeConflict,
} from '../core/typegen.js';
import { deriveAccessibleBrandTokens, parseHexRgb } from '../helper/sf.js';
import {
  collectProjectFiles,
  formatDiagnostic,
  IGNORED_DIRS,
  isStarfallTemplateFile,
  loadScannedMarkup,
  loadStarfallTemplates,
  MARKUP_EXTENSIONS,
  normalizeDiagnosticFile,
  writeStarfallTypesIfChanged,
} from './fs-scan.js';

const STARTER_TEMPLATE = `// StarfallCSS Starter (Twig-inspired declarative CSS)
@import "starfall:ui";

@theme {
  // Set one brand seed color: Starfall auto-derives accessible Light/Dark button & accent tokens!
  $color.primary: #6366f1;
}

@template hero-card extends ui-card {
  @block surface {
    @parent;
    border-color: $color.primary | alpha(40%);
    box-shadow: $color.primary | elevation(md);
  }
}
`;

function printHelp(): void {
  console.log(
    [
      'StarfallCSS CLI',
      '',
      'Commands:',
      '  starfall init [file.sf.css]          Create a zero-boilerplate starter .sf.css file',
      '  starfall build [--watch] [--json]    Compile .sf.css templates & markup tokens (zero-config ready)',
      '  starfall check [--fix] [--strict] [--json] Validate (and optionally auto-fix) templates & data-sf typos',
      '  starfall format [paths...] [--check] [--diff] [--json] Format (or check formatting of) .sf.css / .sf files',
      '  starfall explain "<data-sf>" [--json] [--css] Explain @layer tiers, conflicts, auto-fix & compiled CSS',
      '  starfall schema [name] [--json] [--stdlib] [--capabilities] Inspect templates, CSS, or compiler vocabulary',
      '  starfall migrate [path] [--write] [--json] [--template <name> "<classes>"] Convert Tailwind to data-sf or @template',
      '  starfall contrast <fg> <bg> | --brand <hex> | --theme [--json] Check WCAG 2.1 contrast or audit @theme tokens',
      '',
      'Options:',
      '  -t, --templates <path>   Path to .sf or .sf.css template file (auto-discovered when omitted)',
      '  -c, --content <path>     Directory or file to scan for markup tokens (default: .)',
      '  -o, --out <path>         Output CSS file path (default: starfall.css)',
      '  -d, --types <path>       Optional output .d.ts file path for TypeScript autocomplete',
      '  -a, --attr <name>        HTML attribute name (default: data-sf)',
      '  -w, --watch              Watch templates & markup files for instant rebuilds (starfall build)',
      '      --fix                Auto-repair unambiguous typo tokens in markup files (starfall check)',
      '      --strict             Fail `starfall check` on same-scope conflicts and WCAG @theme contrast failures',
      '      --check              Check .sf.css / .sf formatting without writing; exit 1 if changes needed (`starfall format`)',
      '      --diff               Print unified diff of formatting changes without writing (`starfall format`)',
      '      --indent <n>         Spaces per indentation level for `starfall format` (default: 2)',
      '      --crlf               Emit CRLF line endings in `starfall format` (default: LF)',
      '      --json               Emit machine-readable JSON output (build / check / format / explain / schema / migrate / contrast)',
      '      --stdlib             Include built-in starfall:ui stdlib templates in `starfall schema`',
      '      --capabilities       Emit built-in layers, breakpoints, states, pipes & utility keys (`starfall schema`)',
      '      --template <name>    Refactor a Tailwind class string into a Twig-style `@template` (`starfall migrate`)',
      '      --css                Print compiled CSS output in `starfall explain`',
      '  -h, --help               Display this help message',
    ].join('\n')
  );
}

interface ParsedCliFlags {
  templates: string[];
  content: string[];
  out: string;
  types: string;
  attribute: string;
  watch: boolean;
  fix: boolean;
  strict: boolean;
  json: boolean;
  stdlib: boolean;
  css: boolean;
  capabilities: boolean;
  positionals: string[];
  rootDir: string;
}

function parseFlags(args: string[], rootDir: string): ParsedCliFlags {
  const templates: string[] = [];
  const content: string[] = [];
  const positionals: string[] = [];
  let out = 'starfall.css';
  let types = '';
  let attribute = 'data-sf';
  let watch = false;
  let fix = false;
  let strict = false;
  let json = false;
  let stdlib = false;
  let css = false;
  let capabilities = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const next = args[i + 1];
    if (arg === '-t' || arg === '--templates') {
      if (next !== undefined) {
        templates.push(next);
        i++;
      }
    } else if (arg === '-c' || arg === '--content') {
      if (next !== undefined) {
        content.push(next);
        i++;
      }
    } else if (arg === '-o' || arg === '--out') {
      if (next !== undefined) {
        out = next;
        i++;
      }
    } else if (arg === '-d' || arg === '--types') {
      if (next !== undefined) {
        types = next;
        i++;
      }
    } else if (arg === '-a' || arg === '--attr') {
      if (next !== undefined) {
        attribute = next;
        i++;
      }
    } else if (arg === '-w' || arg === '--watch') {
      watch = true;
    } else if (arg === '--fix') {
      fix = true;
    } else if (arg === '--strict') {
      strict = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--stdlib') {
      stdlib = true;
    } else if (arg === '--css') {
      css = true;
    } else if (arg === '--capabilities') {
      capabilities = true;
    } else {
      positionals.push(arg);
    }
  }

  return {
    templates,
    content,
    out,
    types,
    attribute,
    watch,
    fix,
    strict,
    json,
    stdlib,
    css,
    capabilities,
    positionals,
    rootDir,
  };
}

function createLineCounter(source: string): (index: number) => number {
  let cursor = 0;
  let line = 1;
  return (index: number): number => {
    let start = index;
    while (start < source.length && /\s/.test(source[start])) {
      start++;
    }
    if (start < cursor) {
      cursor = 0;
      line = 1;
    }
    while (cursor < start && cursor < source.length) {
      if (source.charCodeAt(cursor) === 10) line++;
      cursor++;
    }
    return line;
  };
}

function runInitCommand(flagArgs: string[], rootDir: string): number {
  const flags = parseFlags(flagArgs, rootDir);
  const relTarget = flags.positionals[0] || 'starfall.sf.css';
  const absTarget = path.resolve(rootDir, relTarget);
  fs.mkdirSync(path.dirname(absTarget), { recursive: true });
  try {
    fs.writeFileSync(absTarget, STARTER_TEMPLATE, { encoding: 'utf8', flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
      console.log(`Starter file already exists: ${relTarget}`);
      return 0;
    }
    throw err;
  }
  console.log(`Created ${relTarget} (run "npx starfall build" or add starfallVite() to compile).`);
  return 0;
}

function runExplainCommand(flagArgs: string[], rootDir: string): number {
  const restFlags = parseFlags(flagArgs, rootDir);
  const attrString = restFlags.positionals.join(' ');
  const { source } = loadStarfallTemplates(rootDir, restFlags.templates);
  const analysis = analyzeStarfallAttribute(attrString, source, {
    attribute: restFlags.attribute,
  });
  if (restFlags.json) {
    console.log(JSON.stringify(analysis, null, 2));
  } else {
    for (const item of analysis.tokens) {
      console.log(`[${item.layer}] ${item.token} -> ${item.detail}`);
    }
    for (const conflict of analysis.conflicts) {
      console.warn(
        `[conflict] ${conflict.property} (${conflict.scope}): ${conflict.tokens.join(', ')} (winner: ${conflict.winner})`
      );
    }
    if (analysis.fixed) {
      console.log(`Suggested fix: ${analysis.fixed}`);
    }
    if (restFlags.css && analysis.css) {
      console.log(`\n${analysis.css}`);
    }
  }
  return analysis.ok ? 0 : 1;
}

function runSchemaCommand(flagArgs: string[], rootDir: string): number {
  const schemaFlags = parseFlags(flagArgs, rootDir);
  const targetName = schemaFlags.positionals[0] ?? '';

  if (schemaFlags.capabilities && !targetName) {
    const caps = inspectStarfallCapabilities();
    if (schemaFlags.json) {
      console.log(JSON.stringify(caps, null, 2));
    } else {
      console.log(`Layers: ${caps.layers.join(' -> ')}`);
      console.log(
        `Breakpoints: ${Object.keys(caps.breakpoints)
          .map((b) => `@${b}`)
          .join(', ')}`
      );
      console.log(
        `Containers: ${Object.keys(caps.containers)
          .map((c) => `@${c}`)
          .join(', ')}`
      );
      console.log(`States (${caps.states.length}): ${caps.states.join(', ')}`);
      console.log(`Pipe filters (${caps.pipes.length}): ${caps.pipes.join(', ')}`);
      console.log(`Utility keys (${caps.utilityKeys.length}): ${caps.utilityKeys.join(', ')}`);
    }
    return 0;
  }

  const { source } = loadStarfallTemplates(rootDir, schemaFlags.templates);
  if (targetName) {
    const inspected = inspectStarfallTemplate(targetName, source, {
      attribute: schemaFlags.attribute,
    });
    if (schemaFlags.json) {
      console.log(JSON.stringify(inspected, null, 2));
    } else if (!inspected.found) {
      console.error(
        `Unknown template "${targetName}".${inspected.suggestion ? ` Did you mean "${inspected.suggestion}"?` : ''}`
      );
    } else {
      const tpl = inspected.template!;
      console.log(`Template: ${tpl.name}${tpl.extends ? ` extends ${tpl.extends}` : ''}`);
      if (tpl.params.length > 0) console.log(`  params: ${tpl.params.join(', ')}`);
      if (tpl.variants.length > 0) console.log(`  variants: ${tpl.variants.join(', ')}`);
      if (tpl.blocks.length > 0) console.log(`  blocks: ${tpl.blocks.join(', ')}`);
      if (tpl.slots.length > 0) console.log(`  slots: ${tpl.slots.join(', ')}`);
      if (tpl.vars.length > 0) console.log(`  vars: ${tpl.vars.join(', ')}`);
      if (inspected.css) console.log(`\n${inspected.css}`);
    }
    return inspected.found ? 0 : 1;
  }

  const schema = inspectStarfallSchema(source, { includeStdlib: schemaFlags.stdlib });
  if (schemaFlags.json) {
    console.log(JSON.stringify(schema, null, 2));
  } else {
    console.log(
      `Templates (${schema.templates.length}${schemaFlags.stdlib ? ', including starfall:ui' : ', project only; pass --stdlib for starfall:ui'}):`
    );
    for (const tpl of schema.templates) {
      const parts: string[] = [];
      if (tpl.extends) parts.push(`extends ${tpl.extends}`);
      if (tpl.params.length > 0) parts.push(`params(${tpl.params.join(', ')})`);
      if (tpl.variants.length > 0) parts.push(`variants: ${tpl.variants.join(', ')}`);
      if (tpl.blocks.length > 0) parts.push(`blocks: ${tpl.blocks.join(', ')}`);
      if (tpl.slots.length > 0) parts.push(`slots: ${tpl.slots.join(', ')}`);
      console.log(`  - ${tpl.name}${parts.length > 0 ? ` (${parts.join(' | ')})` : ''}`);
    }
    if (schema.macros.length > 0) {
      console.log(`Macros (${schema.macros.length}):`);
      for (const m of schema.macros) {
        const sig = m.params
          .map((p) => (p.defaultValue ? `${p.name}: ${p.defaultValue}` : p.name))
          .join(', ');
        console.log(`  - ${m.name}(${sig})`);
      }
    }
    const defaultTokens = Object.keys(schema.themeTokens.default).length;
    const lightTokens = Object.keys(schema.themeTokens.light).length;
    const darkTokens = Object.keys(schema.themeTokens.dark).length;
    console.log(`Theme tokens: ${defaultTokens} default, ${lightTokens} light, ${darkTokens} dark`);
    console.log(`Layers: ${schema.layers.join(' -> ')}`);
  }
  return 0;
}

function runMigrateCommand(flagArgs: string[], rootDir: string): number {
  const writeInPlace = flagArgs.includes('--write') || flagArgs.includes('-w');
  const jsonOutput = flagArgs.includes('--json');
  const tplFlagIdx = flagArgs.indexOf('--template');
  if (tplFlagIdx !== -1) {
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

  const targetArgs = flagArgs.filter((a) => !a.startsWith('-'));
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
    const migrated = convertTailwindMarkup(content);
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

function runCheckCommand(flags: ParsedCliFlags): number {
  const { rootDir } = flags;
  const { files: templateFiles, source: templateSource } = loadStarfallTemplates(
    rootDir,
    flags.templates
  );
  const scannedMarkup = loadScannedMarkup(rootDir, flags.content);
  const templateAst = parseStarfall(templateSource);
  const compiled = compileStarfallAst(templateAst, {
    attribute: flags.attribute,
    content: scannedMarkup.map((m) => m.content),
  });
  const typegen = generateTypesFromAst(templateAst, {
    attribute: flags.attribute,
    augmentJsx: false,
  });

  const collectedDiagnostics: StarfallDiagnostic[] = [];
  const collectedConflicts: Array<StarfallAttributeConflict & { file: string; line: number }> = [];
  const appliedReplacements: Array<{ file: string; line: number; from: string; to: string }> = [];
  let fixedCount = 0;
  let fixedFiles = 0;

  for (const diag of compiled.diagnostics) {
    const normalized: StarfallDiagnostic = {
      ...diag,
      file: normalizeDiagnosticFile(diag.file, rootDir),
    };
    collectedDiagnostics.push(normalized);
    if (!flags.json) {
      console.warn(formatDiagnostic(diag, rootDir, 'template'));
    }
  }

  const escapedAttr = flags.attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const staticAttrRe = new RegExp(`((?:^|\\s)${escapedAttr}\\s*=\\s*)(?:"([^"]*)"|'([^']*)')`, 'g');

  const palettes = flags.strict ? resolveThemePalettes(templateAst) : null;

  const templateHasHoverLift = (
    ast: StarfallAST,
    tplName: string,
    visited = new Set<string>()
  ): boolean => {
    if (visited.has(tplName) || !Object.hasOwn(ast.templates, tplName)) return false;
    visited.add(tplName);
    const tpl = ast.templates[tplName];
    for (const st of tpl.states) {
      if (st.name === 'hover') {
        for (const s of st.statements) {
          if (
            s.kind === 'declaration' &&
            s.property.toLowerCase() === 'transform' &&
            s.value.toLowerCase().includes('translatey')
          ) {
            return true;
          }
        }
      }
    }
    return tpl.extends ? templateHasHoverLift(ast, tpl.extends, visited) : false;
  };

  const stmtSetsPointer = (stmts: RuleStatement[]): boolean =>
    stmts.some(
      (s) =>
        (s.kind === 'declaration' &&
          s.property.toLowerCase() === 'cursor' &&
          s.value.trim().toLowerCase() === 'pointer') ||
        (s.kind === 'apply' && s.tokens.some((t) => t === 'pointer' || t === 'cursor:pointer'))
    );

  const templateHasPointer = (
    ast: StarfallAST,
    tplName: string,
    visited = new Set<string>()
  ): boolean => {
    if (visited.has(tplName) || !Object.hasOwn(ast.templates, tplName)) return false;
    visited.add(tplName);
    const tpl = ast.templates[tplName];
    if (stmtSetsPointer(tpl.baseStatements)) return true;
    for (const bName of tpl.blockOrder) {
      if (tpl.blocks[bName] && stmtSetsPointer(tpl.blocks[bName].statements)) return true;
    }
    for (const u of tpl.uses) {
      if (templateHasPointer(ast, u, visited)) return true;
    }
    return tpl.extends ? templateHasPointer(ast, tpl.extends, visited) : false;
  };

  for (const { filePath, content } of scannedMarkup) {
    const ext = path.extname(filePath).toLowerCase();
    const isScriptOnly = ext === '.ts' || ext === '.js';
    const relFile = path.relative(rootDir, filePath);
    let activeContent = content;

    if (flags.fix && !isScriptOnly) {
      let fileChanged = false;
      const getFixLine = createLineCounter(activeContent);
      const updatedContent = activeContent.replace(
        staticAttrRe,
        (fullMatch, prefix: string, dqVal?: string, sqVal?: string, offset?: number) => {
          const quote = dqVal !== undefined ? '"' : "'";
          const rawAttr = dqVal ?? sqVal ?? '';
          if (rawAttr.includes('{') || rawAttr.includes('<%')) return fullMatch;

          const repaired = fixStarfallAttribute(rawAttr, typegen);
          if (repaired.replacements.length > 0) {
            fileChanged = true;
            fixedCount += repaired.replacements.length;
            const ln = getFixLine(typeof offset === 'number' ? offset : 0);
            for (const r of repaired.replacements) {
              appliedReplacements.push({ file: relFile, line: ln, from: r.from, to: r.to });
            }
            return `${prefix}${quote}${repaired.fixed}${quote}`;
          }
          return fullMatch;
        }
      );

      if (fileChanged) {
        fixedFiles++;
        activeContent = updatedContent;
        fs.writeFileSync(filePath, updatedContent, 'utf8');
      }
    }

    const seenFileLineToken = new Set<string>();
    const getSpanLine = createLineCounter(activeContent);
    const spans = extractCheckableSpans(activeContent, flags.attribute);
    for (const span of spans) {
      const ln = getSpanLine(span.offset);
      const attrDiags = validateStarfallAttribute(span.attrValue, typegen, {
        file: relFile,
        line: ln,
      });
      for (const d of attrDiags) {
        const dedupeKey = `${ln}:${d.token ?? d.message}`;
        if (seenFileLineToken.has(dedupeKey)) continue;
        seenFileLineToken.add(dedupeKey);
        collectedDiagnostics.push(d);
        if (!flags.json) {
          console.warn(`[${relFile}:${ln}] ${d.message}`);
        }
      }
      if (span.isStaticAttribute) {
        for (const conflict of findAttributeConflicts(span.attrValue)) {
          collectedConflicts.push({ file: relFile, line: ln, ...conflict });
          if (flags.strict && !flags.json) {
            console.warn(
              `[${relFile}:${ln}] Conflict on ${conflict.property} (${conflict.scope}): ${conflict.tokens.join(', ')} (winner: ${conflict.winner})`
            );
          }
        }

        if (flags.strict && palettes) {
          for (const d of auditInlineAttributeContrast(span.attrValue, palettes, {
            file: relFile,
            line: ln,
          })) {
            collectedDiagnostics.push(d);
            if (!flags.json) console.warn(`[${relFile}:${ln}] ${d.message}`);
          }

          if (span.hostTag) {
            const expanded = tokenizeAttributeValue(span.attrValue).flatMap((t) =>
              expandGroupedTokens(t)
            );
            const usedTemplates = expanded
              .map((t) => t.split('(')[0])
              .filter((t) => Object.hasOwn(templateAst.templates, t));
            const hasPointerToken =
              expanded.some(
                (t) =>
                  t === 'pointer' ||
                  t === 'cursor:pointer' ||
                  t === 'cursor:not-allowed' ||
                  t === 'cursor:default'
              ) || usedTemplates.some((t) => templateHasPointer(templateAst, t));

            if (
              span.hostTag === 'button' &&
              !hasPointerToken &&
              !expanded.some((t) => t.startsWith('@'))
            ) {
              const diag: StarfallDiagnostic = {
                level: 'warning',
                code: 'SF_INTERACTIVE_A11Y',
                token: 'pointer',
                file: relFile,
                line: ln,
                suggestion: 'pointer',
                message: `<button> at ${relFile}:${ln} has no pointer cursor utility or button template. Add "pointer" or extend "ui-btn".`,
              };
              collectedDiagnostics.push(diag);
              if (!flags.json) console.warn(`[${relFile}:${ln}] ${diag.message}`);
            }

            if ((span.hostTag === 'div' || span.hostTag === 'section') && !hasPointerToken) {
              const head = span.hostTagHead ?? '';
              const isInteractiveHost =
                /\brole\s*=\s*["']button["']/i.test(head) || /\btabindex\s*=/i.test(head);
              if (!isInteractiveHost) {
                const liftTpl = usedTemplates.find((t) => templateHasHoverLift(templateAst, t));
                if (liftTpl) {
                  const diag: StarfallDiagnostic = {
                    level: 'warning',
                    code: 'SF_INTERACTIVE_A11Y',
                    token: liftTpl,
                    file: relFile,
                    line: ln,
                    message: `Static <${span.hostTag}> uses hover-lift template "${liftTpl}" without being a link/button or declaring role="button"/tabindex. Use a non-lifting card template or convert to <a>/<button>.`,
                  };
                  collectedDiagnostics.push(diag);
                  if (!flags.json) console.warn(`[${relFile}:${ln}] ${diag.message}`);
                }
              }
            }
          }
        }
      }
    }
  }

  if (flags.strict) {
    const contrastAudit = auditThemeContrastFromAst(templateAst);
    for (const check of contrastAudit.checks) {
      if (!check.aaNormal) {
        const diag: StarfallDiagnostic = {
          level: 'warning',
          code: 'SF_CONTRAST_FAILURE',
          token: `[${check.mode}] ${check.pair}`,
          suggestion: check.suggestedFg,
          message: `WCAG AA contrast failure in @theme ${check.mode} for "${check.pair}" (${check.fg} on ${check.bg}: ${check.ratio}:1 < 4.5:1).${check.suggestedFg ? ` Suggested fg: ${check.suggestedFg}.` : ''}`,
        };
        collectedDiagnostics.push(diag);
        if (!flags.json) {
          console.warn(`[theme:${check.mode}] ${diag.message}`);
        }
      }
    }
  }

  const issueCount = collectedDiagnostics.length;
  const failedStrict = flags.strict && collectedConflicts.length > 0;
  const ok = issueCount === 0 && !failedStrict;

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ok,
          templateFiles: templateFiles.length,
          scannedFiles: scannedMarkup.length,
          fixedCount,
          fixedFiles,
          replacements: appliedReplacements,
          conflicts: collectedConflicts,
          diagnostics: collectedDiagnostics,
        },
        null,
        2
      )
    );
    return ok ? 0 : 1;
  }

  if (flags.fix && fixedCount > 0) {
    console.log(`Auto-fixed ${fixedCount} typo(s) across ${fixedFiles} file(s).`);
  }

  if (ok) {
    console.log(
      `Starfall check passed: 0 warnings across ${templateFiles.length} template file(s) and ${scannedMarkup.length} scanned file(s).`
    );
    return 0;
  }
  return 1;
}

function runBuildCommand(flags: ParsedCliFlags): number {
  const { rootDir } = flags;
  const resolvedOut = path.resolve(rootDir, flags.out);
  const resolvedDts = flags.types ? path.resolve(rootDir, flags.types) : '';

  const runSingleBuild = (isRebuild: boolean = false) => {
    const t0 = performance.now();
    const { source: templateSource } = loadStarfallTemplates(rootDir, flags.templates);
    const scannedMarkup = loadScannedMarkup(rootDir, flags.content);
    const templateAst = parseStarfall(templateSource);
    const compiled = compileStarfallAst(templateAst, {
      attribute: flags.attribute,
      content: scannedMarkup.map((m) => m.content),
    });

    if (!flags.json) {
      for (const diag of compiled.diagnostics) {
        console.warn(`[starfall] ${formatDiagnostic(diag, rootDir)}`);
      }
    }

    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    fs.writeFileSync(resolvedOut, compiled.css, 'utf8');

    let typegenCount = 0;
    if (flags.types) {
      const typegen = writeStarfallTypesIfChanged(
        rootDir,
        flags.types,
        templateAst,
        flags.attribute
      );
      if (typegen) {
        typegenCount = typegen.schema.length;
        if (!isRebuild && !flags.json) {
          console.log(
            `Generated TypeScript definitions for ${typegen.schema.length} template(s) -> ${flags.types}`
          );
        }
      }
    }

    const ms = Math.round(performance.now() - t0);
    if (flags.json && !isRebuild) {
      console.log(
        JSON.stringify(
          {
            ok: compiled.diagnostics.length === 0,
            out: flags.out,
            types: flags.types || undefined,
            typegenTemplates: flags.types ? typegenCount : undefined,
            emittedTemplates: compiled.emittedTemplates,
            matchedUtilities: compiled.matchedUtilities,
            durationMs: ms,
            diagnostics: compiled.diagnostics.map((d) => ({
              ...d,
              file: normalizeDiagnosticFile(d.file, rootDir),
            })),
          },
          null,
          2
        )
      );
      return;
    }

    if (isRebuild) {
      console.log(
        `[watch] Recompiled ${compiled.emittedTemplates.length} template(s) and ${compiled.matchedUtilities.length} utility token(s) -> ${flags.out} (${ms}ms)`
      );
    } else {
      console.log(
        `Compiled ${compiled.emittedTemplates.length} template(s) and ${compiled.matchedUtilities.length} utility token(s) -> ${flags.out}`
      );
    }
  };

  runSingleBuild(false);

  if (flags.watch) {
    console.log(`Watching ${rootDir} for Starfall template and markup changes...`);
    let timer: ReturnType<typeof setTimeout> | null = null;
    fs.watch(rootDir, { recursive: true }, (_event, filename) => {
      if (!filename) return;
      const absChanged = path.resolve(rootDir, filename);
      if (absChanged === resolvedOut || (resolvedDts && absChanged === resolvedDts)) return;
      const pathParts = filename.split(/[\\/]/);
      if (
        pathParts.some((seg) => IGNORED_DIRS.has(seg) || (seg.startsWith('.') && seg.length > 1))
      ) {
        return;
      }
      if (filename.endsWith('.d.ts')) return;
      const ext = path.extname(filename).toLowerCase();
      if (!isStarfallTemplateFile(filename) && !MARKUP_EXTENSIONS.has(ext)) return;

      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        try {
          runSingleBuild(true);
        } catch (err) {
          console.error('[watch]', err);
        }
      }, 60);
    });
  }

  return 0;
}

function runContrastCommand(flagArgs: string[], rootDir: string): number {
  const jsonOutput = flagArgs.includes('--json');

  if (flagArgs.includes('--theme')) {
    const flags = parseFlags(flagArgs, rootDir);
    const { source } = loadStarfallTemplates(rootDir, flags.templates);
    const audit = auditThemeContrast(source);
    if (jsonOutput) {
      console.log(JSON.stringify(audit, null, 2));
    } else {
      for (const c of audit.checks) {
        console.log(
          `[${c.mode}] ${c.pair} (${c.fg} on ${c.bg}): ${c.ratio}:1 (${c.aaNormal ? 'PASS' : 'FAIL'})${c.suggestedFg ? ` -> suggested fg: ${c.suggestedFg}` : ''}`
        );
      }
    }
    return audit.ok ? 0 : 1;
  }

  const brandIdx = flagArgs.indexOf('--brand');
  if (brandIdx !== -1) {
    const seed = flagArgs[brandIdx + 1] ?? '';
    if (!seed || !parseHexRgb(seed)) {
      console.error('Usage: starfall contrast --brand <#hex> [--json]');
      return 1;
    }
    const light = deriveAccessibleBrandTokens(
      seed,
      DEFAULT_THEME_LIGHT['color.surface-2'],
      'light',
      true
    );
    const dark = deriveAccessibleBrandTokens(
      seed,
      DEFAULT_THEME_DARK['color.surface-2'],
      'dark',
      true
    );
    if (jsonOutput) {
      console.log(JSON.stringify({ seed, light, dark }, null, 2));
    } else {
      console.log(`Brand seed: ${seed}`);
      console.log(
        `  light -> primary: ${light.primary}, brand: ${light.brand}, on-brand: ${light.onBrand}`
      );
      console.log(
        `  dark  -> primary: ${dark.primary}, brand: ${dark.brand}, on-brand: ${dark.onBrand}`
      );
    }
    return 0;
  }

  const positional = flagArgs.filter((a) => !a.startsWith('-'));
  const [fg = '', bg = ''] = positional;
  const evaluated = evaluateContrastPair(fg, bg);
  if (!evaluated) {
    console.error(
      'Usage: starfall contrast <#fgHex> <#bgHex> [--json] | --brand <#hex> [--json] | --theme [--json]'
    );
    return 1;
  }

  if (jsonOutput) {
    console.log(JSON.stringify(evaluated, null, 2));
  } else {
    console.log(
      `${evaluated.fg} on ${evaluated.bg}: ${evaluated.ratio}:1 (AA normal: ${evaluated.aaNormal ? 'PASS' : 'FAIL'}, AA large: ${evaluated.aaLarge ? 'PASS' : 'FAIL'}, AAA: ${evaluated.aaaNormal ? 'PASS' : 'FAIL'})${evaluated.suggestedFg ? ` -> suggested fg: ${evaluated.suggestedFg}` : ''}`
    );
  }
  return evaluated.aaNormal ? 0 : 1;
}

function runFormatCommand(flagArgs: string[], rootDir: string): number {
  let checkOnly = false;
  let diffOnly = false;
  let jsonOutput = false;
  let indentSize = 2;
  let lineEnding: 'lf' | 'crlf' = 'lf';
  const targets: string[] = [];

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
    } else if (!arg.startsWith('-')) {
      targets.push(path.resolve(rootDir, arg));
    }
  }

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

/**
 * Programmatic entry point for the `starfall` CLI (`init`, `build`, `check`, `format`,
 * `explain`, `schema`, `migrate`, and `contrast`), returning the process exit code (`0` on success).
 */
export function runCli(
  argv: string[] = process.argv.slice(2),
  rootDir: string = process.cwd()
): number {
  if (argv.includes('-h') || argv.includes('--help')) {
    printHelp();
    return 0;
  }

  const subcommand = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'build';
  const flagArgs = argv[0] && !argv[0].startsWith('-') ? argv.slice(1) : argv;

  switch (subcommand) {
    case 'init':
      return runInitCommand(flagArgs, rootDir);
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
    case 'check':
      return runCheckCommand(parseFlags(flagArgs, rootDir));
    case 'build':
      return runBuildCommand(parseFlags(flagArgs, rootDir));
    default:
      console.error(
        `Unknown subcommand "${subcommand}". Expected "init", "build", "check", "format", "explain", "schema", "migrate", or "contrast".`
      );
      printHelp();
      return 1;
  }
}

const invokedFile = process.argv[1] ? path.basename(process.argv[1]) : '';
if (invokedFile === 'cli.js' || invokedFile === 'cli.ts' || invokedFile === 'starfall') {
  process.exitCode = runCli();
}
