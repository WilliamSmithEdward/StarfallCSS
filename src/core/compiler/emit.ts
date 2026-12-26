import {
  evaluateValueExpression,
  interpolateParams,
  splitTopLevel,
  type ParamScope,
  type ValueDiagnostic,
} from '../filters.js';
import {
  evaluateForLoopBounds,
  getAstLocation,
  MAX_LOOP_ITERATIONS,
  parseNamedAssignment,
  type AstLocation,
} from '../parser.js';
import { isUnsafeKey, suggestClosest, tokenToCssVarName } from '../theme.js';
import type {
  MacroNode,
  RuleStatement,
  SlotNode,
  StarfallAST,
  StarfallDiagnostic,
  VariantNode,
} from '../types.js';
import {
  DEFAULT_CONTAINERS,
  KNOWN_UTILITY_EXAMPLES,
  resolveStateSelector,
  resolveUtilityToken,
  suggestUtilityFix,
} from '../utilities.js';
import {
  detectGradientBackgroundTransition,
  detectInheritedVariantClobber,
  detectSlotHtmlTagCollision,
  detectVariantStateMasking,
} from './checks.js';
import { detectTemplateContrastIssues } from './contrast.js';
import {
  findMatchingVariant,
  flattenSlotStatements,
  mergeSlotLists,
  resolveTemplateGraph,
  type ResolvedTemplate,
} from './graph.js';
import {
  appendSelectorSuffix,
  applyDirScopeSelector,
  attrTokenSelector,
  buildRuleChunkFromDecls,
  combineNestedSelector,
  expandSlotSelector,
  formatExtraUtilityRules,
  formatSingleResolvedUtility,
  hasMotionDeclaration,
  makeValueDiagHandler,
  statementsHaveExplicitMotionReduce,
  wrapChunksInAtRule,
  type EmittedDecl,
  type EmittedRuleChunk,
} from './selectors.js';

export function bindMacroParams(
  macro: MacroNode,
  rawArgs: string[],
  callerScope: ParamScope,
  diagnostics: StarfallDiagnostic[],
  stmtLoc: AstLocation | undefined,
  knownTokens?: ReadonlySet<string>,
  onDiag?: (msg: string, detail?: ValueDiagnostic) => void
): ParamScope {
  const boundMap = new Map<string, string>();
  const explicitlyProvided = new Set<string>();
  const paramNames = macro.params.map((p) => p.name);

  for (const p of macro.params) {
    if (isUnsafeKey(p.name)) continue;
    boundMap.set(
      p.name,
      p.defaultValue
        ? evaluateValueExpression(p.defaultValue, callerScope, onDiag, new Set(), knownTokens)
        : ''
    );
  }

  let positionalIdx = 0;
  for (const rawArg of rawArgs) {
    const trimmedArg = rawArg.trim();
    if (!trimmedArg) continue;
    const named = parseNamedAssignment(trimmedArg);
    if (named) {
      if (isUnsafeKey(named.name)) continue;
      if (!paramNames.includes(named.name)) {
        const hint = suggestClosest(named.name, paramNames);
        diagnostics.push({
          level: 'error',
          code: 'SF_INVALID_MACRO_ARGS',
          token: named.name,
          suggestion: hint ?? undefined,
          ...(stmtLoc ?? {}),
          message: `Unknown parameter "$${named.name}" in @include ${macro.name}(...).${hint ? ` Did you mean "$${hint}"?` : ''}`,
        });
        continue;
      }
      const interpVal = interpolateParams(named.value, callerScope, onDiag, knownTokens);
      boundMap.set(
        named.name,
        evaluateValueExpression(interpVal, callerScope, onDiag, new Set(), knownTokens)
      );
      explicitlyProvided.add(named.name);
    } else if (macro.params[positionalIdx]) {
      const paramName = macro.params[positionalIdx].name;
      positionalIdx++;
      if (isUnsafeKey(paramName)) continue;
      const interpArg = interpolateParams(trimmedArg, callerScope, onDiag, knownTokens);
      boundMap.set(
        paramName,
        evaluateValueExpression(interpArg, callerScope, onDiag, new Set(), knownTokens)
      );
      explicitlyProvided.add(paramName);
    } else {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_MACRO_ARGS',
        token: macro.name,
        ...(stmtLoc ?? {}),
        message: `Too many arguments passed to @include ${macro.name}(...): expected at most ${macro.params.length}, got ${rawArgs.length}.`,
      });
      break;
    }
  }

  for (const p of macro.params) {
    if (p.defaultValue === '' && !explicitlyProvided.has(p.name)) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_MACRO_ARGS',
        token: p.name,
        ...(stmtLoc ?? {}),
        message: `Missing required parameter "$${p.name}" in @include ${macro.name}(...).`,
      });
    }
  }

  return Object.fromEntries(boundMap);
}

