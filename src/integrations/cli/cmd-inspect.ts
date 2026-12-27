import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeSymbolImpact,
  computeResolvedStyles,
  extractElementContextAtLine,
  generateCompactAgentContext,
} from '../../core/agent-tools.js';
import { findMatchingAbstractions } from '../../core/dry-engine.js';
import { parseStarfall } from '../../core/parser.js';
import { DEFAULT_THEME_DARK, DEFAULT_THEME_LIGHT } from '../../core/theme.js';
import {
  analyzeStarfallAttribute,
  auditThemeContrast,
  evaluateContrastPair,
  generateStrictStarfallTypes,
  inspectStarfallCapabilities,
  inspectStarfallSchema,
  inspectStarfallTemplate,
} from '../../core/typegen.js';
import { deriveAccessibleBrandTokens, parseHexRgb } from '../../helper/sf.js';
import { loadStarfallConfig, resolveContrastThemes } from '../config.js';
import {
  loadScannedMarkup,
  loadStarfallTemplates,
  normalizeDiagnosticFile,
  normalizeLineEndings,
} from '../fs-scan.js';
import {
  parseFlags,
  rejectUnknownCliFlags,
  rejectUnknownOptionList,
  type ParsedCliFlags,
} from './flags.js';

function parseAtLocationFlag(raw: string): { file: string; line: number } | null {
  const trimmed = raw.trim();
  const lastColon = trimmed.lastIndexOf(':');
  if (lastColon <= 0 || lastColon === trimmed.length - 1) return null;
  const linePart = trimmed.slice(lastColon + 1);
  if (!/^\d+$/.test(linePart)) return null;
  const lineNum = Number.parseInt(linePart, 10);
  if (lineNum < 1) return null;
  return { file: trimmed.slice(0, lastColon), line: lineNum };
}

