import fs from 'node:fs';
import path from 'node:path';
import {
  applyMacroMatchFixes,
  auditStarfallDuplicates,
  lintCascadeShadowing,
  lintLayoutSafety,
} from '../../core/auditor.js';
import { compileStarfallAst, resolveThemePalettes } from '../../core/compiler.js';
import {
  expandGroupedTokens,
  extractCheckableSpans,
  extractDynamicSfWarnings,
  tokenizeAttributeValue,
} from '../../core/extractor.js';
import {
  getAttrRegexBundle,
  isPrecededByCaseKeyword,
  readBalancedSlice,
  readJsAssignmentExpr,
} from '../../core/extractor/js-scan.js';
import { TWIG_SF_MACRO_CALL_RE } from '../../core/extractor/twig.js';
import { splitTopLevel } from '../../core/filters.js';
import {
  collectDefinedCssClasses,
  collectDomQueryClasses,
  findUnusedStarfallSymbols,
  lintContainerOpacity,
  lintDeadClasses,
  lintMarkupForbiddenClasses,
  lintNoInlineStyles,
  lintStarfallSource,
  lintTemplateSlotContracts,
  lintUnusedCssSelectors,
  removeUnusedThemeTokens,
  rewriteColorMixToPipe,
  rewritePhysicalToLogicalProperties,
} from '../../core/linter.js';
import { parseStarfall } from '../../core/parser.js';
import { formatDiagnosticsAsSarif } from '../../core/sarif.js';
import type { RuleStatement, StarfallAST, StarfallDiagnostic } from '../../core/types.js';
import {
  auditInlineAttributeContrast,
  auditThemeContrastFromAst,
  findAttributeConflicts,
  fixStarfallAttribute,
  generateTypesFromAst,
  validateStarfallAttribute,
  type StarfallAttributeConflict,
} from '../../core/typegen.js';
import { loadStarfallConfig } from '../config.js';
import {
  checkSymfonyAssetMapperPreflight,
  formatDiagnostic,
  loadScannedMarkup,
  loadStarfallTemplates,
  normalizeDiagnosticFile,
} from '../fs-scan.js';
import { getStarfallPackageVersion } from '../version.js';
import {
  createLineColCounter,
  mergeLintConfig,
  rejectUnknownCliFlags,
  resolveCompileOptionsFromConfig,
  type ParsedCliFlags,
} from './flags.js';