export const CSS_ANIMATION_KEYWORDS = new Set([
  'none',
  'initial',
  'inherit',
  'unset',
  'revert',
  'revert-layer',
  'normal',
  'reverse',
  'alternate',
  'alternate-reverse',
  'forwards',
  'backwards',
  'both',
  'running',
  'paused',
  'infinite',
  'ease',
  'ease-in',
  'ease-out',
  'ease-in-out',
  'linear',
  'step-start',
  'step-end',
]);

export function extractAnimationNamesFromValue(rawVal: string): string[] {
  const names: string[] = [];
  for (const part of splitTopLevel(rawVal, ',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    // Split on whitespace outside parentheses
    const tokens: string[] = [];
    let cur = '';
    let depth = 0;
    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (depth === 0 && /\s/.test(ch)) {
        if (cur) tokens.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur) tokens.push(cur);

    for (const tok of tokens) {
      const lower = tok.toLowerCase();
      if (CSS_ANIMATION_KEYWORDS.has(lower)) continue;
      if (tok.includes('(') || tok.startsWith('$') || tok.startsWith('var(')) continue;
      if (/^-?\d+(?:\.\d+)?(?:ms|s)?$/i.test(tok)) continue;
      if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(tok)) {
        names.push(tok);
      }
    }
  }
  return names;
}

export function resolveContainerThemeTokens(
  header: string,
  palette: Record<string, string>
): string {
  if (!header.includes('$')) return header;
  return header.replace(/\$([a-zA-Z_][a-zA-Z0-9_.-]*)/g, (full, key: string) => {
    if (Object.hasOwn(palette, key)) return palette[key];
    const withPrefix = `container.${key}`;
    if (Object.hasOwn(palette, withPrefix)) return palette[withPrefix];
    const shortKey = key.startsWith('container.') ? key.slice('container.'.length) : key;
    const builtInKey = shortKey.startsWith('cq-') ? shortKey : `cq-${shortKey}`;
    if (Object.hasOwn(DEFAULT_CONTAINERS, builtInKey)) return DEFAULT_CONTAINERS[builtInKey];
    return full;
  });
}

export interface StatementEmitOptions {
  ast: StarfallAST;
  diagnostics: StarfallDiagnostic[];
  usedKeyframes: Set<string>;
  referencedAnimationNames?: Map<string, AstLocation | undefined>;
  palettes?: { light: Record<string, string>; dark: Record<string, string> };
  resolvedCache: Map<string, ResolvedTemplate>;
  attribute: string;
  autoMotionReduce: boolean;
  rtlSelector: 'dir-pseudo' | 'attr' | 'both';
  activeMacros: Set<string>;
  activeTemplates: Set<string>;
  inMotionReduce: boolean;
  loopBudget: { remaining: number };
}

