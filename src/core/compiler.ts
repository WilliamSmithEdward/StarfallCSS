import { extractDynamicSfWarnings, extractTokensFromContent } from './extractor.js';
import { minifyCss } from './minify.js';
import {
  getAstLocation,
  getAstSourceContents,
  getRawCssLocations,
  MAX_LOOP_ITERATIONS,
  parseStarfall,
  type AstLocation,
} from './parser.js';
import {
  buildSourceMapV3,
  encodeInlineSourceMapComment,
  type SourceMappingPoint,
} from './sourcemap.js';
import { isUnsafeKey, suggestClosest } from './theme.js';
import type {
  CompiledLayers,
  CompileOptions,
  CompileResult,
  StarfallAST,
  StarfallDiagnostic,
  StarfallLayerTier,
} from './types.js';
import { KEYFRAME_DEFINITIONS } from './utilities.js';
import {
  classifyThemePaletteMode,
  detectLayeredContrastIssues,
  evaluateTokenColorExpr,
  evaluateTokenizedBlockContrast,
} from './compiler/contrast.js';
import {
  emitStatementsForSelector,
  emitTemplateRules,
  parseTemplateCallOverrides,
  type TemplateEmissionContext,
} from './compiler/emit.js';
import {
  collectReachableTemplates,
  resolveTemplateGraph,
  type ResolvedTemplate,
} from './compiler/graph.js';
import {
  buildLayerOrderHeader,
  FOCUS_RESET_CSS,
  HIDDEN_RESET_CSS,
  INTERPOLATE_SIZE_RESET_CSS,
  RESET_CSS,
  SCRIPT_LINE_HEIGHT_CSS,
} from './compiler/resets.js';
import {
  advanceGenPos,
  attrTokenSelector,
  detectUnexpandedSyntaxInCss,
  emitUtilityRule,
  evaluateRawCssBody,
  evaluateRawCssChunk,
  matchesTemplateSafelist,
  matchSafelistPattern,
  PARAM_TEMPLATE_CALL_RE,
  type EmittedRuleChunk,
} from './compiler/selectors.js';
import {
  buildThemeTokensChunk,
  collectBaseKnownTokens,
  collectReachableThemeVars,
  resolveThemePalettes,
} from './compiler/theme-palettes.js';

