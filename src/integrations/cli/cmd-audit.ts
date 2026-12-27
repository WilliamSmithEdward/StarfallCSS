import fs from 'node:fs';
import path from 'node:path';
import { applyMacroMatchFixes, auditStarfallDuplicates } from '../../core/auditor.js';
import type { analyzeCssBudget } from '../../core/budget.js';
import { compileStarfallAst } from '../../core/compiler.js';
import {
  applyTokenizationFixes,
  auditFuzzyDuplicates,
  auditMarkupDuplicates,
  auditTokenization,
  auditZIndexStacking,
} from '../../core/dry-engine.js';
import { lintUnusedCssSelectors } from '../../core/linter.js';
import { parseStarfall } from '../../core/parser.js';
import { formatDiagnosticsAsSarif } from '../../core/sarif.js';
import type { StarfallDiagnostic } from '../../core/types.js';
import { loadStarfallConfig } from '../config.js';
import { loadScannedMarkup, loadStarfallTemplates, normalizeDiagnosticFile } from '../fs-scan.js';
import { getStarfallPackageVersion } from '../version.js';
import {
  measureCompiledBudget,
  rejectUnknownCliFlags,
  resolveBudgetLimits,
  resolveCompileOptionsFromConfig,
  type ParsedCliFlags,
} from './flags.js';