export function expandStatementsInto(
  selector: string,
  statements: RuleStatement[],
  params: ParamScope,
  emitOpts: StatementEmitOptions,
  indent: string,
  decls: EmittedDecl[],
  subRules: EmittedRuleChunk[],
  knownTokens?: ReadonlySet<string>,
  hasExplicitMotionReduceRef: { value: boolean } = { value: false }
): void {
  const {
    ast,
    diagnostics,
    usedKeyframes,
    referencedAnimationNames,
    palettes,
    resolvedCache,
    attribute,
    autoMotionReduce,
    rtlSelector,
    activeMacros,
    activeTemplates,
    inMotionReduce,
    loopBudget,
  } = emitOpts;

  if (statementsHaveExplicitMotionReduce(statements)) {
    hasExplicitMotionReduceRef.value = true;
  }

  for (const stmt of statements) {
    if (stmt.kind === 'parent' || stmt.kind === 'contrast-bg') continue;
    const stmtLoc = getAstLocation(stmt);
    const diagHandler = makeValueDiagHandler(diagnostics, stmtLoc);

    if (stmt.kind === 'declaration') {
      const prop = interpolateParams(stmt.property, params, diagHandler, knownTokens);
      const interpolatedVal = interpolateParams(stmt.value, params, diagHandler, knownTokens);
      const evaluated = evaluateValueExpression(
        interpolatedVal,
        params,
        diagHandler,
        new Set(),
        knownTokens
      );
      const lowerProp = prop.trim().toLowerCase();
      if (lowerProp === 'animation' || lowerProp === 'animation-name') {
        for (const animName of extractAnimationNamesFromValue(evaluated)) {
          usedKeyframes.add(animName);
          if (referencedAnimationNames && !referencedAnimationNames.has(animName)) {
            referencedAnimationNames.set(animName, stmtLoc);
          }
        }
      }
      decls.push({ css: `${prop}: ${evaluated};`, loc: stmtLoc, name: prop });
      continue;
    }

    if (stmt.kind === 'apply') {
      for (const rawTok of stmt.tokens) {
        const tok = interpolateParams(rawTok, params, diagHandler, knownTokens);
        if (tok === 'group' || tok === 'peer' || /^@[a-zA-Z][a-zA-Z0-9_-]*$/.test(tok)) continue;
        const util = resolveUtilityToken(tok);
        if (!util) {
          const hint = suggestUtilityFix(tok) ?? suggestClosest(tok, KNOWN_UTILITY_EXAMPLES);
          diagnostics.push({
            level: 'warning',
            code: 'SF_UNKNOWN_UTILITY',
            token: tok,
            suggestion: hint ?? undefined,
            ...(stmtLoc ?? {}),
            message: `Unknown utility token "${tok}" in @apply.${hint ? ` Did you mean "${hint}"?` : ''}`,
          });
          continue;
        }

        if (util.keyframeName) {
          usedKeyframes.add(util.keyframeName);
        }

        const effectiveSel = selector || ':root';
        if (
          !util.pseudoSuffix &&
          !util.mediaQuery &&
          !util.containerQuery &&
          !util.themeScope &&
          !util.dirScope &&
          !util.groupState &&
          !util.peerState
        ) {
          if (tok === 'middle' && !decls.some((d) => d.css.startsWith('display:'))) {
            decls.push({ css: 'display: flex;', loc: stmtLoc, name: tok });
          }
          for (const [p, v] of util.declarations) {
            // Preserve inline-flex / inline-grid when combining `@apply inline-row middle`
            if (
              p === 'display' &&
              v === 'flex' &&
              decls.some((d) => d.css.startsWith('display: inline-'))
            ) {
              continue;
            }
            decls.push({ css: `${p}: ${v};`, loc: stmtLoc, name: tok });
          }
          for (const extraCss of formatExtraUtilityRules(effectiveSel, util, indent)) {
            subRules.push({ css: extraCss, loc: stmtLoc, name: tok });
          }
        } else {
          const formatted = formatSingleResolvedUtility(
            attribute,
            effectiveSel,
            tok,
            util,
            indent,
            rtlSelector,
            autoMotionReduce && !inMotionReduce
          );
          if (formatted) subRules.push({ css: formatted, loc: stmtLoc, name: tok });
        }
      }
      continue;
    }

    if (stmt.kind === 'use') {
      const targetName = interpolateParams(stmt.name, params, diagHandler, knownTokens).trim();
      const targetNode = Object.hasOwn(ast.templates, targetName)
        ? ast.templates[targetName]
        : undefined;
      if (!targetNode) {
        // Unified @use fallback: allow `@use <macro>;` / `@use <macro>(args);` to expand a declared @macro
        const macroFallback = Object.hasOwn(ast.macros, targetName)
          ? ast.macros[targetName]
          : undefined;
        if (macroFallback) {
          if (activeMacros.has(targetName)) {
            diagnostics.push({
              level: 'error',
              code: 'SF_CIRCULAR_MACRO',
              token: targetName,
              ...(stmtLoc ?? {}),
              message: `Circular @use / @macro inclusion detected involving "${targetName}".`,
            });
            continue;
          }
          const macroScope = bindMacroParams(
            macroFallback,
            stmt.args ?? [],
            params,
            diagnostics,
            stmtLoc,
            knownTokens,
            diagHandler
          );
          const macroKnown = knownTokens
            ? new Set([...knownTokens, ...Object.keys(macroScope)])
            : undefined;
          activeMacros.add(targetName);
          expandStatementsInto(
            selector,
            macroFallback.statements,
            macroScope,
            emitOpts,
            indent,
            decls,
            subRules,
            macroKnown,
            hasExplicitMotionReduceRef
          );
          activeMacros.delete(targetName);
          continue;
        }
        const hint = suggestClosest(targetName, [...ast.templateOrder, ...Object.keys(ast.macros)]);
        diagnostics.push({
          level: 'error',
          code: 'SF_UNKNOWN_TEMPLATE',
          token: targetName,
          suggestion: hint ?? undefined,
          ...(stmtLoc ?? {}),
          message: `Nested @use references unknown template "${targetName}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
        continue;
      }
      if (activeTemplates.has(targetName)) {
        diagnostics.push({
          level: 'error',
          code: 'SF_CIRCULAR_INHERITANCE',
          token: targetName,
          ...(stmtLoc ?? {}),
          message: `Circular @use reference detected involving template "${targetName}".`,
        });
        continue;
      }

      const resolvedTarget = resolveTemplateGraph(
        targetName,
        ast,
        resolvedCache,
        new Set(activeTemplates),
        diagnostics
      );
      if (!resolvedTarget) continue;

      let effectiveParams: ParamScope = resolvedTarget.params;
      let effectiveVars: Record<string, string> = resolvedTarget.vars;
      if (stmt.args && stmt.args.length > 0) {
        const interpArgs = stmt.args
          .map((a) => interpolateParams(a, params, diagHandler, knownTokens))
          .join(', ');
        const { paramOverrides, varOverrides } = parseTemplateCallOverrides(
          interpArgs,
          resolvedTarget
        );
        effectiveParams = { ...resolvedTarget.params, ...paramOverrides };
        effectiveVars = { ...resolvedTarget.vars, ...varOverrides };
      }

      const targetKnownTokens = knownTokens
        ? new Set([...knownTokens, ...Object.keys(effectiveVars), ...Object.keys(effectiveParams)])
        : undefined;

      for (const [vk, vv] of Object.entries(effectiveVars)) {
        if (vv.trim().length > 0) {
          decls.push({
            css: `${tokenToCssVarName(vk)}: ${evaluateValueExpression(
              vv,
              effectiveParams,
              diagHandler,
              new Set(),
              targetKnownTokens
            )};`,
            loc: stmtLoc,
            name: `$${vk}`,
          });
        }
      }

      const defaultVariantNodes = resolvedTarget.defaults
        .map((defTok) => findMatchingVariant(defTok, resolvedTarget.variants))
        .filter((v): v is VariantNode => Boolean(v));
      const targetStatements =
        defaultVariantNodes.length > 0
          ? [...resolvedTarget.statements, ...defaultVariantNodes.flatMap((v) => v.statements)]
          : resolvedTarget.statements;

      activeTemplates.add(targetName);
      expandStatementsInto(
        selector,
        targetStatements,
        effectiveParams,
        emitOpts,
        indent,
        decls,
        subRules,
        targetKnownTokens,
        hasExplicitMotionReduceRef
      );
      for (const st of resolvedTarget.states) {
        const stateSel = appendSelectorSuffix(
          selector || ':root',
          resolveStateSelector(st.name) ?? `:${st.name}`
        );
        subRules.push(
          ...emitStatementsForSelector(
            stateSel,
            st.statements,
            effectiveParams,
            emitOpts,
            indent,
            [],
            targetKnownTokens,
            stmtLoc
          )
        );
      }
      activeTemplates.delete(targetName);
      continue;
    }

    if (stmt.kind === 'include') {
      const macroName = interpolateParams(stmt.name, params, diagHandler, knownTokens).trim();
      const macro = Object.hasOwn(ast.macros, macroName) ? ast.macros[macroName] : undefined;
      if (!macro) {
        const hint = suggestClosest(macroName, Object.keys(ast.macros));
        diagnostics.push({
          level: 'warning',
          code: 'SF_UNKNOWN_MACRO',
          token: macroName,
          suggestion: hint ?? undefined,
          ...(stmtLoc ?? {}),
          message: `Included macro "${macroName}" is not defined.${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
        continue;
      }
      if (activeMacros.has(macroName)) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_CIRCULAR_MACRO',
          token: macroName,
          ...(stmtLoc ?? {}),
          message: `Circular @macro inclusion detected involving "${macroName}".`,
        });
        continue;
      }
      const macroScope = bindMacroParams(
        macro,
        stmt.args,
        params,
        diagnostics,
        stmtLoc,
        knownTokens,
        diagHandler
      );
      const macroKnownTokens = knownTokens
        ? new Set([...knownTokens, ...Object.keys(macroScope)])
        : undefined;
      activeMacros.add(macroName);
      if (statementsHaveExplicitMotionReduce(macro.statements)) {
        hasExplicitMotionReduceRef.value = true;
      }
      // Expand base declarations inline into caller's rule and nested `&:hover`/`@state` into `subRules` (#117)
      expandStatementsInto(
        selector,
        macro.statements,
        macroScope,
        emitOpts,
        indent,
        decls,
        subRules,
        macroKnownTokens,
        hasExplicitMotionReduceRef
      );
      activeMacros.delete(macroName);
      continue;
    }

    if (stmt.kind === 'for') {
      const resolveBound = (raw: string): string => {
        const interp = interpolateParams(raw, params, diagHandler, knownTokens).trim();
        if (interp.startsWith('$')) {
          const key = interp.slice(1);
          if (Object.hasOwn(params, key)) return params[key];
        }
        return interp;
      };
      const fromResolved = resolveBound(stmt.from);
      const toResolved = resolveBound(stmt.to);
      const stepResolved = stmt.step ? resolveBound(stmt.step) : undefined;
      const hadDynamicBound =
        stmt.from.includes('$') || stmt.to.includes('$') || Boolean(stmt.step?.includes('$'));

      const bounds = evaluateForLoopBounds(fromResolved, toResolved, stmt.inclusive, stepResolved);
      if ('error' in bounds) {
        // Avoid duplicating parse-time error for static literal bounds
        if (hadDynamicBound) {
          diagnostics.push({
            level: 'error',
            code: 'SF_INVALID_LOOP',
            token: `@for $${stmt.variable}`,
            ...(stmtLoc ?? {}),
            message: bounds.error,
          });
        }
        continue;
      }

      if (bounds.values.length > loopBudget.remaining) {
        diagnostics.push({
          level: 'error',
          code: 'SF_INVALID_LOOP',
          token: `@for $${stmt.variable}`,
          ...(stmtLoc ?? {}),
          message: `Cumulative loop expansion exceeds safe compile-time limit.`,
        });
        continue;
      }

      for (const iterVal of bounds.values) {
        loopBudget.remaining--;
        const iterParams: ParamScope = { ...params, [stmt.variable]: String(iterVal) };
        const iterKnown = knownTokens ? new Set([...knownTokens, stmt.variable]) : undefined;
        expandStatementsInto(
          selector,
          stmt.statements,
          iterParams,
          emitOpts,
          indent,
          decls,
          subRules,
          iterKnown,
          hasExplicitMotionReduceRef
        );
      }
      continue;
    }

    if (stmt.kind === 'each') {
      if (stmt.values.length > MAX_LOOP_ITERATIONS) {
        continue;
      }
      if (stmt.values.length > loopBudget.remaining) {
        diagnostics.push({
          level: 'error',
          code: 'SF_INVALID_LOOP',
          token: `@each $${stmt.variable}`,
          ...(stmtLoc ?? {}),
          message: `Cumulative loop expansion exceeds safe compile-time limit.`,
        });
        continue;
      }
      for (const rawItem of stmt.values) {
        loopBudget.remaining--;
        const resolvedItem = interpolateParams(rawItem, params, diagHandler, knownTokens);
        const iterParams: ParamScope = { ...params, [stmt.variable]: resolvedItem };
        const iterKnown = knownTokens ? new Set([...knownTokens, stmt.variable]) : undefined;
        expandStatementsInto(
          selector,
          stmt.statements,
          iterParams,
          emitOpts,
          indent,
          decls,
          subRules,
          iterKnown,
          hasExplicitMotionReduceRef
        );
      }
      continue;
    }

    if (stmt.kind === 'nested') {
      let nestedSel = interpolateParams(stmt.selector, params, diagHandler, knownTokens).trim();
      if (nestedSel.startsWith('@container') && palettes) {
        nestedSel = resolveContainerThemeTokens(nestedSel, palettes.light);
      }
      if (nestedSel.startsWith('@state ')) {
        const stateName = nestedSel.slice('@state '.length).trim();
        const stateSuffix = resolveStateSelector(stateName) ?? `:${stateName}`;
        const stateSel = appendSelectorSuffix(selector || ':root', stateSuffix);
        const inner = emitStatementsForSelector(
          stateSel,
          stmt.statements,
          params,
          emitOpts,
          indent,
          [],
          knownTokens,
          stmtLoc
        );
        subRules.push(...inner);
      } else if (nestedSel === '@rtl' || nestedSel === '@ltr') {
        const dir = nestedSel.slice(1) as 'rtl' | 'ltr';
        const dirSelector = applyDirScopeSelector(selector || ':root', dir, rtlSelector);
        const inner = emitStatementsForSelector(
          dirSelector,
          stmt.statements,
          params,
          emitOpts,
          indent,
          [],
          knownTokens,
          stmtLoc
        );
        subRules.push(...inner);
      } else if (
        nestedSel.startsWith('@media') ||
        nestedSel.startsWith('@supports') ||
        nestedSel.startsWith('@container') ||
        nestedSel.startsWith('@starting-style')
      ) {
        const childOpts: StatementEmitOptions = nestedSel.includes('prefers-reduced-motion: reduce')
          ? { ...emitOpts, inMotionReduce: true }
          : emitOpts;
        const inner = emitStatementsForSelector(
          selector,
          stmt.statements,
          params,
          childOpts,
          `${indent}  `,
          [],
          knownTokens,
          stmtLoc
        );
        if (inner.length > 0) {
          subRules.push(wrapChunksInAtRule(nestedSel, inner, indent, stmtLoc));
        }
      } else {
        const combinedSelector = combineNestedSelector(selector, nestedSel);
        const inner = emitStatementsForSelector(
          combinedSelector,
          stmt.statements,
          params,
          emitOpts,
          indent,
          [],
          knownTokens,
          stmtLoc
        );
        subRules.push(...inner);
      }
    }
  }
}