export function runExplainCommand(flagArgs: string[], rootDir: string): number {
  const restFlags = parseFlags(flagArgs, rootDir);
  if (rejectUnknownOptionList(restFlags.unknownFlags.filter((f) => f.startsWith('--')))) {
    return 1;
  }
  const { config } = loadStarfallConfig(rootDir, restFlags.configPath || undefined);
  const effectiveAttr = restFlags.attributeSpecified
    ? restFlags.attribute
    : (config.attribute ?? restFlags.attribute);
  const templatePaths = restFlags.templates.length > 0 ? restFlags.templates : config.templates;
  const { source } = loadStarfallTemplates(rootDir, templatePaths);
  const ast = parseStarfall(source);

  let attrString = restFlags.positionals.join(' ');
  let parentTemplates: string[] = [];
  let tagName: string | undefined;
  let resolvedLocation: { file: string; line: number } | undefined;

  if (restFlags.atLocation) {
    const parsedAt = parseAtLocationFlag(restFlags.atLocation);
    if (!parsedAt) {
      console.error('Usage: starfall explain --at <file>:<line> [--computed] [--json]');
      return 1;
    }
    const absFile = path.resolve(rootDir, parsedAt.file);
    let fileContent: string;
    try {
      fileContent = fs.readFileSync(absFile, 'utf8');
    } catch {
      console.error(`File not found: ${parsedAt.file}`);
      return 1;
    }
    const knownTemplates = new Set(Object.keys(ast.templates));
    const ctx = extractElementContextAtLine(
      fileContent,
      parsedAt.line,
      effectiveAttr,
      knownTemplates
    );
    if (!ctx) {
      console.error(`No ${effectiveAttr} attribute found at ${parsedAt.file}:${parsedAt.line}.`);
      return 1;
    }
    attrString = ctx.attrValue;
    parentTemplates = ctx.parentTemplates;
    tagName = ctx.tagName;
    resolvedLocation = {
      file: path.relative(rootDir, absFile).replace(/\\/g, '/'),
      line: parsedAt.line,
    };
  }

  const analysis = analyzeStarfallAttribute(attrString, source, {
    attribute: effectiveAttr,
  });
  const includeComputed = restFlags.computed || Boolean(resolvedLocation);
  const computed = includeComputed
    ? computeResolvedStyles(attrString, ast, {
        parentTemplates,
        tagName,
        includeDefaultDarkTheme:
          restFlags.includeDefaultDarkTheme ?? config.includeDefaultDarkTheme,
      })
    : undefined;

  if (restFlags.json) {
    console.log(
      JSON.stringify(
        {
          ...analysis,
          ...(resolvedLocation ? { location: resolvedLocation, tagName } : {}),
          ...(computed ? { computed } : {}),
        },
        null,
        2
      )
    );
  } else {
    if (resolvedLocation) {
      const parentSummary =
        parentTemplates.length > 0 ? ` (parents: ${parentTemplates.join(' > ')})` : '';
      console.log(
        `Element at ${resolvedLocation.file}:${resolvedLocation.line}${tagName ? ` <${tagName}>` : ''}${parentSummary}: ${effectiveAttr}="${attrString}"`
      );
    }
    for (const item of analysis.tokens) {
      console.log(`[${item.layer}] ${item.token} -> ${item.detail}`);
    }
    for (const conflict of analysis.conflicts) {
      console.warn(
        `[conflict] ${conflict.property} (${conflict.scope}): ${conflict.tokens.join(', ')} (winner: ${conflict.winner})`
      );
    }
    if (computed) {
      console.log(`\nComputed styles (${computed.properties.length} properties):`);
      for (const prop of computed.properties) {
        const themeNote =
          prop.lightValue || prop.darkValue
            ? ` [light: ${prop.lightValue ?? prop.value}${prop.darkValue && prop.darkValue !== prop.lightValue ? `, dark: ${prop.darkValue}` : ''}]`
            : '';
        const overrideNote =
          prop.overridden.length > 0
            ? ` (overrides ${prop.overridden.map((o) => `${o.value} @ sf.${o.layer}`).join(', ')})`
            : '';
        console.log(
          `  ${prop.property}: ${prop.value}${themeNote}  <- sf.${prop.layer} (${prop.source})${overrideNote}`
        );
      }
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

export function runTypesCommand(flagArgs: string[], rootDir: string): number {
  const flags = parseFlags(flagArgs, rootDir);
  if (rejectUnknownCliFlags(flags)) return 1;
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const effectiveAttr = flags.attributeSpecified
    ? flags.attribute
    : (config.attribute ?? flags.attribute);
  const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
  const { source } = loadStarfallTemplates(rootDir, templatePaths);
  const ast = parseStarfall(source);
  const generated = generateStrictStarfallTypes(ast, {
    includeStdlib: flags.stdlib,
    augmentHelper: flags.augmentHelper ?? config.augmentHelper,
    augmentJsx: flags.augmentJsx ?? config.augmentJsx,
    attribute: effectiveAttr,
  });

  const relOut = flags.outSpecified
    ? flags.out
    : flags.types || config.types || flags.positionals[0] || 'starfall-types.d.ts';
  const absOut = path.resolve(rootDir, relOut);

  if (flags.check) {
    let existing = '';
    let exists = true;
    try {
      existing = fs.readFileSync(absOut, 'utf8');
    } catch {
      exists = false;
    }
    const upToDate =
      exists && normalizeLineEndings(existing) === normalizeLineEndings(generated.dts);
    if (flags.json) {
      console.log(
        JSON.stringify(
          {
            ok: upToDate,
            out: relOut,
            exists,
            stale: !upToDate,
            templates: generated.templates,
            tokens: generated.tokens,
          },
          null,
          2
        )
      );
    } else if (upToDate) {
      console.log(
        `Starfall types check passed: ${relOut} is up to date (${generated.templates.length} template(s), ${generated.tokens.length} token(s)).`
      );
    } else {
      console.error(
        exists
          ? `Starfall types check failed: ${relOut} is stale. Run "npx starfall types --out ${relOut}" to regenerate.`
          : `Starfall types check failed: ${relOut} does not exist. Run "npx starfall types --out ${relOut}" to generate.`
      );
    }
    return upToDate ? 0 : 1;
  }

  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  fs.writeFileSync(absOut, generated.dts, 'utf8');
  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          out: relOut,
          templates: generated.templates,
          tokens: generated.tokens,
        },
        null,
        2
      )
    );
  } else {
    console.log(
      `Generated strict Starfall TypeScript types (${generated.templates.length} template(s), ${generated.tokens.length} token(s)) -> ${relOut}`
    );
  }
  return 0;
}