export function runCheckCommand(flags: ParsedCliFlags): number {
  if (rejectUnknownCliFlags(flags)) return 1;
  const { rootDir } = flags;
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const effectiveAttr = flags.attributeSpecified
    ? flags.attribute
    : (config.attribute ?? flags.attribute);
  const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
  const contentPaths = flags.content.length > 0 ? flags.content : config.content;
  const lintConfig = mergeLintConfig(config.lint, flags);
  const compileOpts = resolveCompileOptionsFromConfig(config, flags);

  const { files: templateFiles, source: templateSource } = loadStarfallTemplates(
    rootDir,
    templatePaths
  );
  const scannedMarkup = loadScannedMarkup(rootDir, contentPaths);
  const templateAst = parseStarfall(templateSource);
  const compiled = compileStarfallAst(templateAst, {
    ...compileOpts,
    attribute: effectiveAttr,
    content: scannedMarkup.map((m) => m.content),
  });
  const typegen = generateTypesFromAst(templateAst, {
    attribute: effectiveAttr,
    augmentJsx: false,
  });

  const silentHuman = flags.json || flags.sarif;
  const collectedDiagnostics: StarfallDiagnostic[] = [];
  const collectedConflicts: Array<StarfallAttributeConflict & { file: string; line: number }> = [];
  const appliedReplacements: Array<{ file: string; line: number; from: string; to: string }> = [];
  const removedUnusedTokens: Array<{ file: string; token: string }> = [];
  let fixedCount = 0;
  let fixedFiles = 0;

  for (const diag of compiled.diagnostics) {
    const normalized: StarfallDiagnostic = {
      ...diag,
      file: normalizeDiagnosticFile(diag.file, rootDir),
    };
    collectedDiagnostics.push(normalized);
    if (!silentHuman) {
      console.warn(formatDiagnostic(diag, rootDir, 'template'));
    }
  }

  for (const preflightDiag of checkSymfonyAssetMapperPreflight(rootDir, templateFiles)) {
    collectedDiagnostics.push(preflightDiag);
    if (!silentHuman) {
      console.warn(formatDiagnostic(preflightDiag, rootDir));
    }
  }

  // Run configurable `.sf.css` lint rules (forbidVarPrefixes, noImportant, noRawColors, noRawZIndex, preferAlphaPipe/preferColorPipe, maxFileLines, preferLogicalProperties)
  const preferColorPipeEnabled = Boolean(
    (lintConfig.preferColorPipe &&
      (lintConfig.preferColorPipe === true || lintConfig.preferColorPipe.enabled !== false)) ||
    (lintConfig.preferAlphaPipe &&
      (lintConfig.preferAlphaPipe === true || lintConfig.preferAlphaPipe.enabled !== false))
  );
  const preferColorPipeAlphaOnly =
    !(
      lintConfig.preferColorPipe &&
      (lintConfig.preferColorPipe === true || lintConfig.preferColorPipe.enabled !== false)
    ) &&
    typeof lintConfig.preferAlphaPipe === 'object' &&
    lintConfig.preferAlphaPipe !== null &&
    lintConfig.preferAlphaPipe.alphaOnly === true;
  const preferLogicalEnabled = Boolean(
    lintConfig.preferLogicalProperties &&
    (lintConfig.preferLogicalProperties === true ||
      lintConfig.preferLogicalProperties.enabled !== false)
  );
  const preferLogicalIncludeUtilities =
    typeof lintConfig.preferLogicalProperties === 'object' &&
    lintConfig.preferLogicalProperties !== null &&
    lintConfig.preferLogicalProperties.includeUtilities === true;

  const templateFileSources: Array<{ absPath: string; file: string; content: string }> = [];
  for (const absPath of templateFiles) {
    const relFile = path.relative(rootDir, absPath).replace(/\\/g, '/');
    let rawContent: string;
    try {
      rawContent = fs.readFileSync(absPath, 'utf8');
    } catch {
      continue;
    }
    let fileFixed = false;
    if (flags.fix && preferColorPipeEnabled) {
      const rewritten = rewriteColorMixToPipe(rawContent, { alphaOnly: preferColorPipeAlphaOnly });
      if (rewritten.replacedCount > 0) {
        rawContent = rewritten.output;
        fixedCount += rewritten.replacedCount;
        fileFixed = true;
      }
    }
    if (flags.fix && preferLogicalEnabled) {
      const rewrittenLogical = rewritePhysicalToLogicalProperties(rawContent, {
        includeUtilities: preferLogicalIncludeUtilities,
      });
      if (rewrittenLogical.replacedCount > 0) {
        rawContent = rewrittenLogical.output;
        fixedCount += rewrittenLogical.replacedCount;
        fileFixed = true;
      }
    }
    if (fileFixed) {
      fs.writeFileSync(absPath, rawContent, 'utf8');
      fixedFiles++;
    }
    templateFileSources.push({ absPath, file: relFile, content: rawContent });
    for (const lintDiag of lintStarfallSource(rawContent, relFile, lintConfig)) {
      collectedDiagnostics.push(lintDiag);
      if (!silentHuman) {
        console.warn(formatDiagnostic(lintDiag, rootDir));
      }
    }
  }

  // Optional container opacity lint rule (#128)
  if (
    lintConfig.noContainerOpacity &&
    (lintConfig.noContainerOpacity === true || lintConfig.noContainerOpacity.enabled !== false)
  ) {
    for (const d of lintContainerOpacity(templateAst, lintConfig.noContainerOpacity)) {
      const normalized: StarfallDiagnostic = {
        ...d,
        file: normalizeDiagnosticFile(d.file, rootDir),
      };
      collectedDiagnostics.push(normalized);
      if (!silentHuman) {
        console.warn(formatDiagnostic(d, rootDir));
      }
    }
  }

  // Optional unused CSS selectors detector (#125)
  if (
    lintConfig.unusedCssSelectors &&
    (lintConfig.unusedCssSelectors === true || lintConfig.unusedCssSelectors.enabled !== false)
  ) {
    for (const d of lintUnusedCssSelectors(
      templateFileSources.map((f) => ({ file: f.file, content: f.content })),
      scannedMarkup.map((m) => m.content),
      lintConfig.unusedCssSelectors,
      { safelist: compileOpts.safelist }
    )) {
      collectedDiagnostics.push(d);
      if (!silentHuman) {
        console.warn(formatDiagnostic(d, rootDir));
      }
    }
  }

  // Optional AST-level audits: DRY duplicates (#109), cascade shadowing (#110), and flexbox layout safety (#111)
  if (
    lintConfig.noDuplicates &&
    (lintConfig.noDuplicates === true || lintConfig.noDuplicates.enabled !== false)
  ) {
    const dupOpts = typeof lintConfig.noDuplicates === 'object' ? lintConfig.noDuplicates : {};
    let dupAudit = auditStarfallDuplicates(templateAst, dupOpts);

    if (flags.fix && dupAudit.macroMatches.length > 0) {
      const byFile = new Map<string, typeof dupAudit.macroMatches>();
      for (const m of dupAudit.macroMatches) {
        if (!m.file) continue;
        const absFile = path.resolve(rootDir, m.file);
        const list = byFile.get(absFile) ?? [];
        list.push(m);
        byFile.set(absFile, list);
      }
      let anyMacroFixed = false;
      for (const [absFile, matches] of byFile) {
        try {
          const orig = fs.readFileSync(absFile, 'utf8');
          const res = applyMacroMatchFixes(orig, matches);
          if (res.replacedCount > 0) {
            fs.writeFileSync(absFile, res.output, 'utf8');
            fixedFiles++;
            fixedCount += res.replacedCount;
            anyMacroFixed = true;
          }
        } catch {
          // Skip unreadable file
        }
      }
      if (anyMacroFixed) {
        const reloaded = loadStarfallTemplates(rootDir, templatePaths);
        dupAudit = auditStarfallDuplicates(parseStarfall(reloaded.source), dupOpts);
      }
    }

    for (const d of dupAudit.diagnostics) {
      const normalized: StarfallDiagnostic = {
        ...d,
        file: normalizeDiagnosticFile(d.file, rootDir),
      };
      collectedDiagnostics.push(normalized);
      if (!silentHuman) {
        console.warn(formatDiagnostic(d, rootDir));
      }
    }
  }

  if (
    lintConfig.cascadeShadowing &&
    (lintConfig.cascadeShadowing === true || lintConfig.cascadeShadowing.enabled !== false)
  ) {
    for (const d of lintCascadeShadowing(templateAst, lintConfig.cascadeShadowing)) {
      const normalized: StarfallDiagnostic = {
        ...d,
        file: normalizeDiagnosticFile(d.file, rootDir),
      };
      collectedDiagnostics.push(normalized);
      if (!silentHuman) {
        console.warn(formatDiagnostic(d, rootDir));
      }
    }
  }

  if (
    lintConfig.layoutSafety &&
    (lintConfig.layoutSafety === true || lintConfig.layoutSafety.enabled !== false)
  ) {
    for (const d of lintLayoutSafety(templateAst, lintConfig.layoutSafety)) {
      const normalized: StarfallDiagnostic = {
        ...d,
        file: normalizeDiagnosticFile(d.file, rootDir),
      };
      collectedDiagnostics.push(normalized);
      if (!silentHuman) {
        console.warn(formatDiagnostic(d, rootDir));
      }
    }
  }

  const escapedAttr = effectiveAttr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const staticAttrRe = new RegExp(`((?:^|\\s)${escapedAttr}\\s*=\\s*)(?:"([^"]*)"|'([^']*)')`, 'g');

  const palettes = flags.strict ? resolveThemePalettes(templateAst, compileOpts) : null;

  // Prepare dead-class lookup tables once when `noDeadClasses` is enabled
  let deadClassDefined: Set<string> | null = null;
  let deadClassDomHooks: Set<string> | null = null;
  let deadClassCandidates: { templates: string[]; slots: string[] } | null = null;
  if (
    lintConfig.noDeadClasses &&
    (lintConfig.noDeadClasses === true || lintConfig.noDeadClasses.enabled !== false)
  ) {
    const cssTexts: string[] = [compiled.css];
    const extPaths =
      typeof lintConfig.noDeadClasses === 'object'
        ? (lintConfig.noDeadClasses.externalCss ?? [])
        : [];
    for (const extPath of extPaths) {
      const absExt = path.resolve(rootDir, extPath);
      try {
        cssTexts.push(fs.readFileSync(absExt, 'utf8'));
      } catch {
        // Ignore unreadable external CSS path
      }
    }
    deadClassDefined = collectDefinedCssClasses(cssTexts);
    deadClassDomHooks = collectDomQueryClasses(scannedMarkup.map((m) => m.content));
    deadClassCandidates = {
      templates: typegen.schema.filter((s) => !s.isStdlib).map((s) => s.name),
      slots: [...new Set(typegen.schema.flatMap((s) => s.slots))],
    };
  }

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
      const getFixPos = createLineColCounter(activeContent);
      let updatedContent = activeContent.replace(
        staticAttrRe,
        (fullMatch, prefix: string, dqVal?: string, sqVal?: string, offset?: number) => {
          const quote = dqVal !== undefined ? '"' : "'";
          const rawAttr = dqVal ?? sqVal ?? '';
          if (rawAttr.includes('{') || rawAttr.includes('<%')) return fullMatch;

          const repaired = fixStarfallAttribute(rawAttr, typegen);
          if (repaired.replacements.length > 0) {
            fileChanged = true;
            fixedCount += repaired.replacements.length;
            const { line: ln } = getFixPos(typeof offset === 'number' ? offset : 0);
            for (const r of repaired.replacements) {
              appliedReplacements.push({ file: relFile, line: ln, from: r.from, to: r.to });
            }
            return `${prefix}${quote}${repaired.fixed}${quote}`;
          }
          return fullMatch;
        }
      );

      // Also auto-fix static keyed Twig hashes & PHP FormBuilder arrays (`'data-sf': '...'`, `'data-sf' => '...'`)
      const { keyedAttrPrefix } = getAttrRegexBundle(effectiveAttr);
      keyedAttrPrefix.lastIndex = 0;
      const keyedEdits: Array<{ start: number; end: number; replacement: string }> = [];
      const getKeyedFixPos = createLineColCounter(updatedContent);
      let km: RegExpExecArray | null;
      while ((km = keyedAttrPrefix.exec(updatedContent)) !== null) {
        if (isPrecededByCaseKeyword(updatedContent, km.index)) continue;
        const afterKey = km.index + km[0].length;
        const { expr, endIndex } = readJsAssignmentExpr(updatedContent, afterKey);
        const trimmedExpr = expr.trim();
        if (trimmedExpr.length < 2) continue;
        const q = trimmedExpr[0];
        if ((q !== "'" && q !== '"') || trimmedExpr[trimmedExpr.length - 1] !== q) continue;
        const rawStart = updatedContent.indexOf(trimmedExpr, afterKey);
        if (rawStart < 0 || rawStart + trimmedExpr.length > endIndex) continue;
        const litStart = rawStart + 1;
        const litEnd = rawStart + trimmedExpr.length - 1;
        const rawAttr = updatedContent.slice(litStart, litEnd);
        if (rawAttr.includes(q) || rawAttr.includes('{') || rawAttr.includes('<%')) continue;
        const repaired = fixStarfallAttribute(rawAttr, typegen);
        if (repaired.replacements.length > 0) {
          fileChanged = true;
          fixedCount += repaired.replacements.length;
          const { line: ln } = getKeyedFixPos(km.index);
          for (const r of repaired.replacements) {
            appliedReplacements.push({ file: relFile, line: ln, from: r.from, to: r.to });
          }
          keyedEdits.push({ start: litStart, end: litEnd, replacement: repaired.fixed });
        }
        keyedAttrPrefix.lastIndex = Math.max(keyedAttrPrefix.lastIndex, endIndex);
      }
      if (keyedEdits.length > 0) {
        let cursor = 0;
        let built = '';
        for (const edit of keyedEdits) {
          built += updatedContent.slice(cursor, edit.start) + edit.replacement;
          cursor = edit.end;
        }
        updatedContent = built + updatedContent.slice(cursor);
      }

      // Also auto-fix static string args in Twig `sf.attrs(...)` / `sf.merge(...)` / `sf_attrs(...)` / `sf_merge(...)`
      TWIG_SF_MACRO_CALL_RE.lastIndex = 0;
      const macroEdits: Array<{ start: number; end: number; replacement: string }> = [];
      const getMacroFixPos = createLineColCounter(updatedContent);
      let tm: RegExpExecArray | null;
      while ((tm = TWIG_SF_MACRO_CALL_RE.exec(updatedContent)) !== null) {
        const openParen = tm.index + tm[0].length - 1;
        const callSlice = readBalancedSlice(updatedContent, openParen, '(', ')');
        if (!callSlice) continue;
        const args = splitTopLevel(callSlice.content, ',');
        const startArgIdx =
          args.length > 1 && /^[a-zA-Z_][a-zA-Z0-9_.]*$/.test(args[0].trim()) ? 1 : 0;
        let searchFrom = openParen + 1;
        for (let ai = 0; ai < args.length; ai++) {
          const rawArg = args[ai];
          const argPos = updatedContent.indexOf(rawArg, searchFrom);
          if (argPos < 0) continue;
          searchFrom = argPos + rawArg.length + 1;
          if (ai < startArgIdx) continue;
          const trimmedArg = rawArg.trim();
          if (trimmedArg.length < 2) continue;
          const q = trimmedArg[0];
          if ((q !== "'" && q !== '"') || trimmedArg[trimmedArg.length - 1] !== q) continue;
          const quoteStart = updatedContent.indexOf(trimmedArg, argPos);
          if (quoteStart < 0) continue;
          const litStart = quoteStart + 1;
          const litEnd = quoteStart + trimmedArg.length - 1;
          const rawAttr = updatedContent.slice(litStart, litEnd);
          if (rawAttr.includes(q) || rawAttr.includes('{') || rawAttr.includes('<%')) continue;
          const repaired = fixStarfallAttribute(rawAttr, typegen);
          if (repaired.replacements.length > 0) {
            fileChanged = true;
            fixedCount += repaired.replacements.length;
            const { line: ln } = getMacroFixPos(quoteStart);
            for (const r of repaired.replacements) {
              appliedReplacements.push({ file: relFile, line: ln, from: r.from, to: r.to });
            }
            macroEdits.push({ start: litStart, end: litEnd, replacement: repaired.fixed });
          }
        }
        TWIG_SF_MACRO_CALL_RE.lastIndex = Math.max(
          TWIG_SF_MACRO_CALL_RE.lastIndex,
          callSlice.endIndex
        );
      }
      if (macroEdits.length > 0) {
        let cursor = 0;
        let built = '';
        for (const edit of macroEdits) {
          built += updatedContent.slice(cursor, edit.start) + edit.replacement;
          cursor = edit.end;
        }
        updatedContent = built + updatedContent.slice(cursor);
      }

      if (fileChanged) {
        fixedFiles++;
        activeContent = updatedContent;
        fs.writeFileSync(filePath, updatedContent, 'utf8');
      }
    }

    const seenFileLineToken = new Set<string>();
    const getSpanPos = createLineColCounter(activeContent);
    const spans = extractCheckableSpans(activeContent, effectiveAttr);
    for (const span of spans) {
      const { line: ln, column: col } = getSpanPos(span.offset);
      const attrDiags = validateStarfallAttribute(span.attrValue, typegen, {
        file: relFile,
        line: ln,
        column: col,
      });
      for (const d of attrDiags) {
        const dedupeKey = `${ln}:${d.token ?? d.message}`;
        if (seenFileLineToken.has(dedupeKey)) continue;
        seenFileLineToken.add(dedupeKey);
        collectedDiagnostics.push(d);
        if (!silentHuman) {
          console.warn(formatDiagnostic(d, rootDir));
        }
      }
      if (span.isStaticAttribute) {
        for (const conflict of findAttributeConflicts(span.attrValue)) {
          collectedConflicts.push({ file: relFile, line: ln, ...conflict });
          if (flags.strict && !silentHuman) {
            console.warn(
              `[${relFile}:${ln}:${col}] Conflict on ${conflict.property} (${conflict.scope}): ${conflict.tokens.join(', ')} (winner: ${conflict.winner})`
            );
          }
        }

        if (flags.strict && palettes) {
          for (const d of auditInlineAttributeContrast(span.attrValue, palettes, {
            file: relFile,
            line: ln,
            column: col,
          })) {
            collectedDiagnostics.push(d);
            if (!silentHuman) console.warn(formatDiagnostic(d, rootDir));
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
                column: col,
                suggestion: 'pointer',
                message: `<button> at ${relFile}:${ln}:${col} has no pointer cursor utility or button template. Add "pointer" or extend "ui-btn".`,
              };
              collectedDiagnostics.push(diag);
              if (!silentHuman) console.warn(formatDiagnostic(diag, rootDir));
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
                  if (!silentHuman) console.warn(`[${relFile}:${ln}] ${diag.message}`);
                }
              }
            }
          }
        }
      }
    }

    if (lintConfig.forbidClassesOnDataSf) {
      for (const clsDiag of lintMarkupForbiddenClasses(
        activeContent,
        relFile.replace(/\\/g, '/'),
        effectiveAttr,
        lintConfig.forbidClassesOnDataSf
      )) {
        collectedDiagnostics.push(clsDiag);
        if (!silentHuman) {
          console.warn(formatDiagnostic(clsDiag, rootDir));
        }
      }
    }

    if (deadClassDefined && deadClassDomHooks && deadClassCandidates && lintConfig.noDeadClasses) {
      for (const deadDiag of lintDeadClasses(
        activeContent,
        relFile.replace(/\\/g, '/'),
        effectiveAttr,
        deadClassDefined,
        deadClassDomHooks,
        deadClassCandidates,
        lintConfig.noDeadClasses
      )) {
        collectedDiagnostics.push(deadDiag);
        if (!silentHuman) {
          console.warn(formatDiagnostic(deadDiag, rootDir));
        }
      }
    }

    if (lintConfig.noInlineStyles) {
      for (const styleDiag of lintNoInlineStyles(
        activeContent,
        relFile.replace(/\\/g, '/'),
        lintConfig.noInlineStyles
      )) {
        collectedDiagnostics.push(styleDiag);
        if (!silentHuman) {
          console.warn(formatDiagnostic(styleDiag, rootDir));
        }
      }
    }

    if (
      lintConfig.warnDynamicSf &&
      (lintConfig.warnDynamicSf === true || lintConfig.warnDynamicSf.enabled !== false)
    ) {
      for (const dynDiag of extractDynamicSfWarnings(
        activeContent,
        relFile.replace(/\\/g, '/'),
        effectiveAttr
      )) {
        collectedDiagnostics.push(dynDiag);
        if (!silentHuman) {
          console.warn(formatDiagnostic(dynDiag, rootDir));
        }
      }
    }

    if (!isScriptOnly) {
      for (const slotDiag of lintTemplateSlotContracts(
        activeContent,
        relFile.replace(/\\/g, '/'),
        effectiveAttr,
        typegen.schema,
        lintConfig.validateSlotContracts
      )) {
        collectedDiagnostics.push(slotDiag);
        if (!silentHuman) {
          console.warn(formatDiagnostic(slotDiag, rootDir));
        }
      }
    }
  }

  // Optional unused tokens / templates / macros / keyframes lint rules (plus safe `--fix` removal of unused @theme tokens)
  const checkUnusedTokens = Boolean(
    lintConfig.unusedTokens &&
    (lintConfig.unusedTokens === true || lintConfig.unusedTokens.enabled !== false)
  );
  const checkUnusedTemplates = Boolean(
    lintConfig.unusedTemplates &&
    (lintConfig.unusedTemplates === true || lintConfig.unusedTemplates.enabled !== false)
  );
  const checkUnusedMacros = Boolean(
    lintConfig.unusedMacros &&
    (lintConfig.unusedMacros === true || lintConfig.unusedMacros.enabled !== false)
  );
  const checkUnusedKeyframes = Boolean(
    lintConfig.unusedKeyframes &&
    (lintConfig.unusedKeyframes === true || lintConfig.unusedKeyframes.enabled !== false)
  );

  if (checkUnusedTokens || checkUnusedTemplates || checkUnusedMacros || checkUnusedKeyframes) {
    const unusedReport = findUnusedStarfallSymbols(
      templateAst,
      templateFileSources.map((f) => ({ file: f.file, content: f.content })),
      scannedMarkup.map((m) => m.content),
      effectiveAttr,
      {
        includeReset: compileOpts.includeReset ?? true,
        includeFocusReset: Boolean(compileOpts.includeFocusReset),
        safelist: compileOpts.safelist,
      }
    );

    if (checkUnusedTokens) {
      const removedNames = new Set<string>();
      if (flags.fix && unusedReport.unusedTokens.length > 0) {
        const targetNames = new Set(unusedReport.unusedTokens.map((t) => t.name));
        for (const srcEntry of templateFileSources) {
          const cleaned = removeUnusedThemeTokens(srcEntry.content, targetNames);
          if (cleaned.removed.length > 0) {
            fs.writeFileSync(srcEntry.absPath, cleaned.output, 'utf8');
            fixedFiles++;
            fixedCount += cleaned.removed.length;
            for (const tokName of cleaned.removed) {
              removedNames.add(tokName);
              removedUnusedTokens.push({ file: srcEntry.file, token: `$${tokName}` });
            }
          }
        }
      }

      for (const ut of unusedReport.unusedTokens) {
        if (removedNames.has(ut.name)) continue;
        const diag: StarfallDiagnostic = {
          level: 'warning',
          code: 'SF_UNUSED_TOKEN',
          token: `$${ut.name}`,
          file: ut.file,
          line: ut.line,
          column: ut.column,
          message: `Unused @theme token "$${ut.name}".`,
        };
        collectedDiagnostics.push(diag);
        if (!silentHuman) console.warn(formatDiagnostic(diag, rootDir));
      }
    }

    if (checkUnusedTemplates) {
      for (const ut of unusedReport.unusedTemplates) {
        const diag: StarfallDiagnostic = {
          level: 'warning',
          code: 'SF_UNUSED_TEMPLATE',
          token: ut.name,
          file: normalizeDiagnosticFile(ut.file, rootDir),
          line: ut.line,
          column: ut.column,
          message: `Unused @template "${ut.name}".`,
        };
        collectedDiagnostics.push(diag);
        if (!silentHuman) console.warn(formatDiagnostic(diag, rootDir));
      }
    }

    if (checkUnusedMacros) {
      for (const um of unusedReport.unusedMacros) {
        const diag: StarfallDiagnostic = {
          level: 'warning',
          code: 'SF_UNUSED_MACRO',
          token: um.name,
          file: normalizeDiagnosticFile(um.file, rootDir),
          line: um.line,
          column: um.column,
          message: `Unused @macro "${um.name}".`,
        };
        collectedDiagnostics.push(diag);
        if (!silentHuman) console.warn(formatDiagnostic(diag, rootDir));
      }
    }

    if (checkUnusedKeyframes) {
      for (const uk of unusedReport.unusedKeyframes) {
        const diag: StarfallDiagnostic = {
          level: 'warning',
          code: 'SF_UNUSED_KEYFRAME',
          token: uk.name,
          file: normalizeDiagnosticFile(uk.file, rootDir),
          line: uk.line,
          column: uk.column,
          message: `Unused @keyframes "${uk.name}".`,
        };
        collectedDiagnostics.push(diag);
        if (!silentHuman) console.warn(formatDiagnostic(diag, rootDir));
      }
    }
  }

  if (flags.strict) {
    const contrastAudit = auditThemeContrastFromAst(templateAst, {
      includeDefaultDarkTheme: compileOpts.includeDefaultDarkTheme,
      contrastThemes: compileOpts.contrastThemes,
      contrastPairs: compileOpts.contrastPairs,
    });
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
        if (!silentHuman) {
          console.warn(`[theme:${check.mode}] ${diag.message}`);
        }
      }
    }
  }

  const issueCount = collectedDiagnostics.length;
  const failedStrict = flags.strict && collectedConflicts.length > 0;
  const ok = issueCount === 0 && !failedStrict;

  if (flags.sarif) {
    console.log(
      JSON.stringify(
        formatDiagnosticsAsSarif(collectedDiagnostics, {
          toolVersion: getStarfallPackageVersion(),
        }),
        null,
        2
      )
    );
    return ok ? 0 : 1;
  }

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
          removedUnusedTokens,
          conflicts: collectedConflicts,
          diagnostics: collectedDiagnostics.map((d) => ({
            ...d,
            ruleId: d.code,
            severity: d.level,
          })),
        },
        null,
        2
      )
    );
    return ok ? 0 : 1;
  }

  if (flags.fix && fixedCount > 0) {
    console.log(`Auto-fixed ${fixedCount} issue(s) across ${fixedFiles} file(s).`);
  }

  if (ok) {
    console.log(
      `Starfall check passed: 0 warnings across ${templateFiles.length} template file(s) and ${scannedMarkup.length} scanned file(s).`
    );
    return 0;
  }
  return 1;
}