export function emitStatementsForSelector(
  selector: string,
  statements: RuleStatement[],
  params: ParamScope,
  emitOpts: StatementEmitOptions,
  indent: string = '',
  initialDecls: EmittedDecl[] = [],
  knownTokens?: ReadonlySet<string>,
  ownerLoc?: AstLocation,
  ownerName?: string
): EmittedRuleChunk[] {
  const decls: EmittedDecl[] = [...initialDecls];
  const subRules: EmittedRuleChunk[] = [];
  const hasExplicitMotionReduceRef = { value: false };

  expandStatementsInto(
    selector,
    statements,
    params,
    emitOpts,
    indent,
    decls,
    subRules,
    knownTokens,
    hasExplicitMotionReduceRef
  );

  const output: EmittedRuleChunk[] = [];
  if (decls.length > 0) {
    const targetSel = selector || ':root';
    output.push(buildRuleChunkFromDecls(targetSel, decls, indent, ownerLoc, ownerName));

    if (
      emitOpts.autoMotionReduce &&
      !emitOpts.inMotionReduce &&
      !hasExplicitMotionReduceRef.value &&
      hasMotionDeclaration(decls)
    ) {
      const hasAnimTimeline = decls.some((d) =>
        d.css.trim().toLowerCase().startsWith('animation-timeline:')
      );
      const innerMotion = buildRuleChunkFromDecls(
        targetSel,
        [
          { css: 'transition: none;', loc: ownerLoc },
          { css: 'animation: none;', loc: ownerLoc },
          ...(hasAnimTimeline ? [{ css: 'animation-timeline: auto;', loc: ownerLoc }] : []),
        ],
        `${indent}  `,
        ownerLoc
      );
      output.push(
        wrapChunksInAtRule(
          '@media (prefers-reduced-motion: reduce)',
          [innerMotion],
          indent,
          ownerLoc
        )
      );
    }
  }
  output.push(...subRules);
  return output;
}

