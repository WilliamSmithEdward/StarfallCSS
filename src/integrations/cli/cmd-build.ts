import fs from 'node:fs';
import path from 'node:path';
import type { analyzeCssBudget } from '../../core/budget.js';
import { compileStarfallAst } from '../../core/compiler.js';
import { extractUtilityFirstLocations } from '../../core/extractor.js';
import { parseStarfall } from '../../core/parser.js';
import type { StarfallDiagnostic } from '../../core/types.js';
import { generateStrictStarfallTypes } from '../../core/typegen.js';
import { getContrastThemesFilePath, loadStarfallConfig } from '../config.js';
import {
  checkSymfonyAssetMapperPreflight,
  formatDiagnostic,
  isIgnoredProjectPath,
  isStarfallTemplateFile,
  loadScannedMarkup,
  loadStarfallTemplates,
  MARKUP_EXTENSIONS,
  normalizeDiagnosticFile,
  normalizeLineEndings,
  writeStrictStarfallTypesIfChanged,
} from '../fs-scan.js';
import {
  measureCompiledBudget,
  parseFlags,
  rejectUnknownCliFlags,
  resolveBudgetLimits,
  resolveCompileOptionsFromConfig,
  STARTER_TEMPLATE,
  SYMFONY_TWIG_MACRO_TEMPLATE,
  type ParsedCliFlags,
} from './flags.js';

function writeStarterFileIfMissing(rootDir: string, relPath: string, content: string): boolean {
  const absPath = path.resolve(rootDir, relPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  try {
    fs.writeFileSync(absPath, content, { encoding: 'utf8', flag: 'wx' });
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
      return false;
    }
    throw err;
  }
}

export function runInitCommand(flagArgs: string[], rootDir: string): number {
  const flags = parseFlags(flagArgs, rootDir);
  if (rejectUnknownCliFlags(flags)) return 1;

  if (flags.symfony) {
    const relTemplate = flags.positionals[0] || 'styles/app.sf.css';
    const relConfig = 'starfall.config.json';
    const relMacro = 'templates/_starfall.html.twig';
    const symfonyConfig = `${JSON.stringify(
      {
        $schema: './node_modules/starfallcss/starfall.config.schema.json',
        templates: [relTemplate.replace(/\\/g, '/')],
        content: ['templates', 'assets', 'src'],
        out: 'assets/styles/starfall.built.css',
        treeShakeTemplates: true,
      },
      null,
      2
    )}\n`;

    const created: string[] = [];
    const skipped: string[] = [];
    for (const [rel, body] of [
      [relTemplate, STARTER_TEMPLATE],
      [relConfig, symfonyConfig],
      [relMacro, SYMFONY_TWIG_MACRO_TEMPLATE],
    ] as const) {
      if (writeStarterFileIfMissing(rootDir, rel, body)) {
        created.push(rel);
      } else {
        skipped.push(rel);
      }
    }
    if (created.length > 0) {
      console.log(`Created Symfony/Twig StarfallCSS scaffold: ${created.join(', ')}`);
    }
    if (skipped.length > 0) {
      console.log(`Kept existing file(s): ${skipped.join(', ')}`);
    }
    console.log(
      `Next steps: run "npx starfall build --watch", import "./styles/starfall.built.css" in assets/app.js, and use {% import '_starfall.html.twig' as sf %} in Twig Components.`
    );
    return 0;
  }

  const relTarget = flags.positionals[0] || 'starfall.sf.css';
  if (!writeStarterFileIfMissing(rootDir, relTarget, STARTER_TEMPLATE)) {
    console.log(`Starter file already exists: ${relTarget}`);
    return 0;
  }
  console.log(`Created ${relTarget} (run "npx starfall build" or add starfallVite() to compile).`);
  return 0;
}