export function runSchemaCommand(flagArgs: string[], rootDir: string): number {
  const schemaFlags = parseFlags(flagArgs, rootDir);
  if (rejectUnknownCliFlags(schemaFlags)) return 1;
  const { config } = loadStarfallConfig(rootDir, schemaFlags.configPath || undefined);
  const effectiveAttr = schemaFlags.attributeSpecified
    ? schemaFlags.attribute
    : (config.attribute ?? schemaFlags.attribute);
  const templatePaths = schemaFlags.templates.length > 0 ? schemaFlags.templates : config.templates;
  const targetName = schemaFlags.positionals[0] ?? '';

  if (schemaFlags.ts) {
    const { source } = loadStarfallTemplates(rootDir, templatePaths);
    const generated = generateStrictStarfallTypes(source, {
      includeStdlib: schemaFlags.stdlib,
      augmentHelper: schemaFlags.augmentHelper ?? config.augmentHelper,
      augmentJsx: schemaFlags.augmentJsx ?? config.augmentJsx,
      attribute: effectiveAttr,
    });
    if (schemaFlags.outSpecified) {
      const absOut = path.resolve(rootDir, schemaFlags.out);
      fs.mkdirSync(path.dirname(absOut), { recursive: true });
      fs.writeFileSync(absOut, generated.dts, 'utf8');
      if (schemaFlags.json) {
        console.log(
          JSON.stringify(
            {
              ok: true,
              out: schemaFlags.out,
              templates: generated.templates,
              tokens: generated.tokens,
            },
            null,
            2
          )
        );
      } else {
        console.log(`Generated strict Starfall TypeScript types -> ${schemaFlags.out}`);
      }
    } else {
      process.stdout.write(generated.dts);
    }
    return 0;
  }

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
      console.log(`At-modifiers (${caps.atModifiers.length}): ${caps.atModifiers.join(', ')}`);
      console.log(`Pipe filters (${caps.pipes.length}): ${caps.pipes.join(', ')}`);
      console.log(`Utility keys (${caps.utilityKeys.length}): ${caps.utilityKeys.join(', ')}`);
    }
    return 0;
  }

  const { source } = loadStarfallTemplates(rootDir, templatePaths);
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
      if (tpl.requiredSlots && tpl.requiredSlots.length > 0) {
        console.log(`  required slots: ${tpl.requiredSlots.join(', ')}`);
      }
      if (tpl.contains && tpl.contains.length > 0) {
        console.log(`  contains: ${tpl.contains.join(', ')}`);
      }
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
      if (tpl.isAbstract) parts.push('abstract');
      if (tpl.extends) parts.push(`extends ${tpl.extends}`);
      if (tpl.implements && tpl.implements.length > 0) {
        parts.push(`implements ${tpl.implements.join(', ')}`);
      }
      if (tpl.params.length > 0) parts.push(`params(${tpl.params.join(', ')})`);
      if (tpl.variants.length > 0) parts.push(`variants: ${tpl.variants.join(', ')}`);
      if (tpl.blocks.length > 0) parts.push(`blocks: ${tpl.blocks.join(', ')}`);
      if (tpl.slots.length > 0) parts.push(`slots: ${tpl.slots.join(', ')}`);
      if (tpl.contains && tpl.contains.length > 0) {
        parts.push(`contains: ${tpl.contains.join(', ')}`);
      }
      console.log(`  - ${tpl.name}${parts.length > 0 ? ` (${parts.join(' | ')})` : ''}`);
    }
    if (schema.interfaces && schema.interfaces.length > 0) {
      console.log(`Interfaces (${schema.interfaces.length}):`);
      for (const iface of schema.interfaces) {
        const parts: string[] = [];
        if (iface.extends && iface.extends.length > 0) {
          parts.push(`extends ${iface.extends.join(', ')}`);
        }
        if (iface.slots.length > 0) parts.push(`slots: ${iface.slots.join(', ')}`);
        if (iface.variants.length > 0) parts.push(`variants: ${iface.variants.join(', ')}`);
        if (iface.states.length > 0) parts.push(`states: ${iface.states.join(', ')}`);
        if (iface.implementors.length > 0) {
          parts.push(`implementors: ${iface.implementors.join(', ')}`);
        }
        console.log(`  - ${iface.name}${parts.length > 0 ? ` (${parts.join(' | ')})` : ''}`);
      }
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

export function runContrastCommand(flagArgs: string[], rootDir: string): number {
  const jsonOutput = flagArgs.includes('--json');

  if (flagArgs.includes('--theme')) {
    const flags = parseFlags(flagArgs, rootDir);
    if (rejectUnknownCliFlags(flags)) return 1;
    const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
    const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
    const { source } = loadStarfallTemplates(rootDir, templatePaths);
    const includeDefaultDarkTheme = flags.includeDefaultDarkTheme ?? config.includeDefaultDarkTheme;
    const audit = auditThemeContrast(source, {
      includeDefaultDarkTheme,
      contrastThemes: resolveContrastThemes(
        flags.contrastThemesFile
          ? { ...config, contrastThemesFile: flags.contrastThemesFile }
          : config,
        rootDir
      ),
      contrastPairs: config.contrastPairs,
    });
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
    const unknownBrandFlags: string[] = [];
    for (let i = 0; i < flagArgs.length; i++) {
      const arg = flagArgs[i];
      if (arg === '--brand') {
        if (flagArgs[i + 1] !== undefined) i++;
      } else if (arg === '--json') {
        continue;
      } else if (arg.startsWith('-')) {
        unknownBrandFlags.push(arg);
      }
    }
    if (rejectUnknownOptionList(unknownBrandFlags)) return 1;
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

  const unknownPairFlags = flagArgs.filter((a) => a.startsWith('-') && a !== '--json');
  if (rejectUnknownOptionList(unknownPairFlags)) return 1;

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

export function runFindCommand(flags: ParsedCliFlags): number {
  const { rootDir } = flags;
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
  const query = flags.positionals.join(' ').trim();
  if (!query) {
    console.error(
      'Usage: starfall find "<properties or utilities>" [--limit <n>] [--stdlib] [--json]'
    );
    return 1;
  }
  const { source } = loadStarfallTemplates(rootDir, templatePaths);
  const ast = parseStarfall(source);
  const result = findMatchingAbstractions(ast, query, {
    limit: flags.limit,
    includeStdlib: flags.stdlib,
  });

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ...result,
          matches: result.matches.map((m) => ({
            ...m,
            file: normalizeDiagnosticFile(m.file, rootDir),
          })),
        },
        null,
        2
      )
    );
    return 0;
  }

  if (result.matches.length === 0) {
    console.log(`No matching @template, @macro, @variant, or @slot found for "${query}".`);
    return 0;
  }

  console.log(`Top ${result.matches.length} abstraction match(es) for "${query}":`);
  for (const m of result.matches) {
    const loc = m.file
      ? ` (${normalizeDiagnosticFile(m.file, rootDir)}${m.line ? `:${m.line}` : ''})`
      : '';
    console.log(
      `  [${Math.round(m.score * 100)}%] ${m.kind} "${m.name}"${loc} -> ${m.reuseSuggestion}`
    );
  }
  return 0;
}