export function parseTemplateCallOverrides(
  rawArgsStr: string,
  baseTpl: ResolvedTemplate
): { paramOverrides: Record<string, string>; varOverrides: Record<string, string> } {
  const rawArgs = splitTopLevel(rawArgsStr, ',').filter(Boolean);
  const paramMap = new Map<string, string>();
  const varMap = new Map<string, string>();

  rawArgs.forEach((arg, idx) => {
    const trimmedArg = arg.trim();
    const kv = trimmedArg.match(/^(\$?[a-zA-Z_][a-zA-Z0-9_.-]*)[ \t]*(?::|=)[ \t]*(\S[\s\S]*)$/);
    if (kv) {
      const key = kv[1].replace(/^\$/, '').trim();
      if (isUnsafeKey(key)) return;
      const val = kv[2].trim();
      const hasVar = Object.hasOwn(baseTpl.vars, key);
      if (hasVar && !Object.hasOwn(baseTpl.params, key)) {
        varMap.set(key, val);
      } else {
        paramMap.set(key, val);
        if (hasVar) varMap.set(key, val);
      }
    } else if (baseTpl.paramOrder[idx]) {
      const paramKey = baseTpl.paramOrder[idx];
      if (!isUnsafeKey(paramKey)) {
        paramMap.set(paramKey, trimmedArg);
      }
    }
  });

  return {
    paramOverrides: Object.fromEntries(paramMap),
    varOverrides: Object.fromEntries(varMap),
  };
}