function formatExpectedCompiledCss(
  absOutPath: string,
  css: string,
  map: string | undefined,
  isInlineSourceMap: boolean = false
): { cssText: string; mapPath?: string; mapText?: string } {
  if (map && !isInlineSourceMap) {
    const mapPath = `${absOutPath}.map`;
    const mapBase = path.basename(mapPath);
    return {
      cssText: `${css}\n/*# sourceMappingURL=${mapBase} */\n`,
      mapPath,
      mapText: map,
    };
  }
  return { cssText: css };
}

let atomicWriteSeq = 0;

function writeFileIfChangedAtomically(absPath: string, nextContent: string): boolean {
  const existing = readFileUtf8OrNull(absPath);
  if (existing !== null && existing === nextContent) {
    return false;
  }
  const dir = path.dirname(absPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(absPath)}.${process.pid}.${++atomicWriteSeq}.tmp`
  );
  try {
    fs.writeFileSync(tmpPath, nextContent, 'utf8');
    fs.renameSync(tmpPath, absPath);
  } catch (err) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // Ignore temp file cleanup error
    }
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') {
      fs.writeFileSync(absPath, nextContent, 'utf8');
      return true;
    }
    throw err;
  }
  return true;
}

function writeCompiledOutputWithOptionalSourceMap(
  absOutPath: string,
  css: string,
  map: string | undefined,
  isInlineSourceMap: boolean = false
): string | undefined {
  const expected = formatExpectedCompiledCss(absOutPath, css, map, isInlineSourceMap);
  if (expected.mapPath && expected.mapText !== undefined) {
    writeFileIfChangedAtomically(expected.mapPath, expected.mapText);
  }
  writeFileIfChangedAtomically(absOutPath, expected.cssText);
  return expected.mapPath;
}

function readFileUtf8OrNull(absPath: string): string | null {
  try {
    return fs.readFileSync(absPath, 'utf8');
  } catch {
    return null;
  }
}

function checkCompiledOutputMatchesDisk(
  rootDir: string,
  absOutPath: string,
  css: string,
  map: string | undefined,
  isInlineSourceMap: boolean = false
): string[] {
  const stale: string[] = [];
  const expected = formatExpectedCompiledCss(absOutPath, css, map, isInlineSourceMap);
  const existingCss = readFileUtf8OrNull(absOutPath);
  if (
    existingCss === null ||
    normalizeLineEndings(existingCss) !== normalizeLineEndings(expected.cssText)
  ) {
    stale.push(path.relative(rootDir, absOutPath).replace(/\\/g, '/'));
  }
  if (expected.mapPath && expected.mapText !== undefined) {
    const existingMap = readFileUtf8OrNull(expected.mapPath);
    if (
      existingMap === null ||
      normalizeLineEndings(existingMap) !== normalizeLineEndings(expected.mapText)
    ) {
      stale.push(path.relative(rootDir, expected.mapPath).replace(/\\/g, '/'));
    }
  }
  return stale;
}

export function runBuildCommand(flags: ParsedCliFlags): number {
  if (rejectUnknownCliFlags(flags)) return 1;
  const { rootDir } = flags;
  const { config, configPath } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const contrastThemesFile = getContrastThemesFilePath(config, rootDir);
  const baseCompileOpts = resolveCompileOptionsFromConfig(config, flags);
  const effectiveAttr = baseCompileOpts.attribute ?? 'data-sf';
  const strictTypesOpts = {
    includeStdlib: flags.stdlib,
    augmentHelper: flags.augmentHelper ?? config.augmentHelper,
    augmentJsx: flags.augmentJsx ?? config.augmentJsx,
    attribute: effectiveAttr,
  };
  const configuredEntries = flags.entries.length > 0 ? flags.entries : (config.entries ?? []);

  const defaultOutRel = flags.outSpecified ? flags.out : (config.out ?? flags.out);
  const defaultTypesRel = flags.types || config.types || '';
  const resolvedOut = path.resolve(rootDir, defaultOutRel);
  const resolvedDts = defaultTypesRel ? path.resolve(rootDir, defaultTypesRel) : '';
  const watchedOutPaths = new Set<string>([
    resolvedOut,
    `${resolvedOut}.map`,
    ...(resolvedDts ? [resolvedDts] : []),
    ...configuredEntries.flatMap((e) => {
      const abs = path.resolve(rootDir, e.out);
      return [abs, `${abs}.map`, ...(e.types ? [path.resolve(rootDir, e.types)] : [])];
    }),
  ]);

  const runSingleBuild = (isRebuild: boolean = false): number => {
    const t0 = performance.now();

    if (configuredEntries.length > 0) {
      const entryReports: Array<{
        name?: string;
        out: string;
        mapOut?: string;
        staleFiles?: string[];
        budget?: ReturnType<typeof analyzeCssBudget>;
        emittedTemplates: string[];
        matchedUtilities: string[];
        diagnostics: StarfallDiagnostic[];
      }> = [];
      let allOk = true;
      let anyBudgetFailed = false;
      const allStaleFiles: string[] = [];

      for (const entry of configuredEntries) {
        const tplPaths =
          entry.templates && entry.templates.length > 0
            ? entry.templates
            : flags.templates.length > 0
              ? flags.templates
              : config.templates;
        const contentPaths =
          entry.content && entry.content.length > 0
            ? entry.content
            : flags.content.length > 0
              ? flags.content
              : config.content;

        const { files: entryTemplateFiles, source: tplSource } = loadStarfallTemplates(
          rootDir,
          tplPaths
        );
        const entryPreflight = checkSymfonyAssetMapperPreflight(rootDir, entryTemplateFiles);
        const scanned = loadScannedMarkup(rootDir, contentPaths);
        const ast = parseStarfall(tplSource);
        const absEntryOut = path.resolve(rootDir, entry.out);
        const entrySourceMap = entry.sourceMap ?? baseCompileOpts.sourceMap ?? false;
        const isInlineMap = entrySourceMap === 'inline';
        const utilityLocations = entrySourceMap
          ? extractUtilityFirstLocations(
              scanned.map((m) => ({ file: m.filePath, content: m.content })),
              effectiveAttr
            )
          : undefined;
        const entrySafelist =
          entry.safelist && entry.safelist.length > 0
            ? [...new Set([...(baseCompileOpts.safelist ?? []), ...entry.safelist])]
            : baseCompileOpts.safelist;
        const entryContrastIgnore =
          entry.contrastIgnoreSelectors && entry.contrastIgnoreSelectors.length > 0
            ? [
                ...new Set([
                  ...(baseCompileOpts.contrastIgnoreSelectors ?? []),
                  ...entry.contrastIgnoreSelectors,
                ]),
              ]
            : baseCompileOpts.contrastIgnoreSelectors;
        const compiled = compileStarfallAst(ast, {
          ...baseCompileOpts,
          attribute: effectiveAttr,
          minify: entry.minify ?? baseCompileOpts.minify,
          sourceMap: entrySourceMap,
          sourceMapFile: path.basename(absEntryOut),
          sourceMapBaseDir: path.dirname(absEntryOut),
          utilityLocations,
          treeShakeTemplates:
            entry.treeShakeTemplates ?? baseCompileOpts.treeShakeTemplates ?? true,
          ...(entrySafelist ? { safelist: entrySafelist } : {}),
          ...(entryContrastIgnore ? { contrastIgnoreSelectors: entryContrastIgnore } : {}),
          content: scanned.map((m) => m.content),
        });

        if (compiled.diagnostics.length > 0) allOk = false;
        const entryLimits = resolveBudgetLimits(config.budget, flags, entry.budget);
        const entryBudget = entryLimits
          ? measureCompiledBudget(compiled.css, entryLimits, entry.out)
          : undefined;
        if (entryBudget && !entryBudget.ok) {
          allOk = false;
          anyBudgetFailed = true;
        }
        if (!flags.json) {
          for (const diag of [...compiled.diagnostics, ...entryPreflight]) {
            console.warn(`[starfall] ${formatDiagnostic(diag, rootDir)}`);
          }
          if (entryBudget && !entryBudget.ok) {
            for (const v of entryBudget.violations) {
              console.error(`[starfall budget] ${entry.out}: ${v.message}`);
            }
          }
        }

        let mapOut: string | undefined;
        let staleFiles: string[] = [];
        if (flags.check) {
          staleFiles = checkCompiledOutputMatchesDisk(
            rootDir,
            absEntryOut,
            compiled.css,
            compiled.map,
            isInlineMap
          );
          if (entry.types) {
            const expectedDts = generateStrictStarfallTypes(ast, strictTypesOpts).dts;
            const absTypes = path.resolve(rootDir, entry.types);
            const existingDts = readFileUtf8OrNull(absTypes);
            if (
              existingDts === null ||
              normalizeLineEndings(existingDts) !== normalizeLineEndings(expectedDts)
            ) {
              staleFiles.push(path.relative(rootDir, absTypes).replace(/\\/g, '/'));
            }
          }
          if (staleFiles.length > 0) {
            allOk = false;
            allStaleFiles.push(...staleFiles);
          }
        } else {
          mapOut = writeCompiledOutputWithOptionalSourceMap(
            absEntryOut,
            compiled.css,
            compiled.map,
            isInlineMap
          );
          if (entry.types) {
            writeStrictStarfallTypesIfChanged(rootDir, entry.types, ast, strictTypesOpts);
          }
        }

        entryReports.push({
          name: entry.name,
          out: entry.out,
          ...(mapOut ? { mapOut: path.relative(rootDir, mapOut).replace(/\\/g, '/') } : {}),
          ...(flags.check ? { staleFiles } : {}),
          ...(entryBudget ? { budget: entryBudget } : {}),
          emittedTemplates: compiled.emittedTemplates,
          matchedUtilities: compiled.matchedUtilities,
          diagnostics: [
            ...compiled.diagnostics.map((d) => ({
              ...d,
              file: normalizeDiagnosticFile(d.file, rootDir),
            })),
            ...entryPreflight,
            ...(entryBudget ? entryBudget.diagnostics : []),
          ],
        });
      }

      // Emit or verify top-level `config.types` once across all templates in multi-entry mode (#152)
      let topTypesTemplateCount = 0;
      if (defaultTypesRel) {
        const topTemplatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
        const { source: topTplSource } = loadStarfallTemplates(rootDir, topTemplatePaths);
        const topAst = parseStarfall(topTplSource);
        if (flags.check) {
          const expectedDts = generateStrictStarfallTypes(topAst, strictTypesOpts).dts;
          const existingDts = readFileUtf8OrNull(resolvedDts);
          if (
            existingDts === null ||
            normalizeLineEndings(existingDts) !== normalizeLineEndings(expectedDts)
          ) {
            allOk = false;
            allStaleFiles.push(path.relative(rootDir, resolvedDts).replace(/\\/g, '/'));
          }
        } else {
          const topTypegen = writeStrictStarfallTypesIfChanged(
            rootDir,
            defaultTypesRel,
            topAst,
            strictTypesOpts
          );
          if (topTypegen) {
            topTypesTemplateCount = topTypegen.templates.length;
            if (!isRebuild && !flags.json) {
              console.log(
                `Generated TypeScript definitions for ${topTypegen.templates.length} template(s) -> ${defaultTypesRel}`
              );
            }
          }
        }
      }

      const ms = Math.round(performance.now() - t0);
      if (flags.json && !isRebuild) {
        console.log(
          JSON.stringify(
            {
              ok: allOk,
              ...(flags.check ? { check: true, staleFiles: allStaleFiles } : {}),
              ...(defaultTypesRel
                ? { types: defaultTypesRel, typegenTemplates: topTypesTemplateCount }
                : {}),
              entries: entryReports,
              durationMs: ms,
            },
            null,
            2
          )
        );
        return (flags.check && allStaleFiles.length > 0) || anyBudgetFailed ? 1 : 0;
      }

      if (flags.check) {
        if (allStaleFiles.length === 0 && !anyBudgetFailed) {
          console.log(
            `Starfall build check passed: ${entryReports.length} entry artifact(s) are up to date.`
          );
          return 0;
        }
        if (allStaleFiles.length > 0) {
          console.error(
            `Starfall build check failed: stale or missing artifact(s): ${allStaleFiles.join(', ')}. Run "npx starfall build" to update.`
          );
        }
        return 1;
      }

      for (const rep of entryReports) {
        console.log(
          `${isRebuild ? '[watch] Recompiled' : 'Compiled'} ${rep.emittedTemplates.length} template(s) and ${rep.matchedUtilities.length} utility token(s) -> ${rep.out}${isRebuild ? ` (${ms}ms)` : ''}`
        );
      }
      return anyBudgetFailed ? 1 : 0;
    }

    const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
    const contentPaths = flags.content.length > 0 ? flags.content : config.content;
    const { files: templateFiles, source: templateSource } = loadStarfallTemplates(
      rootDir,
      templatePaths
    );
    const singlePreflight = checkSymfonyAssetMapperPreflight(rootDir, templateFiles);
    const scannedMarkup = loadScannedMarkup(rootDir, contentPaths);
    const templateAst = parseStarfall(templateSource);
    const isInlineMap = baseCompileOpts.sourceMap === 'inline';
    const utilityLocations = baseCompileOpts.sourceMap
      ? extractUtilityFirstLocations(
          scannedMarkup.map((m) => ({ file: m.filePath, content: m.content })),
          effectiveAttr
        )
      : undefined;
    const compiled = compileStarfallAst(templateAst, {
      ...baseCompileOpts,
      attribute: effectiveAttr,
      sourceMapFile: path.basename(resolvedOut),
      sourceMapBaseDir: path.dirname(resolvedOut),
      utilityLocations,
      content: scannedMarkup.map((m) => m.content),
    });

    const singleBudgetLimits = resolveBudgetLimits(config.budget, flags);
    const singleBudget = singleBudgetLimits
      ? measureCompiledBudget(compiled.css, singleBudgetLimits, defaultOutRel)
      : undefined;

    if (!flags.json) {
      for (const diag of [...compiled.diagnostics, ...singlePreflight]) {
        console.warn(`[starfall] ${formatDiagnostic(diag, rootDir)}`);
      }
      if (singleBudget && !singleBudget.ok) {
        for (const v of singleBudget.violations) {
          console.error(`[starfall budget] ${defaultOutRel}: ${v.message}`);
        }
      }
    }

    if (flags.check) {
      const staleFiles = checkCompiledOutputMatchesDisk(
        rootDir,
        resolvedOut,
        compiled.css,
        compiled.map,
        isInlineMap
      );
      if (defaultTypesRel) {
        const expectedDts = generateStrictStarfallTypes(templateAst, strictTypesOpts).dts;
        const existingDts = readFileUtf8OrNull(resolvedDts);
        if (
          existingDts === null ||
          normalizeLineEndings(existingDts) !== normalizeLineEndings(expectedDts)
        ) {
          staleFiles.push(path.relative(rootDir, resolvedDts).replace(/\\/g, '/'));
        }
      }
      const ms = Math.round(performance.now() - t0);
      const budgetOk = singleBudget ? singleBudget.ok : true;
      const checkOk = staleFiles.length === 0 && compiled.diagnostics.length === 0 && budgetOk;
      if (flags.json) {
        console.log(
          JSON.stringify(
            {
              ok: checkOk,
              check: true,
              out: defaultOutRel,
              staleFiles,
              ...(singleBudget ? { budget: singleBudget } : {}),
              durationMs: ms,
              diagnostics: [
                ...compiled.diagnostics.map((d) => ({
                  ...d,
                  file: normalizeDiagnosticFile(d.file, rootDir),
                })),
                ...singlePreflight,
                ...(singleBudget ? singleBudget.diagnostics : []),
              ],
            },
            null,
            2
          )
        );
      } else if (staleFiles.length === 0 && budgetOk) {
        console.log(`Starfall build check passed: ${defaultOutRel} is up to date.`);
      } else if (staleFiles.length > 0) {
        console.error(
          `Starfall build check failed: stale or missing artifact(s): ${staleFiles.join(', ')}. Run "npx starfall build" to update.`
        );
      }
      return staleFiles.length === 0 && budgetOk ? 0 : 1;
    }

    const mapOut = writeCompiledOutputWithOptionalSourceMap(
      resolvedOut,
      compiled.css,
      compiled.map,
      isInlineMap
    );

    let typegenCount = 0;
    if (defaultTypesRel) {
      const typegen = writeStrictStarfallTypesIfChanged(
        rootDir,
        defaultTypesRel,
        templateAst,
        strictTypesOpts
      );
      if (typegen) {
        typegenCount = typegen.templates.length;
        if (!isRebuild && !flags.json) {
          console.log(
            `Generated TypeScript definitions for ${typegen.templates.length} template(s) -> ${defaultTypesRel}`
          );
        }
      }
    }

    const ms = Math.round(performance.now() - t0);
    const budgetOk = singleBudget ? singleBudget.ok : true;
    if (flags.json && !isRebuild) {
      console.log(
        JSON.stringify(
          {
            ok: compiled.diagnostics.length === 0 && budgetOk,
            out: defaultOutRel,
            ...(mapOut ? { mapOut: path.relative(rootDir, mapOut).replace(/\\/g, '/') } : {}),
            types: defaultTypesRel || undefined,
            typegenTemplates: defaultTypesRel ? typegenCount : undefined,
            ...(singleBudget ? { budget: singleBudget } : {}),
            emittedTemplates: compiled.emittedTemplates,
            matchedUtilities: compiled.matchedUtilities,
            durationMs: ms,
            diagnostics: [
              ...compiled.diagnostics.map((d) => ({
                ...d,
                file: normalizeDiagnosticFile(d.file, rootDir),
              })),
              ...(singleBudget ? singleBudget.diagnostics : []),
            ],
          },
          null,
          2
        )
      );
      return budgetOk ? 0 : 1;
    }

    if (isRebuild) {
      console.log(
        `[watch] Recompiled ${compiled.emittedTemplates.length} template(s) and ${compiled.matchedUtilities.length} utility token(s) -> ${defaultOutRel} (${ms}ms)`
      );
    } else {
      console.log(
        `Compiled ${compiled.emittedTemplates.length} template(s) and ${compiled.matchedUtilities.length} utility token(s) -> ${defaultOutRel}`
      );
    }
    return budgetOk ? 0 : 1;
  };

  const exitCode = runSingleBuild(false);
  if (flags.check || (!flags.watch && exitCode !== 0)) return exitCode;

  if (flags.watch) {
    console.log(`Watching ${rootDir} for Starfall template and markup changes...`);
    let timer: ReturnType<typeof setTimeout> | null = null;
    fs.watch(rootDir, { recursive: true }, (_event, filename) => {
      if (!filename) return;
      const absChanged = path.resolve(rootDir, filename);
      if (watchedOutPaths.has(absChanged)) return;
      if (isIgnoredProjectPath(filename)) {
        return;
      }
      if (filename.endsWith('.d.ts')) return;
      const ext = path.extname(filename).toLowerCase();
      const isWatchedConfig =
        (configPath && absChanged === path.resolve(configPath)) ||
        (contrastThemesFile && absChanged === path.resolve(contrastThemesFile));
      if (!isStarfallTemplateFile(filename) && !MARKUP_EXTENSIONS.has(ext) && !isWatchedConfig) {
        return;
      }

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