export function runImpactCommand(flags: ParsedCliFlags): number {
  if (rejectUnknownCliFlags(flags)) return 1;
  const { rootDir } = flags;
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const effectiveAttr = flags.attributeSpecified
    ? flags.attribute
    : (config.attribute ?? flags.attribute);
  const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
  const contentPaths = flags.content.length > 0 ? flags.content : config.content;

  const symbol = flags.positionals[0] ?? '';
  if (!symbol) {
    console.error('Usage: starfall impact <symbol> [--json]');
    return 1;
  }

  const { source } = loadStarfallTemplates(rootDir, templatePaths);
  const ast = parseStarfall(source);
  const scannedMarkup = loadScannedMarkup(rootDir, contentPaths).map((m) => ({
    file: path.relative(rootDir, m.filePath).replace(/\\/g, '/'),
    content: m.content,
  }));

  const result = analyzeSymbolImpact(ast, symbol, scannedMarkup, { attribute: effectiveAttr });
  const normalized = {
    ...result,
    definition: result.definition
      ? {
          ...result.definition,
          file: normalizeDiagnosticFile(result.definition.file, rootDir),
        }
      : undefined,
    directConsumers: result.directConsumers.map((c) => ({
      ...c,
      file: normalizeDiagnosticFile(c.file, rootDir),
    })),
  };

  if (flags.json) {
    console.log(JSON.stringify(normalized, null, 2));
    return result.found ? 0 : 1;
  }

  if (!result.found) {
    console.error(
      `Symbol "${symbol}" not found in project @templates, @interfaces, @macros, or @theme tokens.`
    );
    return 1;
  }

  const defLoc = normalized.definition?.file
    ? ` (${normalized.definition.file}${normalized.definition.line ? `:${normalized.definition.line}` : ''})`
    : '';
  console.log(`Impact graph for ${normalized.kind} "${normalized.symbol}"${defLoc}:`);
  console.log(`  Direct template consumers (${normalized.directConsumers.length}):`);
  for (const c of normalized.directConsumers) {
    const blocksNote =
      c.overriddenBlocks.length > 0 ? ` [overrides: ${c.overriddenBlocks.join(', ')}]` : '';
    console.log(`    - ${c.name} (${c.relation})${blocksNote}`);
  }
  console.log(
    `  Transitive templates (${normalized.transitiveTemplates.length}): ${normalized.transitiveTemplates.join(', ') || 'none'}`
  );
  console.log(`  Markup references (${normalized.markupReferences.length}):`);
  for (const ref of normalized.markupReferences.slice(0, 25)) {
    console.log(`    - ${ref.file}:${ref.line}:${ref.column} (${ref.matchedSymbol})`);
  }
  if (normalized.healthHints.length > 0) {
    console.log('  Health hints:');
    for (const h of normalized.healthHints) {
      console.log(`    - ${h}`);
    }
  }
  return 0;
}