export interface TemplateEmissionContext {
  ast: StarfallAST;
  attribute: string;
  baseKnownTokens: ReadonlySet<string>;
  palettes: {
    light: Record<string, string>;
    dark: Record<string, string>;
    custom?: Record<string, Record<string, string>>;
  };
  resolvedCache: Map<string, ResolvedTemplate>;
  autoMotionReduce: boolean;
  rtlSelector: 'dir-pseudo' | 'attr' | 'both';
  diagnostics: StarfallDiagnostic[];
  usedKeyframes: Set<string>;
  referencedAnimationNames: Map<string, AstLocation | undefined>;
  contrastThemes?: Record<string, Record<string, string>>;
  templateChunks: EmittedRuleChunk[];
  slotChunks: EmittedRuleChunk[];
  variantChunks: EmittedRuleChunk[];
}

export function emitTemplateRules(
  ctx: TemplateEmissionContext,
  resolved: ResolvedTemplate,
  baseSelector: string,
  paramOverrides?: ParamScope,
  varOverrides?: Record<string, string>
): void {
  const {
    ast,
    attribute,
    baseKnownTokens,
    resolvedCache,
    autoMotionReduce,
    rtlSelector,
    diagnostics,
    usedKeyframes,
    templateChunks,
    slotChunks,
    variantChunks,
  } = ctx;

  const effectiveParams = paramOverrides
    ? { ...resolved.params, ...paramOverrides }
    : resolved.params;
  const effectiveVars = varOverrides ? { ...resolved.vars, ...varOverrides } : resolved.vars;

  const tplNode = Object.hasOwn(ast.templates, resolved.name)
    ? ast.templates[resolved.name]
    : undefined;
  if (tplNode && !paramOverrides && !varOverrides) {
    detectVariantStateMasking(tplNode, resolved, diagnostics);
    detectGradientBackgroundTransition(tplNode, resolved, diagnostics);
    detectInheritedVariantClobber(tplNode, resolved, diagnostics);
    detectSlotHtmlTagCollision(tplNode, diagnostics);
    detectTemplateContrastIssues(tplNode, resolved, ctx.palettes, diagnostics, ctx.contrastThemes);
  }
  const tplLoc = tplNode ? getAstLocation(tplNode) : undefined;
  const templateKnownTokens = new Set<string>([
    ...baseKnownTokens,
    ...Object.keys(effectiveVars),
    ...Object.keys(effectiveParams),
  ]);

  const makeEmitOpts = (): StatementEmitOptions => ({
    ast,
    diagnostics,
    usedKeyframes,
    referencedAnimationNames: ctx.referencedAnimationNames,
    palettes: ctx.palettes,
    resolvedCache,
    attribute,
    autoMotionReduce,
    rtlSelector,
    activeMacros: new Set(),
    activeTemplates: new Set([resolved.name]),
    inMotionReduce: false,
    loopBudget: { remaining: MAX_LOOP_ITERATIONS * 8 },
  });

  const varDecls: EmittedDecl[] = Object.entries(effectiveVars)
    .filter(([, v]) => v.trim().length > 0)
    .map(([k, v]) => {
      const cssVar = tokenToCssVarName(k);
      return {
        css: `${cssVar}: ${evaluateValueExpression(
          v,
          effectiveParams,
          makeValueDiagHandler(diagnostics, tplLoc),
          new Set(),
          templateKnownTokens
        )};`,
        loc: tplLoc,
        name: `$${k}`,
      };
    });

  // Splice zero-JS `@default` variant rules into sf.templates / sf.slots so explicit `@variant` tokens in sf.variants override them cleanly
  const defaultVariantNodes = resolved.defaults
    .map((defTok) => findMatchingVariant(defTok, resolved.variants))
    .filter((v): v is VariantNode => Boolean(v));

  const effectiveStatements =
    defaultVariantNodes.length > 0
      ? [...resolved.statements, ...defaultVariantNodes.flatMap((v) => v.statements)]
      : resolved.statements;

  let effectiveSlots = resolved.slots;
  for (const dv of defaultVariantNodes) {
    if (dv.slots && dv.slots.length > 0) {
      effectiveSlots = mergeSlotLists(effectiveSlots, dv.slots);
    }
  }

  templateChunks.push(
    ...emitStatementsForSelector(
      baseSelector,
      effectiveStatements,
      effectiveParams,
      makeEmitOpts(),
      '',
      varDecls,
      templateKnownTokens,
      tplLoc,
      resolved.name
    )
  );

  const emitDonutScopedSlots = (
    scopeRootSelector: string,
    slots: SlotNode[] | undefined,
    ownerLoc?: AstLocation
  ): EmittedRuleChunk | null => {
    if (!slots || slots.length === 0) return null;
    const blocks: EmittedRuleChunk[] = [];
    for (const slot of slots) {
      const slotSel = expandSlotSelector(slot.target, attribute);
      const slotLoc = getAstLocation(slot) ?? ownerLoc;
      blocks.push(
        ...emitStatementsForSelector(
          slotSel,
          flattenSlotStatements(slot),
          effectiveParams,
          makeEmitOpts(),
          '  ',
          [],
          templateKnownTokens,
          slotLoc,
          `@slot ${slot.target}`
        )
      );
    }
    return blocks.length > 0
      ? wrapChunksInAtRule(
          `@scope (${scopeRootSelector}) to (${baseSelector})`,
          blocks,
          '',
          blocks[0].loc ?? ownerLoc
        )
      : null;
  };

  const buildVariantAtom = (part: string, group?: string): string => {
    const colonIdx = part.indexOf(':');
    if (colonIdx > 0) {
      const g = part.slice(0, colonIdx).trim();
      const n = part.slice(colonIdx + 1).trim();
      return `:is(${attrTokenSelector(attribute, n)}, ${attrTokenSelector(attribute, `${g}:${n}`)})`;
    }
    const vShort = attrTokenSelector(attribute, part);
    return group ? `:is(${vShort}, ${attrTokenSelector(attribute, `${group}:${part}`)})` : vShort;
  };

  for (const st of resolved.states) {
    const stateSelector = `${baseSelector}${resolveStateSelector(st.name) ?? `:${st.name}`}`;
    const stateLoc = getAstLocation(st) ?? tplLoc;
    templateChunks.push(
      ...emitStatementsForSelector(
        stateSelector,
        st.statements,
        effectiveParams,
        makeEmitOpts(),
        '',
        [],
        templateKnownTokens,
        stateLoc
      )
    );

    const scopedStateSlots = emitDonutScopedSlots(stateSelector, st.slots, stateLoc);
    if (scopedStateSlots) variantChunks.push(scopedStateSlots);
  }

  const scopedBaseSlots = emitDonutScopedSlots(baseSelector, effectiveSlots, tplLoc);
  if (scopedBaseSlots) slotChunks.push(scopedBaseSlots);

  for (const variant of resolved.variants) {
    const variantSuffix = variant.name.includes('+')
      ? variant.name
          .split('+')
          .map((p) => buildVariantAtom(p.trim()))
          .join('')
      : buildVariantAtom(variant.name, variant.group);
    const variantSelector = `${baseSelector}${variantSuffix}`;
    const varLoc = getAstLocation(variant) ?? tplLoc;

    variantChunks.push(
      ...emitStatementsForSelector(
        variantSelector,
        variant.statements,
        effectiveParams,
        makeEmitOpts(),
        '',
        [],
        templateKnownTokens,
        varLoc
      )
    );

    const scopedVariantSlots = emitDonutScopedSlots(variantSelector, variant.slots, varLoc);
    if (scopedVariantSlots) variantChunks.push(scopedVariantSlots);
  }
}