export function compileStarfallAst(ast: StarfallAST, options: CompileOptions = {}): CompileResult {
  const attribute = options.attribute ?? 'data-sf';
  const includeReset = options.includeReset ?? true;
  const includeHiddenReset = options.includeHiddenReset ?? includeReset;
  const includeFocusReset = options.includeFocusReset ?? false;
  const includeScriptLineHeight = options.includeScriptLineHeight ?? false;
  const includeInterpolateSize = options.includeInterpolateSize ?? false;
  const includeTheme = options.includeTheme ?? true;
  const autoMotionReduce = options.autoMotionReduce ?? false;
  const rtlSelector = options.rtlSelector ?? 'both';
  const shouldMinify = options.minify ?? false;
  const shouldSourceMap = Boolean(options.sourceMap);
  const inlineSourceMap = options.sourceMap === 'inline';

  const diagnostics: StarfallDiagnostic[] = [...ast.diagnostics];

  // Gather candidate markup tokens
  const candidateTokens = new Set<string>();
  if (options.tokens) {
    for (const tok of options.tokens) {
      if (tok && tok !== '|') candidateTokens.add(tok.trim());
    }
  }
  if (options.content) {
    for (let idx = 0; idx < options.content.length; idx++) {
      const markup = options.content[idx];
      const extracted = extractTokensFromContent(markup, attribute);
      for (const tok of extracted) {
        candidateTokens.add(tok);
      }
      if (options.warnDynamicSf) {
        diagnostics.push(...extractDynamicSfWarnings(markup, `content[${idx}]`, attribute));
      }
    }
  }
  if (options.safelist) {
    for (const entry of options.safelist) {
      const trimmed = entry.trim();
      if (trimmed && !trimmed.includes('*')) {
        candidateTokens.add(trimmed);
      }
    }
  }

  const baseKnownTokens = collectBaseKnownTokens(ast, options, candidateTokens);

  // Resolve templates, variants, states, and donut-scoped slots
  const resolvedCache = new Map<string, ResolvedTemplate>();
  const usedKeyframes = new Set<string>();
  const referencedAnimationNames = new Map<string, AstLocation | undefined>();
  const palettes = resolveThemePalettes(ast, options);
  const templateChunks: EmittedRuleChunk[] = [];
  const slotChunks: EmittedRuleChunk[] = [];
  const variantChunks: EmittedRuleChunk[] = [];
  const onlyTemplateSet = options.onlyTemplates ? new Set(options.onlyTemplates) : null;
  const hasContentTokens = Boolean(options.content || options.tokens);
  const hasStdlibFilter = hasContentTokens && options.treeShakeStdlib !== false;
  const shouldTreeShakeTemplates =
    Boolean(options.treeShakeTemplates) && hasContentTokens && !onlyTemplateSet;
  const safelistPatterns = (options.safelist ?? []).map((s) => s.trim()).filter(Boolean);
  const isSafelisted = (name: string): boolean =>
    safelistPatterns.some((pat) => matchSafelistPattern(name, pat));
  const isTemplateSafelisted = (tplName: string): boolean =>
    matchesTemplateSafelist(tplName, safelistPatterns);

  const emissionCtx: TemplateEmissionContext = {
    ast,
    attribute,
    baseKnownTokens,
    palettes,
    resolvedCache,
    autoMotionReduce,
    rtlSelector,
    diagnostics,
    usedKeyframes,
    referencedAnimationNames,
    contrastThemes: options.contrastThemes,
    contrastIgnoreSelectors: options.contrastIgnoreSelectors,
    ...(shouldTreeShakeTemplates
      ? { usedVariantTokens: candidateTokens, usedSlotTokens: candidateTokens, isSafelisted }
      : hasStdlibFilter && !onlyTemplateSet
        ? {
            usedStdlibVariantTokens: candidateTokens,
            usedStdlibSlotTokens: candidateTokens,
            isSafelisted,
          }
        : {}),
    templateChunks,
    slotChunks,
    variantChunks,
  };

  // Compute directly referenced templates when tree-shaking is enabled (#161.1).
  // Parent templates only reached via `extends` / `@use` are still resolved in memory
  // by `resolveTemplateGraph` so child templates inherit their declarations, but we
  // omit standalone `[data-sf~="parent"]` and `@scope ([data-sf~="parent"])` selectors
  // unless `parent` itself appears in markup, `safelist`, or a `@contains` child contract.
  let directEmittedTemplates: Set<string> | null = null;
  if (shouldTreeShakeTemplates) {
    const seeds = new Set<string>();
    for (const tok of candidateTokens) {
      if (Object.hasOwn(ast.templates, tok)) {
        seeds.add(tok);
      } else {
        const callMatch = PARAM_TEMPLATE_CALL_RE.exec(tok);
        if (callMatch && Object.hasOwn(ast.templates, callMatch[1])) {
          seeds.add(callMatch[1]);
        }
      }
    }
    if (safelistPatterns.length > 0) {
      for (const tplName of ast.templateOrder) {
        const tplNode = Object.hasOwn(ast.templates, tplName) ? ast.templates[tplName] : undefined;
        if (!tplNode?.isAbstract && isTemplateSafelisted(tplName)) {
          seeds.add(tplName);
        }
      }
    }
    const directWithContains = new Set<string>(seeds);
    const containsQueue = [...seeds];
    while (containsQueue.length > 0) {
      const cur = containsQueue.shift()!;
      const tpl = Object.hasOwn(ast.templates, cur) ? ast.templates[cur] : undefined;
      if (!tpl) continue;
      for (const c of tpl.contains ?? []) {
        if (
          c.kind === 'template' &&
          Object.hasOwn(ast.templates, c.target) &&
          !directWithContains.has(c.target)
        ) {
          directWithContains.add(c.target);
          containsQueue.push(c.target);
        }
      }
    }
    directEmittedTemplates = directWithContains;
  }

  const emittedTemplateNames: string[] = [];
  for (const tplName of ast.templateOrder) {
    const tplNode = Object.hasOwn(ast.templates, tplName) ? ast.templates[tplName] : undefined;
    if (tplNode?.isAbstract) {
      // Validate abstract template's own inheritance & @interface references without emitting CSS rules
      resolveTemplateGraph(tplName, ast, resolvedCache, new Set(), diagnostics);
      continue;
    }
    if (onlyTemplateSet && !onlyTemplateSet.has(tplName)) {
      continue;
    }
    if (
      shouldTreeShakeTemplates &&
      directEmittedTemplates &&
      !directEmittedTemplates.has(tplName)
    ) {
      continue;
    }
    if (
      !onlyTemplateSet &&
      !shouldTreeShakeTemplates &&
      hasStdlibFilter &&
      tplNode?.isStdlib &&
      !candidateTokens.has(tplName) &&
      !isTemplateSafelisted(tplName)
    ) {
      continue;
    }

    const resolved = resolveTemplateGraph(tplName, ast, resolvedCache, new Set(), diagnostics);
    if (!resolved) continue;

    emittedTemplateNames.push(tplName);
    emitTemplateRules(emissionCtx, resolved, attrTokenSelector(attribute, resolved.name));
  }

  // Flag direct instantiation of `@abstract template` names in scanned markup/tokens
  for (const tok of candidateTokens) {
    const baseName = tok.includes('(') ? tok.slice(0, tok.indexOf('(')) : tok;
    const maybeTpl = Object.hasOwn(ast.templates, baseName) ? ast.templates[baseName] : undefined;
    if (maybeTpl?.isAbstract) {
      const utilLoc =
        options.utilityLocations && Object.hasOwn(options.utilityLocations, tok)
          ? options.utilityLocations[tok]
          : undefined;
      diagnostics.push({
        level: 'error',
        code: 'SF_ABSTRACT_TEMPLATE_USAGE',
        token: baseName,
        ...(utilLoc ?? {}),
        message: `Cannot instantiate @abstract template "${baseName}" directly in ${attribute}. Extend it with a concrete @template instead.`,
      });
    }
  }

  // Evaluate optional declarative `contrastPairs` from config across all themes (#129)
  if (options.contrastPairs && options.contrastPairs.length > 0) {
    for (const pair of options.contrastPairs) {
      const label = pair.label ?? `${pair.fg} on ${pair.bg}`;
      evaluateTokenizedBlockContrast(
        pair.fg,
        pair.bg,
        palettes,
        ['light', 'dark'],
        `Declared contrastPair "${label}"`,
        label,
        undefined,
        diagnostics,
        options.contrastThemes,
        1,
        true,
        pair.threshold ?? 4.5
      );
    }
  }

  // Resolve inline utility, state, override, and parameterized template-call tokens (e.g. `card(pad:8)`)
  const utilityEntries: Array<{
    css: string;
    cascadeOrder: number;
    loc?: AstLocation;
    name?: string;
  }> = [];
  const stateChunks: EmittedRuleChunk[] = [];
  const overrideChunks: EmittedRuleChunk[] = [];
  const matchedUtilities: string[] = [];

  for (const tok of candidateTokens) {
    const callMatch = PARAM_TEMPLATE_CALL_RE.exec(tok);
    if (callMatch && Object.hasOwn(ast.templates, callMatch[1])) {
      if (ast.templates[callMatch[1]].isAbstract) {
        continue;
      }
      if (onlyTemplateSet && !onlyTemplateSet.has(callMatch[1])) {
        continue;
      }
      const baseTpl = resolveTemplateGraph(
        callMatch[1],
        ast,
        resolvedCache,
        new Set(),
        diagnostics
      );
      if (!baseTpl) continue;
      const { paramOverrides, varOverrides } = parseTemplateCallOverrides(callMatch[2], baseTpl);
      emitTemplateRules(
        emissionCtx,
        baseTpl,
        attrTokenSelector(attribute, tok),
        paramOverrides,
        varOverrides
      );
      continue;
    }

    const emitted = emitUtilityRule(attribute, tok, rtlSelector, autoMotionReduce);
    if (!emitted) continue;
    matchedUtilities.push(tok);
    for (const kf of emitted.keyframeNames ?? []) {
      usedKeyframes.add(kf);
    }
    const utilLoc =
      options.utilityLocations && Object.hasOwn(options.utilityLocations, tok)
        ? options.utilityLocations[tok]
        : undefined;
    if (emitted.layer === 'utilities') {
      utilityEntries.push({
        css: emitted.css,
        cascadeOrder: emitted.cascadeOrder,
        loc: utilLoc,
        name: tok,
      });
    } else if (emitted.layer === 'states') {
      stateChunks.push({ css: emitted.css, loc: utilLoc, name: tok });
    } else {
      overrideChunks.push({ css: emitted.css, loc: utilLoc, name: tok });
    }
  }

  utilityEntries.sort((a, b) => a.cascadeOrder - b.cascadeOrder);
  const utilityChunks: EmittedRuleChunk[] = utilityEntries.map((entry) => ({
    css: entry.css,
    loc: entry.loc,
    name: entry.name,
  }));

  // Emit explicit layer-safe raw CSS blocks (`@layer sf.<tier> { ... }` / `@raw(<tier>) { ... }`)
  const extraLayerChunks: Record<StarfallLayerTier, EmittedRuleChunk[]> = {
    reset: [],
    tokens: [],
    templates: [],
    slots: [],
    variants: [],
    utilities: [],
    states: [],
    overrides: [],
  };
  for (const layeredBlk of ast.layeredCss) {
    detectLayeredContrastIssues(
      layeredBlk,
      palettes,
      diagnostics,
      options.contrastThemes,
      ast,
      options.contrastIgnoreSelectors
    );
    const layeredLoc = getAstLocation(layeredBlk);
    const emittedLayered = emitStatementsForSelector(
      '',
      layeredBlk.statements,
      {},
      {
        ast,
        diagnostics,
        usedKeyframes,
        referencedAnimationNames,
        palettes,
        resolvedCache,
        attribute,
        autoMotionReduce,
        rtlSelector,
        activeMacros: new Set(),
        activeTemplates: new Set(),
        inMotionReduce: false,
        loopBudget: { remaining: MAX_LOOP_ITERATIONS * 8 },
      },
      '',
      [],
      baseKnownTokens,
      layeredLoc
    );
    extraLayerChunks[layeredBlk.layer].push(...emittedLayered);
  }

  // First-class `@property` and `@keyframes` compilation & tree-shaking (#118.2)
  const propertyChunks: EmittedRuleChunk[] = [];
  for (const propNode of ast.properties ?? []) {
    const propLoc = getAstLocation(propNode);
    const evaluatedBody = evaluateRawCssChunk(propNode.rawBody, baseKnownTokens, diagnostics);
    const bodyLines = evaluatedBody
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => `  ${l}`)
      .join('\n');
    propertyChunks.push({
      css: `@property ${propNode.name} {\n${bodyLines}\n}`,
      loc: propLoc,
      name: propNode.name,
    });
  }

  const definedCustomKeyframes = new Set<string>();
  for (const kfNode of ast.keyframes ?? []) {
    definedCustomKeyframes.add(kfNode.name);
  }

  // Warn when an animation references an unknown keyframe name (when custom keyframes exist or typo matches a known keyframe)
  const allKnownKeyframes = [...Object.keys(KEYFRAME_DEFINITIONS), ...definedCustomKeyframes];
  for (const [animName, animLoc] of referencedAnimationNames) {
    if (Object.hasOwn(KEYFRAME_DEFINITIONS, animName) || definedCustomKeyframes.has(animName)) {
      continue;
    }
    const hint = suggestClosest(animName, allKnownKeyframes);
    if (hint || definedCustomKeyframes.size > 0) {
      diagnostics.push({
        level: 'warning',
        code: 'SF_UNKNOWN_KEYFRAME',
        token: animName,
        suggestion: hint ?? undefined,
        ...(animLoc ?? {}),
        message: `Animation references unknown @keyframes "${animName}".${hint ? ` Did you mean "${hint}"?` : ''}`,
      });
    }
  }

  const keyframeChunks: EmittedRuleChunk[] = [];
  const emittedKeyframeNames = new Set<string>();
  for (const kf of usedKeyframes) {
    if (Object.hasOwn(KEYFRAME_DEFINITIONS, kf) && !definedCustomKeyframes.has(kf)) {
      keyframeChunks.push({ css: KEYFRAME_DEFINITIONS[kf], name: kf });
      emittedKeyframeNames.add(kf);
    }
  }
  for (const kfNode of ast.keyframes ?? []) {
    if (shouldTreeShakeTemplates && !usedKeyframes.has(kfNode.name) && !isSafelisted(kfNode.name)) {
      continue;
    }
    if (emittedKeyframeNames.has(kfNode.name)) continue;
    emittedKeyframeNames.add(kfNode.name);
    const kfLoc = getAstLocation(kfNode);
    const evalBody = evaluateRawCssBody(kfNode.body, baseKnownTokens, diagnostics, '  ', kfLoc);
    keyframeChunks.push({
      css: `@keyframes ${kfNode.name} {\n${evalBody}\n}`,
      loc: kfLoc,
      name: `@keyframes ${kfNode.name}`,
    });
  }

  const rawCssLocs = getRawCssLocations(ast);
  const rawImports: EmittedRuleChunk[] = [];
  const trailingRawCss: EmittedRuleChunk[] = [];
  ast.rawCss.forEach((chunk, idx) => {
    const rawLoc = rawCssLocs[idx];
    if (/^\s*@import\b/i.test(chunk)) {
      rawImports.push({ css: chunk, loc: rawLoc });
    } else {
      trailingRawCss.push({
        css: evaluateRawCssChunk(chunk, baseKnownTokens, diagnostics),
        loc: rawLoc,
      });
    }
  });

  const resetChunks: EmittedRuleChunk[] = [
    ...(includeReset ? [{ css: RESET_CSS }] : []),
    ...(includeHiddenReset ? [{ css: HIDDEN_RESET_CSS }] : []),
    ...(includeFocusReset ? [{ css: FOCUS_RESET_CSS }] : []),
    ...(includeScriptLineHeight ? [{ css: SCRIPT_LINE_HEIGHT_CSS }] : []),
    ...(includeInterpolateSize ? [{ css: INTERPOLATE_SIZE_RESET_CSS }] : []),
    ...extraLayerChunks.reset,
  ];
  const allTemplateChunks = [...templateChunks, ...extraLayerChunks.templates];
  const allSlotChunks = [...slotChunks, ...extraLayerChunks.slots];
  const allVariantChunks = [...variantChunks, ...extraLayerChunks.variants];
  const allUtilityChunks = [...utilityChunks, ...extraLayerChunks.utilities];
  const allStateChunks = [...stateChunks, ...extraLayerChunks.states];
  const allOverrideChunks = [...overrideChunks, ...extraLayerChunks.overrides];

  // When tree-shaking templates, also emit only reachable @theme tokens
  let allowedThemeVars: Set<string> | undefined;
  if (shouldTreeShakeTemplates && includeTheme) {
    const nonTokenCssPieces: string[] = [
      ...resetChunks.map((c) => c.css),
      ...allTemplateChunks.map((c) => c.css),
      ...allSlotChunks.map((c) => c.css),
      ...allVariantChunks.map((c) => c.css),
      ...allUtilityChunks.map((c) => c.css),
      ...allStateChunks.map((c) => c.css),
      ...allOverrideChunks.map((c) => c.css),
      ...extraLayerChunks.tokens.map((c) => c.css),
      ...propertyChunks.map((c) => c.css),
      ...keyframeChunks.map((c) => c.css),
      ...trailingRawCss.map((c) => c.css),
    ];
    allowedThemeVars = collectReachableThemeVars(
      ast,
      options,
      nonTokenCssPieces,
      options.content ?? []
    );
  }

  const themeChunk = includeTheme ? buildThemeTokensChunk(ast, options, allowedThemeVars) : null;
  const tokenChunks: EmittedRuleChunk[] = [
    ...(themeChunk ? [themeChunk] : []),
    ...extraLayerChunks.tokens,
  ];

  const joinChunkText = (chunks: EmittedRuleChunk[]): string =>
    chunks
      .map((c) => c.css)
      .filter(Boolean)
      .join('\n\n');

  const layers: CompiledLayers = {
    reset: joinChunkText(resetChunks),
    tokens: joinChunkText(tokenChunks),
    templates: joinChunkText(allTemplateChunks),
    slots: joinChunkText(allSlotChunks),
    variants: joinChunkText(allVariantChunks),
    utilities: joinChunkText(allUtilityChunks),
    states: joinChunkText(allStateChunks),
    overrides: joinChunkText(allOverrideChunks),
  };

  const layerOrderHeader = buildLayerOrderHeader(options);

  const mappingPoints: SourceMappingPoint[] = [];
  const genPos = { line: 0, col: 0 };
  const outputPieces: string[] = [];

  const normalizeMapSourceFile = (rawFile: string): string => {
    const norm = rawFile.replace(/\\/g, '/');
    if (!options.sourceMapBaseDir) return norm;
    let baseDir = options.sourceMapBaseDir.replace(/\\/g, '/');
    while (baseDir.endsWith('/')) {
      baseDir = baseDir.slice(0, -1);
    }
    const baseParts = baseDir.split('/');
    const fileParts = norm.split('/');
    let common = 0;
    while (
      common < baseParts.length &&
      common < fileParts.length &&
      baseParts[common].toLowerCase() === fileParts[common].toLowerCase()
    ) {
      common++;
    }
    if (common === 0) return norm;
    const up = new Array<string>(baseParts.length - common).fill('..');
    return [...up, ...fileParts.slice(common)].join('/') || norm;
  };

  const appendOutput = (text: string, loc?: AstLocation, name?: string, boundary?: boolean) => {
    if (!text) return;
    if (shouldSourceMap) {
      if (boundary) {
        mappingPoints.push({
          generatedLine: genPos.line,
          generatedColumn: genPos.col,
          unmapped: true,
        });
      } else if (loc && loc.line > 0) {
        mappingPoints.push({
          generatedLine: genPos.line,
          generatedColumn: genPos.col,
          sourceFile: normalizeMapSourceFile(loc.file ?? options.file ?? 'input.sf.css'),
          sourceLine: loc.line - 1,
          sourceColumn: Math.max(0, (loc.column ?? 1) - 1),
          ...(name ? { name } : {}),
        });
      }
    }
    outputPieces.push(text);
    if (shouldSourceMap) {
      advanceGenPos(text, genPos);
    }
  };

  const emitChunk = (chunk: EmittedRuleChunk, layerIndent: string = '') => {
    if (chunk.segments && chunk.segments.length > 0) {
      if (shouldMinify) {
        for (const seg of chunk.segments) {
          const piece = seg.minText ?? minifyCss(seg.text);
          if (!piece) continue;
          appendOutput(piece, seg.loc, seg.name, seg.boundary);
        }
        return;
      }

      for (const seg of chunk.segments) {
        const indented = layerIndent ? seg.text.replace(/^(?=.)/gm, layerIndent) : seg.text;
        if (shouldSourceMap && !seg.boundary && seg.loc && seg.loc.line > 0) {
          const leadWs = indented.length - indented.trimStart().length;
          if (leadWs > 0 && leadWs < indented.length) {
            appendOutput(indented.slice(0, leadWs));
            appendOutput(indented.slice(leadWs), seg.loc, seg.name, false);
            continue;
          }
        }
        appendOutput(indented, seg.loc, seg.name, seg.boundary);
      }
      return;
    }

    if (shouldMinify) {
      appendOutput(minifyCss(chunk.css), chunk.loc, chunk.name);
      return;
    }

    const indented = layerIndent ? chunk.css.trim().replace(/^(?=.)/gm, layerIndent) : chunk.css;
    if (shouldSourceMap && chunk.loc && chunk.loc.line > 0) {
      const leadWs = indented.length - indented.trimStart().length;
      if (leadWs > 0 && leadWs < indented.length) {
        appendOutput(indented.slice(0, leadWs));
        appendOutput(indented.slice(leadWs), chunk.loc, chunk.name);
        return;
      }
    }
    appendOutput(indented, chunk.loc, chunk.name);
  };

  let hasEmittedSection = false;
  const appendSectionSeparator = () => {
    if (!hasEmittedSection) {
      hasEmittedSection = true;
      return;
    }
    if (!shouldMinify) {
      appendOutput('\n\n');
    }
  };

  for (const imp of rawImports) {
    appendSectionSeparator();
    emitChunk(imp);
  }

  appendSectionSeparator();
  appendOutput(shouldMinify ? minifyCss(layerOrderHeader) : layerOrderHeader);

  const emitLayerSection = (layerName: string, chunks: EmittedRuleChunk[]) => {
    const nonEmpty = chunks.filter((c) => c.css.trim().length > 0);
    if (nonEmpty.length === 0) return;

    appendSectionSeparator();
    if (shouldMinify) {
      appendOutput(`@layer ${layerName}{`);
      for (const chunk of nonEmpty) {
        emitChunk(chunk);
      }
      appendOutput('}', undefined, undefined, true);
    } else {
      appendOutput(`@layer ${layerName} {\n`);
      nonEmpty.forEach((chunk, idx) => {
        if (idx > 0) appendOutput('\n\n');
        emitChunk(chunk, '  ');
      });
      appendOutput('\n}', undefined, undefined, true);
    }
  };

  emitLayerSection('sf.reset', resetChunks);
  emitLayerSection('sf.tokens', tokenChunks);
  emitLayerSection('sf.templates', allTemplateChunks);
  emitLayerSection('sf.slots', allSlotChunks);
  emitLayerSection('sf.variants', allVariantChunks);
  emitLayerSection('sf.utilities', allUtilityChunks);
  emitLayerSection('sf.states', allStateChunks);
  emitLayerSection('sf.overrides', allOverrideChunks);

  for (const propChunk of propertyChunks) {
    appendSectionSeparator();
    emitChunk(propChunk);
  }
  for (const kfChunk of keyframeChunks) {
    appendSectionSeparator();
    emitChunk(kfChunk);
  }
  for (const rawChunk of trailingRawCss) {
    appendSectionSeparator();
    emitChunk(rawChunk);
  }

  let map: string | undefined;
  if (shouldSourceMap) {
    const rawContents = { ...getAstSourceContents(ast), ...(options.sourceMapSources ?? {}) };
    const normalizedMap = new Map<string, string>();
    for (const [rawKey, content] of Object.entries(rawContents)) {
      const normKey = normalizeMapSourceFile(rawKey);
      if (!isUnsafeKey(normKey)) {
        normalizedMap.set(normKey, content);
      }
    }
    const normalizedContents: Record<string, string> = Object.fromEntries(normalizedMap);
    map = buildSourceMapV3(mappingPoints, {
      file: options.sourceMapFile,
      sourcesContent: normalizedContents,
      includeContent: options.sourceMapIncludeContent !== false,
    });
  }

  let finalCss = outputPieces.join('');
  detectUnexpandedSyntaxInCss(finalCss, diagnostics, options.file);
  if (options.onDiagnostic) {
    for (const d of diagnostics) {
      options.onDiagnostic(d);
    }
  }
  if (inlineSourceMap && map) {
    finalCss = `${finalCss}\n${encodeInlineSourceMapComment(map)}\n`;
  }

  return {
    css: finalCss,
    ...(map !== undefined ? { map } : {}),
    layers,
    templates: [...ast.templateOrder],
    emittedTemplates: emittedTemplateNames,
    matchedUtilities,
    diagnostics,
  };
}

/**
 * Compiles Starfall `.sf` / `.sf.css` source code and optional markup content/tokens
 * into standard, `@layer`-structured CSS.
 */
export function compileStarfall(
  starfallSource: string | string[] = '',
  options: CompileOptions = {}
): CompileResult {
  const ast = parseStarfall(starfallSource, { imports: options.imports, file: options.file });
  return compileStarfallAst(ast, options);
}

export { emitUtilityRule };

export {
  classifyThemePaletteMode,
  collectReachableTemplates,
  detectUnexpandedSyntaxInCss,
  evaluateTokenColorExpr,
  resolveThemePalettes,
};