export function runAuditCommand(flags: ParsedCliFlags): number {
  if (rejectUnknownCliFlags(flags)) return 1;
  const { rootDir } = flags;
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const effectiveAttr = flags.attributeSpecified
    ? flags.attribute
    : (config.attribute ?? flags.attribute);
  const templatePaths =
    flags.templates.length > 0
      ? flags.templates
      : flags.positionals.length > 0
        ? flags.positionals
        : config.templates;
  const contentPaths = flags.content.length > 0 ? flags.content : config.content;

  const anyExplicitMode =
    flags.duplicates ||
    flags.fuzzy ||
    flags.markupDuplicates ||
    flags.tokensAudit ||
    flags.zIndexAudit ||
    flags.unusedCssSelectors ||
    flags.budgetAudit;
  const runDuplicates = flags.duplicates || !anyExplicitMode;
  const runFuzzy = flags.fuzzy;
  const runMarkupDuplicates = flags.markupDuplicates;
  const runTokens = flags.tokensAudit;
  const runZIndex = flags.zIndexAudit;
  const runUnusedSelectors = flags.unusedCssSelectors;
  const runBudget = flags.budgetAudit;

  const cfgRule =
    typeof config.lint?.noDuplicates === 'object' && config.lint.noDuplicates
      ? config.lint.noDuplicates
      : {};
  const minDeclarations = Math.max(2, flags.minDeclarations ?? cfgRule.minDeclarations ?? 3);
  const allowFiles = [...(cfgRule.allowFiles ?? []), ...flags.allowFiles];
  const auditOpts = {
    minDeclarations,
    checkMacroMatches: cfgRule.checkMacroMatches !== false,
    allowFiles,
  };

  const { files: templateFiles, source: initialSource } = loadStarfallTemplates(
    rootDir,
    templatePaths
  );
  let ast = parseStarfall(initialSource);
  let fixedCount = 0;
  let fixedFiles = 0;

  // 1. Exact duplicate blocks & @macro reuse matches
  let normalizedMatches: Array<ReturnType<typeof auditStarfallDuplicates>['macroMatches'][number]> =
    [];
  let normalizedGroups: Array<
    ReturnType<typeof auditStarfallDuplicates>['duplicateBlocks'][number]
  > = [];
  const allDiagnostics: StarfallDiagnostic[] = [];

  if (runDuplicates) {
    let result = auditStarfallDuplicates(ast, auditOpts);
    if (flags.fix && result.macroMatches.length > 0) {
      const byFile = new Map<string, typeof result.macroMatches>();
      for (const m of result.macroMatches) {
        if (!m.file) continue;
        const absFile = path.resolve(rootDir, m.file);
        const list = byFile.get(absFile) ?? [];
        list.push(m);
        byFile.set(absFile, list);
      }
      for (const [absFile, matches] of byFile) {
        try {
          const orig = fs.readFileSync(absFile, 'utf8');
          const fixed = applyMacroMatchFixes(orig, matches);
          if (fixed.replacedCount > 0) {
            fs.writeFileSync(absFile, fixed.output, 'utf8');
            fixedFiles++;
            fixedCount += fixed.replacedCount;
          }
        } catch {
          // Skip unreadable file
        }
      }
      if (fixedCount > 0) {
        const reloaded = loadStarfallTemplates(rootDir, templatePaths);
        ast = parseStarfall(reloaded.source);
        result = auditStarfallDuplicates(ast, auditOpts);
      }
    }

    normalizedMatches = result.macroMatches.map((m) => ({
      ...m,
      file: normalizeDiagnosticFile(m.file, rootDir),
    }));
    normalizedGroups = result.duplicateBlocks.map((g) => ({
      declarations: g.declarations,
      occurrences: g.occurrences.map((o) => ({
        ...o,
        file: normalizeDiagnosticFile(o.file, rootDir),
      })),
    }));
    for (const d of result.diagnostics) {
      allDiagnostics.push({ ...d, file: normalizeDiagnosticFile(d.file, rootDir) });
    }
  }

  // 2. Fuzzy / subset & parameterized DRY clusters (#115.2)
  const fuzzyResult = runFuzzy
    ? auditFuzzyDuplicates(ast, {
        minDeclarations,
        allowFiles,
        ...(flags.limit !== undefined ? { limit: flags.limit } : {}),
      })
    : undefined;
  if (fuzzyResult) {
    for (const cl of fuzzyResult.clusters) {
      const first = cl.rules[0];
      allDiagnostics.push({
        level: 'warning',
        code: 'SF_DUPLICATE_BLOCK',
        file: normalizeDiagnosticFile(first?.file, rootDir),
        line: first?.line,
        message: `Fuzzy ${cl.kind} DRY cluster: ${cl.sharedDeclarations.length} shared declaration(s) across ${cl.rules.length} rules (~${cl.estimatedLinesSaved} lines saved).`,
      });
    }
  }

  // 3. Markup-side DRY auditing (#115.1)
  const markupDupResult = runMarkupDuplicates
    ? auditMarkupDuplicates(
        loadScannedMarkup(rootDir, contentPaths).map((m) => ({
          file: path.relative(rootDir, m.filePath).replace(/\\/g, '/'),
          content: m.content,
        })),
        {
          attribute: effectiveAttr,
          minTokens: flags.minTokens,
          minOccurrences: flags.minOccurrences,
          knownTemplates: new Set(Object.keys(ast.templates)),
          extractNamePrefix: flags.extractName || undefined,
        }
      )
    : undefined;
  if (markupDupResult) {
    for (const grp of markupDupResult.groups) {
      const first = grp.occurrences[0];
      allDiagnostics.push({
        level: 'warning',
        code: 'SF_DUPLICATE_BLOCK',
        file: first?.file,
        line: first?.line,
        column: first?.column,
        message: `Repeated markup utility chain (${grp.tokens.length} tokens x ${grp.occurrences.length} occurrences). Extract to @template ${grp.suggestedTemplateName}.`,
      });
    }
  }

  // 4. Auto-tokenization reverse lookup (#115.4, #153)
  let tokenAuditResult: ReturnType<typeof auditTokenization> | undefined;
  if (runTokens) {
    const noRawColorsAllowFiles =
      typeof config.lint?.noRawColors === 'object' && config.lint.noRawColors
        ? (config.lint.noRawColors.allowFiles ?? [])
        : [];
    const auditTokensCfg = config.audit?.tokens;
    const tokenAllowFiles = [
      ...new Set([
        ...noRawColorsAllowFiles,
        ...(auditTokensCfg?.allowFiles ?? []),
        ...flags.allowFiles,
      ]),
    ];
    const tokenExactOnly = flags.exactOnly || Boolean(auditTokensCfg?.exactOnly);
    const tokenCategories =
      flags.tokenCategories.length > 0 ? flags.tokenCategories : auditTokensCfg?.categories;
    const tokenAuditOpts = {
      allowFiles: tokenAllowFiles,
      exactOnly: tokenExactOnly,
      categories: tokenCategories,
    };

    const readTemplateFiles = () =>
      templateFiles
        .map((absPath) => {
          try {
            return {
              absPath,
              file: path.relative(rootDir, absPath).replace(/\\/g, '/'),
              content: fs.readFileSync(absPath, 'utf8'),
            };
          } catch {
            return null;
          }
        })
        .filter((x): x is { absPath: string; file: string; content: string } => x !== null);

    let fileEntries = readTemplateFiles();
    tokenAuditResult = auditTokenization(ast, fileEntries, tokenAuditOpts);

    if (flags.fix && tokenAuditResult.exactCount > 0) {
      const byFile = new Map<string, typeof tokenAuditResult.findings>();
      for (const f of tokenAuditResult.findings) {
        if (!f.exact) continue;
        const list = byFile.get(f.file) ?? [];
        list.push(f);
        byFile.set(f.file, list);
      }
      let tokenFixed = 0;
      for (const entry of fileEntries) {
        const list = byFile.get(entry.file);
        if (!list || list.length === 0) continue;
        const fixed = applyTokenizationFixes(entry.content, list);
        if (fixed.replacedCount > 0) {
          fs.writeFileSync(entry.absPath, fixed.output, 'utf8');
          fixedFiles++;
          fixedCount += fixed.replacedCount;
          tokenFixed += fixed.replacedCount;
        }
      }
      if (tokenFixed > 0) {
        fileEntries = readTemplateFiles();
        tokenAuditResult = auditTokenization(ast, fileEntries, tokenAuditOpts);
      }
    }

    const tokenCategoryToCode = (
      category: 'color' | 'space' | 'radius' | 'text'
    ): StarfallDiagnostic['code'] => {
      switch (category) {
        case 'space':
          return 'SF_RAW_SPACE_TOKEN';
        case 'radius':
          return 'SF_RAW_RADIUS_TOKEN';
        case 'text':
          return 'SF_RAW_TEXT_TOKEN';
        default:
          return 'SF_NO_RAW_COLOR';
      }
    };

    for (const f of tokenAuditResult.findings) {
      allDiagnostics.push({
        level: 'warning',
        code: tokenCategoryToCode(f.category),
        file: f.file,
        line: f.line,
        column: f.column,
        token: f.rawValue,
        suggestion: f.suggestedToken,
        message: `Raw ${f.category} literal "${f.rawValue}" in "${f.property}" matches ${f.exact ? 'exact' : 'nearest'} @theme token "${f.suggestedToken}".`,
      });
    }
  }

  // 5. Z-index stacking audit (#117.2)
  const zIndexResult = runZIndex ? auditZIndexStacking(ast, { allowFiles }) : undefined;
  if (zIndexResult) {
    for (const d of zIndexResult.diagnostics) {
      allDiagnostics.push({ ...d, file: normalizeDiagnosticFile(d.file, rootDir) });
    }
  }

  // 6. Unused CSS selectors audit (#125)
  let unusedSelectorsResult: StarfallDiagnostic[] | undefined;
  if (runUnusedSelectors) {
    const tplSourcesForUnused = templateFiles
      .map((absPath) => {
        try {
          return {
            file: path.relative(rootDir, absPath).replace(/\\/g, '/'),
            content: fs.readFileSync(absPath, 'utf8'),
          };
        } catch {
          return null;
        }
      })
      .filter((x): x is { file: string; content: string } => x !== null);
    const scannedForUnused = loadScannedMarkup(rootDir, contentPaths);
    const ruleCfg =
      typeof config.lint?.unusedCssSelectors === 'object' && config.lint.unusedCssSelectors
        ? { ...config.lint.unusedCssSelectors, enabled: true }
        : true;
    unusedSelectorsResult = lintUnusedCssSelectors(
      tplSourcesForUnused,
      scannedForUnused.map((m) => m.content),
      ruleCfg,
      { safelist: [...(config.safelist ?? []), ...flags.safelist] }
    );
    for (const d of unusedSelectorsResult) {
      allDiagnostics.push(d);
    }
  }

  // 7. CSS bundle size, layer ratio & selector complexity budget audit (#130, #164.4)
  let budgetResult: ReturnType<typeof analyzeCssBudget> | undefined;
  let budgetRootOut: string | undefined;
  let budgetEntries:
    | Array<{
        name?: string;
        out: string;
        budget: ReturnType<typeof analyzeCssBudget>;
      }>
    | undefined;
  if (runBudget) {
    const compileOpts = resolveCompileOptionsFromConfig(config, flags);
    const configuredEntries = flags.entries.length > 0 ? flags.entries : (config.entries ?? []);
    const auditRootMaster = (rootOut: string) => {
      const scanned = loadScannedMarkup(rootDir, contentPaths);
      const compiledForBudget = compileStarfallAst(ast, {
        ...compileOpts,
        attribute: effectiveAttr,
        content: scanned.map((m) => m.content),
      });
      const budgetLimits = resolveBudgetLimits(config.budget, flags);
      budgetRootOut = rootOut;
      budgetResult = measureCompiledBudget(compiledForBudget.css, budgetLimits, rootOut);
      for (const d of budgetResult.diagnostics) {
        allDiagnostics.push(d);
      }
    };

    if (configuredEntries.length > 0) {
      budgetEntries = [];
      for (const entry of configuredEntries) {
        const entryTplPaths =
          entry.templates && entry.templates.length > 0
            ? entry.templates
            : flags.templates.length > 0
              ? flags.templates
              : config.templates;
        const entryContentPaths =
          entry.content && entry.content.length > 0
            ? entry.content
            : flags.content.length > 0
              ? flags.content
              : config.content;
        const { source: entrySource } = loadStarfallTemplates(rootDir, entryTplPaths);
        const entryAst = parseStarfall(entrySource);
        const entryScanned = loadScannedMarkup(rootDir, entryContentPaths);
        const entrySafelist =
          entry.safelist && entry.safelist.length > 0
            ? [...new Set([...(compileOpts.safelist ?? []), ...entry.safelist])]
            : compileOpts.safelist;
        const compiledEntry = compileStarfallAst(entryAst, {
          ...compileOpts,
          attribute: effectiveAttr,
          minify: entry.minify ?? compileOpts.minify,
          treeShakeTemplates: entry.treeShakeTemplates ?? compileOpts.treeShakeTemplates ?? true,
          ...(entrySafelist ? { safelist: entrySafelist } : {}),
          content: entryScanned.map((m) => m.content),
        });
        const entryLimits = resolveBudgetLimits(config.budget, flags, entry.budget);
        const entryBudget = measureCompiledBudget(compiledEntry.css, entryLimits, entry.out);
        for (const d of entryBudget.diagnostics) {
          allDiagnostics.push(d);
        }
        budgetEntries.push({
          ...(entry.name ? { name: entry.name } : {}),
          out: entry.out,
          budget: entryBudget,
        });
      }

      // Also audit root `config.out` master bundle alongside `budgetEntries` when both
      // `config.out` + `config.budget` (or explicit `-o`) and `config.entries` are present (#164.4)
      const rootOutCandidate = flags.outSpecified ? flags.out : config.out;
      if (
        rootOutCandidate &&
        (flags.outSpecified || (flags.entries.length === 0 && Boolean(config.budget)))
      ) {
        const absRootOut = path.resolve(rootDir, rootOutCandidate);
        const alreadyInEntries = configuredEntries.some(
          (e) => path.resolve(rootDir, e.out) === absRootOut
        );
        if (!alreadyInEntries) {
          auditRootMaster(rootOutCandidate);
        }
      }
    } else {
      auditRootMaster(flags.outSpecified ? flags.out : (config.out ?? 'starfall.css'));
    }
  }

  const normalizedDiags = allDiagnostics.map((d) => ({
    ...d,
    file: normalizeDiagnosticFile(d.file, rootDir),
    ruleId: d.code,
    severity: d.level,
  }));

  const ok =
    normalizedMatches.length === 0 &&
    normalizedGroups.length === 0 &&
    (fuzzyResult?.clusters.length ?? 0) === 0 &&
    (markupDupResult?.groups.length ?? 0) === 0 &&
    (tokenAuditResult?.findings.length ?? 0) === 0 &&
    (zIndexResult?.rawCount ?? 0) === 0 &&
    (unusedSelectorsResult?.length ?? 0) === 0 &&
    (budgetResult?.ok ?? true) &&
    (!budgetEntries || budgetEntries.every((e) => e.budget.ok));

  if (flags.sarif) {
    console.log(
      JSON.stringify(
        formatDiagnosticsAsSarif(allDiagnostics, { toolVersion: getStarfallPackageVersion() }),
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
          minDeclarations,
          fixedCount,
          fixedFiles,
          ...(runDuplicates
            ? { macroMatches: normalizedMatches, duplicateBlocks: normalizedGroups }
            : {}),
          ...(fuzzyResult ? { fuzzyClusters: fuzzyResult.clusters } : {}),
          ...(markupDupResult ? { markupDuplicates: markupDupResult.groups } : {}),
          ...(tokenAuditResult ? { tokenMatches: tokenAuditResult } : {}),
          ...(zIndexResult ? { zIndex: zIndexResult } : {}),
          ...(unusedSelectorsResult ? { unusedSelectors: unusedSelectorsResult } : {}),
          ...(budgetResult ? { budget: budgetResult } : {}),
          ...(budgetEntries ? { budgetEntries } : {}),
          diagnostics: normalizedDiags,
        },
        null,
        2
      )
    );
    return ok ? 0 : 1;
  }

  if (flags.fix && fixedCount > 0) {
    console.log(`Auto-fixed ${fixedCount} audit finding(s) across ${fixedFiles} file(s).`);
  }

  if (normalizedMatches.length > 0) {
    console.log(`Macro reuse opportunities (${normalizedMatches.length}):`);
    for (const m of normalizedMatches) {
      const loc = m.file ? `${m.file}${m.line ? `:${m.line}` : ''}` : m.selector;
      console.log(
        `  [${loc}] "${m.selector}" matches @macro "${m.macroName}" (${m.matchedDeclarations.length} declarations) -> ${m.suggestion}`
      );
    }
  }

  if (normalizedGroups.length > 0) {
    console.log(
      `Duplicate declaration blocks (${normalizedGroups.length} group(s), >= ${minDeclarations} declarations):`
    );
    for (const g of normalizedGroups) {
      const locs = g.occurrences
        .map((o) =>
          o.file ? `${o.file}${o.line ? `:${o.line}` : ''} (${o.selector})` : o.selector
        )
        .join(', ');
      console.log(
        `  - ${g.declarations.length} declarations shared by ${g.occurrences.length} rules: ${locs}`
      );
    }
  }

  if (fuzzyResult && fuzzyResult.clusters.length > 0) {
    console.log(`Fuzzy DRY clusters (${fuzzyResult.clusters.length}):`);
    for (const cl of fuzzyResult.clusters) {
      console.log(
        `  - [${cl.kind}] ${cl.sharedDeclarations.length} shared decls across ${cl.rules.length} rules (~${cl.estimatedLinesSaved} lines saved): ${cl.rules.map((r) => r.selector).join(', ')}`
      );
    }
  }

  if (markupDupResult && markupDupResult.groups.length > 0) {
    console.log(`Repeated markup utility chains (${markupDupResult.groups.length}):`);
    for (const grp of markupDupResult.groups) {
      console.log(
        `  - ${grp.tokens.length} tokens x ${grp.occurrences.length} occurrences (score ${grp.score}): ${grp.tokens.join(' ')}`
      );
      console.log(`    Suggested:\n${grp.suggestedTemplateCss.replace(/^/gm, '      ')}`);
    }
  }

  if (tokenAuditResult && tokenAuditResult.findings.length > 0) {
    console.log(
      `Tokenization opportunities (${tokenAuditResult.findings.length}: ${tokenAuditResult.exactCount} exact, ${tokenAuditResult.approximateCount} approximate):`
    );
    for (const f of tokenAuditResult.findings) {
      console.log(
        `  [${f.file}:${f.line}:${f.column}] ${f.property}: ${f.rawValue} -> ${f.suggestedToken} (${f.exact ? 'exact' : `approx Δ=${f.distance}`})`
      );
    }
  }

  if (zIndexResult) {
    console.log(
      `Z-index stacking table (${zIndexResult.entries.length} rules: ${zIndexResult.tokenCount} tokenized, ${zIndexResult.rawCount} raw${zIndexResult.keywordCount > 0 ? `, ${zIndexResult.keywordCount} keyword` : ''}):`
    );
    for (const entry of zIndexResult.entries) {
      const loc = entry.file ? `${entry.file}${entry.line ? `:${entry.line}` : ''}` : '';
      const badge = entry.usesToken ? '' : entry.resolvedValue === null ? ' [KEYWORD]' : ' [RAW]';
      console.log(
        `  z=${entry.resolvedValue ?? '?'}  ${entry.rawValue}  ${entry.selector}${loc ? ` (${loc})` : ''}${badge}`
      );
    }
    for (const col of zIndexResult.collisions) {
      console.warn(`  [collision] z-index ${col.zIndex}: ${col.selectors.join(', ')}`);
    }
  }

  if (unusedSelectorsResult && unusedSelectorsResult.length > 0) {
    console.log(`Unused CSS selectors (${unusedSelectorsResult.length}):`);
    for (const d of unusedSelectorsResult) {
      console.log(`  [${d.file}:${d.line}:${d.column}] ${d.token}: ${d.message}`);
    }
  }

  const printBudgetReport = (report: ReturnType<typeof analyzeCssBudget>, entryLabel?: string) => {
    const labelSuffix = entryLabel ? ` [${entryLabel}]` : '';
    console.log(
      `CSS bundle budget${labelSuffix} (${report.rawKb} KB raw${report.gzipKb !== undefined ? `, ${report.gzipKb} KB gzip` : ''}; ${report.ruleCount} rules, ${report.selectorCount} selectors, ${report.declarationCount} declarations):`
    );
    for (const [layer, stats] of Object.entries(report.layerBreakdown)) {
      console.log(
        `  - ${layer}: ${stats.kb} KB (${stats.pct}%, ${stats.rules} rules, ${stats.selectors} selectors)`
      );
    }
    const ls = report.layerSummary;
    console.log(
      `  Layer summary: templates+slots+variants ${ls.templateAndSlotKb} KB (${ls.templateAndSlotPct}%) vs utilities ${ls.utilityKb} KB (${ls.utilityPct}%)${ls.templateToUtilityRatio !== null ? ` [ratio ${ls.templateToUtilityRatio}:1]` : ''}`
    );
    for (const v of report.violations) {
      console.error(`  [exceeded] ${v.message}`);
    }
  };

  if (budgetResult) {
    printBudgetReport(budgetResult, budgetEntries && budgetRootOut ? budgetRootOut : undefined);
  }
  if (budgetEntries) {
    for (const item of budgetEntries) {
      printBudgetReport(item.budget, item.name ? `${item.name}: ${item.out}` : item.out);
    }
  }

  if (ok) {
    console.log(`Starfall audit passed across ${templateFiles.length} template file(s).`);
  }

  return ok ? 0 : 1;
}
