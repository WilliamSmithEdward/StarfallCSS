import fs from 'node:fs';
import path from 'node:path';
import {
  auditStarfallDuplicates,
  lintCascadeShadowing,
  lintLayoutSafety,
} from '../core/auditor.js';
import { compileStarfallAst } from '../core/compiler.js';
import { extractCheckableSpans, extractDynamicSfWarnings } from '../core/extractor.js';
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
  type StarfallLintConfig,
} from '../core/linter.js';
import { findAttributeConflicts, validateStarfallAttribute } from '../core/typegen.js';
import type { StarfallDiagnostic } from '../core/types.js';
import { resolveContrastThemes } from '../integrations/config.js';
import {
  checkSymfonyAssetMapperPreflight,
  isStarfallTemplateFile,
  loadScannedMarkup,
} from '../integrations/fs-scan.js';
import type { LspServerContext } from './indexer.js';
import { lineColToRange, offsetToPosition, type LspDiagnostic } from './protocol.js';

export function computeLspDiagnostics(ctx: LspServerContext, uri: string): LspDiagnostic[] {
  const doc = ctx.documents.get(uri);
  if (!doc) return [];

  const config = ctx.getConfig();
  const attribute = ctx.getAttribute();
  const index = ctx.buildWorkspaceIndex();
  const diagnostics: LspDiagnostic[] = [];

  const pushDiag = (d: StarfallDiagnostic, fallbackLen: number = 1) => {
    const len = Math.max(1, d.token?.length ?? fallbackLen);
    diagnostics.push({
      range: lineColToRange(doc.text, d.line ?? 1, d.column ?? 1, len),
      severity: d.level === 'error' ? 1 : 2,
      code: d.code,
      source: 'starfallcss',
      message: d.message,
    });
  };

  if (isStarfallTemplateFile(doc.filePath)) {
    let resolvedContrastThemes: Record<string, Record<string, string>> | undefined;
    try {
      resolvedContrastThemes = resolveContrastThemes(config, ctx.rootDir);
    } catch {
      resolvedContrastThemes = undefined;
    }
    const compiled = compileStarfallAst(index.ast, {
      attribute,
      includeDefaultDarkTheme: config.includeDefaultDarkTheme,
      autoMotionReduce: config.autoMotionReduce,
      rtlSelector: config.rtlSelector,
      contrastThemes: resolvedContrastThemes,
      contrastPairs: config.contrastPairs,
      contrastIgnoreSelectors: config.contrastIgnoreSelectors,
    });
    const absTarget = path.resolve(doc.filePath);

    for (const d of compiled.diagnostics) {
      if (!d.file || path.resolve(d.file) === absTarget) {
        pushDiag(d);
      }
    }

    for (const preflightDiag of checkSymfonyAssetMapperPreflight(ctx.rootDir, [absTarget])) {
      pushDiag(preflightDiag);
    }

    const relFile = path.relative(ctx.rootDir, absTarget).replace(/\\/g, '/');
    if (config.lint) {
      for (const d of lintStarfallSource(doc.text, relFile, config.lint)) {
        pushDiag(d);
      }
    }

    const lintCfg: StarfallLintConfig = config.lint ?? {};
    if (
      lintCfg.noDuplicates &&
      (lintCfg.noDuplicates === true || lintCfg.noDuplicates.enabled !== false)
    ) {
      const dupOpts = typeof lintCfg.noDuplicates === 'object' ? lintCfg.noDuplicates : {};
      const dupAudit = auditStarfallDuplicates(index.ast, dupOpts);
      for (const d of dupAudit.diagnostics) {
        if (!d.file || path.resolve(d.file) === absTarget) {
          pushDiag(d);
        }
      }
    }
    if (
      lintCfg.cascadeShadowing &&
      (lintCfg.cascadeShadowing === true || lintCfg.cascadeShadowing.enabled !== false)
    ) {
      for (const d of lintCascadeShadowing(index.ast, lintCfg.cascadeShadowing)) {
        if (!d.file || path.resolve(d.file) === absTarget) {
          pushDiag(d);
        }
      }
    }
    if (
      lintCfg.layoutSafety &&
      (lintCfg.layoutSafety === true || lintCfg.layoutSafety.enabled !== false)
    ) {
      for (const d of lintLayoutSafety(index.ast, lintCfg.layoutSafety)) {
        if (!d.file || path.resolve(d.file) === absTarget) {
          pushDiag(d);
        }
      }
    }
    if (
      lintCfg.noContainerOpacity &&
      (lintCfg.noContainerOpacity === true || lintCfg.noContainerOpacity.enabled !== false)
    ) {
      for (const d of lintContainerOpacity(index.ast, lintCfg.noContainerOpacity)) {
        if (!d.file || path.resolve(d.file) === absTarget) {
          pushDiag(d);
        }
      }
    }
    if (
      lintCfg.unusedCssSelectors &&
      (lintCfg.unusedCssSelectors === true || lintCfg.unusedCssSelectors.enabled !== false)
    ) {
      const scannedMarkup = loadScannedMarkup(ctx.rootDir, config.content).map((m) => m.content);
      for (const openDoc of ctx.documents.values()) {
        if (!isStarfallTemplateFile(openDoc.filePath)) scannedMarkup.push(openDoc.text);
      }
      for (const d of lintUnusedCssSelectors(
        [{ file: relFile, content: doc.text }],
        scannedMarkup,
        lintCfg.unusedCssSelectors,
        { safelist: config.safelist }
      )) {
        pushDiag(d);
      }
    }
    if (
      lintCfg.unusedTokens ||
      lintCfg.unusedTemplates ||
      lintCfg.unusedMacros ||
      lintCfg.unusedKeyframes
    ) {
      const scannedMarkup = loadScannedMarkup(ctx.rootDir, config.content).map((m) => m.content);
      for (const openDoc of ctx.documents.values()) {
        if (!isStarfallTemplateFile(openDoc.filePath)) scannedMarkup.push(openDoc.text);
      }
      const unused = findUnusedStarfallSymbols(
        index.ast,
        index.templateFiles,
        scannedMarkup,
        attribute,
        {
          includeReset: config.includeReset ?? true,
          includeFocusReset: Boolean(config.includeFocusReset),
          safelist: config.safelist,
        }
      );
      if (lintCfg.unusedTokens) {
        for (const tok of unused.unusedTokens) {
          if (!tok.file || path.resolve(tok.file) === absTarget) {
            pushDiag({
              level: 'warning',
              code: 'SF_UNUSED_TOKEN',
              token: `$${tok.name}`,
              line: tok.line,
              column: tok.column,
              message: `Unused @theme token "$${tok.name}".`,
            });
          }
        }
      }
      if (lintCfg.unusedTemplates) {
        for (const tpl of unused.unusedTemplates) {
          if (!tpl.file || path.resolve(tpl.file) === absTarget) {
            pushDiag({
              level: 'warning',
              code: 'SF_UNUSED_TEMPLATE',
              token: tpl.name,
              line: tpl.line,
              column: tpl.column,
              message: `Unused @template "${tpl.name}".`,
            });
          }
        }
      }
      if (lintCfg.unusedMacros) {
        for (const mac of unused.unusedMacros) {
          if (!mac.file || path.resolve(mac.file) === absTarget) {
            pushDiag({
              level: 'warning',
              code: 'SF_UNUSED_MACRO',
              token: mac.name,
              line: mac.line,
              column: mac.column,
              message: `Unused @macro "${mac.name}".`,
            });
          }
        }
      }
      if (lintCfg.unusedKeyframes) {
        for (const kf of unused.unusedKeyframes) {
          if (!kf.file || path.resolve(kf.file) === absTarget) {
            pushDiag({
              level: 'warning',
              code: 'SF_UNUSED_KEYFRAME',
              token: kf.name,
              line: kf.line,
              column: kf.column,
              message: `Unused @keyframes "${kf.name}".`,
            });
          }
        }
      }
    }

    return diagnostics;
  }

  // Markup / TS / JS / JSX / TSX diagnostics for `data-sf`
  const relFile = path.relative(ctx.rootDir, doc.filePath).replace(/\\/g, '/');
  const spans = extractCheckableSpans(doc.text, attribute);
  for (const span of spans) {
    const pos = offsetToPosition(doc.text, span.offset);
    const attrDiags = validateStarfallAttribute(span.attrValue, index.typegen, {
      file: relFile,
      line: pos.line + 1,
    });
    for (const d of attrDiags) {
      let tokOffset = span.offset;
      if (d.token) {
        const searchLimit = span.isStaticAttribute
          ? span.offset + span.attrValue.length + 32
          : span.offset + Math.max(240, span.attrValue.length * 2 + 80);
        const directIdx = doc.text.indexOf(d.token, span.offset);
        if (directIdx >= 0 && directIdx < searchLimit) {
          tokOffset = directIdx;
        }
      }
      const startPos = offsetToPosition(doc.text, tokOffset);
      const endPos = offsetToPosition(doc.text, tokOffset + Math.max(1, d.token?.length ?? 1));
      diagnostics.push({
        range: { start: startPos, end: endPos },
        severity: d.level === 'error' ? 1 : 2,
        code: d.code,
        source: 'starfallcss',
        message: d.message,
      });
    }

    if (span.isStaticAttribute) {
      for (const conflict of findAttributeConflicts(span.attrValue)) {
        diagnostics.push({
          range: {
            start: pos,
            end: offsetToPosition(doc.text, span.offset + Math.max(1, span.attrValue.length)),
          },
          severity: 2,
          code: 'SF_ATTRIBUTE_CONFLICT',
          source: 'starfallcss',
          message: `Conflict on "${conflict.property}" (${conflict.scope}): ${conflict.tokens.join(', ')} (winner: ${conflict.winner}).`,
        });
      }
    }
  }

  if (config.lint?.forbidClassesOnDataSf) {
    for (const d of lintMarkupForbiddenClasses(
      doc.text,
      relFile,
      attribute,
      config.lint.forbidClassesOnDataSf
    )) {
      pushDiag(d);
    }
  }

  if (
    config.lint?.noDeadClasses &&
    (config.lint.noDeadClasses === true || config.lint.noDeadClasses.enabled !== false)
  ) {
    const compiledForClasses = compileStarfallAst(index.ast, { attribute });
    const cssTexts = [compiledForClasses.css];
    if (typeof config.lint.noDeadClasses === 'object') {
      for (const extCss of config.lint.noDeadClasses.externalCss ?? []) {
        const absExt = path.resolve(ctx.rootDir, extCss);
        try {
          cssTexts.push(fs.readFileSync(absExt, 'utf8'));
        } catch {
          // Skip missing or unreadable file
        }
      }
    }
    const definedClasses = collectDefinedCssClasses(cssTexts);
    const domHooks = collectDomQueryClasses([doc.text]);
    const candidates = {
      templates: index.typegen.schema.filter((s) => !s.isStdlib).map((s) => s.name),
      slots: [...new Set(index.typegen.schema.flatMap((s) => s.slots))],
    };
    for (const d of lintDeadClasses(
      doc.text,
      relFile,
      attribute,
      definedClasses,
      domHooks,
      candidates,
      config.lint.noDeadClasses
    )) {
      pushDiag(d);
    }
  }

  if (config.lint?.noInlineStyles) {
    for (const d of lintNoInlineStyles(doc.text, relFile, config.lint.noInlineStyles)) {
      pushDiag(d);
    }
  }

  if (
    config.lint?.warnDynamicSf &&
    (config.lint.warnDynamicSf === true || config.lint.warnDynamicSf.enabled !== false)
  ) {
    for (const d of extractDynamicSfWarnings(doc.text, relFile, attribute)) {
      pushDiag(d);
    }
  }

  for (const d of lintTemplateSlotContracts(
    doc.text,
    relFile,
    attribute,
    index.typegen.schema,
    config.lint?.validateSlotContracts
  )) {
    pushDiag(d);
  }

  return diagnostics;
}