export function runContextCommand(flags: ParsedCliFlags): number {
  if (rejectUnknownCliFlags(flags)) return 1;
  const { rootDir } = flags;
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const effectiveAttr = flags.attributeSpecified
    ? flags.attribute
    : (config.attribute ?? flags.attribute);
  const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
  const { source } = loadStarfallTemplates(rootDir, templatePaths);
  const ast = parseStarfall(source);

  const fileTargets =
    flags.filesFilter.length > 0
      ? flags.filesFilter
      : flags.positionals.length > 0
        ? flags.positionals
        : [];
  const scopedFiles: Array<{ file: string; content: string }> = [];
  for (const rel of fileTargets) {
    const abs = path.resolve(rootDir, rel);
    try {
      const content = fs.readFileSync(abs, 'utf8');
      scopedFiles.push({
        file: path.relative(rootDir, abs).replace(/\\/g, '/'),
        content,
      });
    } catch {
      // Skip missing paths or directories
    }
  }

  const ctx = generateCompactAgentContext(ast, {
    attribute: effectiveAttr,
    includeStdlib: flags.stdlib,
    scopedFiles: scopedFiles.length > 0 ? scopedFiles : undefined,
    lintConfig: config.lint as Record<string, unknown> | undefined,
    rawSchemaSource: source,
  });

  if (flags.json) {
    console.log(JSON.stringify(ctx, null, 2));
  } else {
    process.stdout.write(ctx.markdown);
  }
  return 0;
}
