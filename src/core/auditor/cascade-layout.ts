import { isEscapedAt, splitTopLevel } from '../filters.js';
import { matchesAllowFilePattern } from '../linter/shared.js';
import type { StarfallAST, StarfallDiagnostic } from '../types.js';
import {
  collectAllRuleRecords,
  extractMacroDecls,
  type ExtractedRuleRecord,
  type StarfallCascadeShadowRule,
  type StarfallLayoutSafetyRule,
} from './records.js';

const DEFAULT_MODIFIER_SUFFIXES = [
  '-focused',
  '-active',
  '-selected',
  '-dimmed',
  '-disabled',
  '-hover',
  '-open',
  '-closed',
  '-checked',
  '-pressed',
  '-current',
  '-invalid',
  '-highlighted',
  '-expanded',
  '-collapsed',
  '-error',
  '-dragging',
];

/**
 * Computes standard CSS selector specificity `[ids, classes/attrs/pseudos, elements]` in linear time.
 */
export function computeSelectorSpecificity(selector: string): [number, number, number] {
  let ids = 0;
  let classes = 0;
  let elements = 0;
  let i = 0;
  let quote: '"' | "'" | null = null;

  while (i < selector.length) {
    const ch = selector[i];
    if (quote) {
      if (ch === quote && !isEscapedAt(selector, i)) quote = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i++;
      continue;
    }
    if (ch === '[') {
      classes++;
      let depth = 1;
      i++;
      while (i < selector.length && depth > 0) {
        if (selector[i] === '[') depth++;
        else if (selector[i] === ']') depth--;
        i++;
      }
      continue;
    }
    if (ch === '#') {
      ids++;
      i++;
      while (i < selector.length && /[a-zA-Z0-9_-]/.test(selector[i])) i++;
      continue;
    }
    if (ch === '.') {
      classes++;
      i++;
      while (i < selector.length && /[a-zA-Z0-9_-]/.test(selector[i])) i++;
      continue;
    }
    if (ch === ':') {
      if (selector[i + 1] === ':') {
        elements++;
        i += 2;
        while (i < selector.length && /[a-zA-Z0-9_-]/.test(selector[i])) i++;
        continue;
      }
      let j = i + 1;
      while (j < selector.length && /[a-zA-Z0-9_-]/.test(selector[j])) j++;
      const pseudoName = selector.slice(i + 1, j).toLowerCase();
      if (selector[j] === '(') {
        let depth = 1;
        let k = j + 1;
        while (k < selector.length && depth > 0) {
          if (selector[k] === '(') depth++;
          else if (selector[k] === ')') depth--;
          k++;
        }
        const inner = selector.slice(j + 1, k - 1);
        if (pseudoName === 'where') {
          // :where() has zero specificity
        } else if (pseudoName === 'is' || pseudoName === 'not' || pseudoName === 'has') {
          let best: [number, number, number] = [0, 0, 0];
          for (const branch of splitTopLevel(inner, ',')) {
            const sp = computeSelectorSpecificity(branch.trim());
            if (compareSpecificity(sp, best) > 0) best = sp;
          }
          ids += best[0];
          classes += best[1];
          elements += best[2];
        } else {
          classes++;
        }
        i = k;
        continue;
      }
      classes++;
      i = j;
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      elements++;
      while (i < selector.length && /[a-zA-Z0-9_-]/.test(selector[i])) i++;
      continue;
    }
    i++;
  }

  return [ids, classes, elements];
}

function compareSpecificity(a: [number, number, number], b: [number, number, number]): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

function extractLeadingClassAndTail(branch: string): { className: string; tail: string } | null {
  const trimmed = branch.trim();
  const m = /^\.([a-zA-Z_-][a-zA-Z0-9_-]*)([\s\S]*)$/.exec(trimmed);
  if (!m) return null;
  return { className: m[1], tail: m[2].trim() };
}

function findModifierBase(
  className: string,
  suffixes: readonly string[]
): { base: string; suffix: string; prefix: string } | null {
  for (const suffix of suffixes) {
    if (className.endsWith(suffix) && className.length > suffix.length + 1) {
      let base = className.slice(0, -suffix.length);
      while (base.endsWith('-')) {
        base = base.slice(0, -1);
      }
      if (!base) continue;
      const firstDash = base.indexOf('-');
      const prefix = firstDash > 0 ? base.slice(0, firstDash) : base;
      return { base, suffix, prefix };
    }
  }
  return null;
}

/**
 * Static cascade-order and modifier-shadowing analyzer (`#110`):
 * 1. Detects same-layer modifier rules (e.g. `.depgraph-node-focused rect` or `.depgraph-dimmed`)
 *    shadowed by later base/component rules of equal or higher specificity in the same `@layer`.
 * 2. Detects `@layer sf.utilities` rules unconditionally overriding properties declared in a
 *    `@template`'s `@state` or `@variant` block.
 */
export function lintCascadeShadowing(
  ast: StarfallAST,
  rule: boolean | StarfallCascadeShadowRule = true
): StarfallDiagnostic[] {
  if (!rule) return [];
  const cfg: StarfallCascadeShadowRule = rule === true ? { enabled: true } : rule;
  if (cfg.enabled === false) return [];

  const suffixes =
    cfg.modifierSuffixes && cfg.modifierSuffixes.length > 0
      ? cfg.modifierSuffixes
      : DEFAULT_MODIFIER_SUFFIXES;
  const allowFiles = cfg.allowFiles ?? [];

  const allRecords = collectAllRuleRecords(ast).filter(
    (rec) => !rec.file || !matchesAllowFilePattern(rec.file, allowFiles)
  );
  const diagnostics: StarfallDiagnostic[] = [];
  const dedupe = new Set<string>();

  // 1. Same-layer modifier shadowing (across layered CSS and raw rules)
  interface BranchEntry {
    rec: ExtractedRuleRecord;
    branch: string;
    specificity: [number, number, number];
    parsed: { className: string; tail: string } | null;
    modifier: { base: string; suffix: string; prefix: string } | null;
  }

  const byLayer = new Map<string, BranchEntry[]>();
  for (const rec of allRecords) {
    if (rec.ownerKind !== 'layered' && rec.ownerKind !== 'nested' && rec.ownerKind !== 'raw') {
      continue;
    }
    if (rec.selector.startsWith('@template ')) continue;
    const key = `${rec.layer}::${rec.conditionKey}`;
    const list = byLayer.get(key) ?? [];
    for (const branch of splitTopLevel(rec.selector, ',')) {
      const clean = branch.trim();
      if (!clean) continue;
      const parsed = extractLeadingClassAndTail(clean);
      const modifier = parsed ? findModifierBase(parsed.className, suffixes) : null;
      list.push({
        rec,
        branch: clean,
        specificity: computeSelectorSpecificity(clean),
        parsed,
        modifier,
      });
    }
    byLayer.set(key, list);
  }

  for (const entries of byLayer.values()) {
    for (let i = 0; i < entries.length; i++) {
      const earlier = entries[i];
      if (!earlier.parsed || !earlier.modifier) continue;

      for (let j = i + 1; j < entries.length; j++) {
        const later = entries[j];
        if (!later.parsed) continue;
        if (later.modifier) continue; // Another modifier rule is not a base override
        if (later.branch === earlier.branch) continue;
        if (compareSpecificity(later.specificity, earlier.specificity) < 0) continue;

        const sameExactBaseAndTail =
          later.parsed.className === earlier.modifier.base &&
          later.parsed.tail === earlier.parsed.tail;
        const sameFamilyModifier =
          earlier.modifier.base === earlier.modifier.prefix &&
          later.parsed.className.startsWith(`${earlier.modifier.base}-`) &&
          later.parsed.tail === earlier.parsed.tail;

        if (!sameExactBaseAndTail && !sameFamilyModifier) continue;

        const shadowedProps: string[] = [];
        for (const prop of earlier.rec.effectiveDecls.keys()) {
          if (later.rec.effectiveDecls.has(prop)) {
            shadowedProps.push(prop);
          }
        }
        if (shadowedProps.length === 0) continue;

        const key = `${earlier.branch}|${later.branch}|${shadowedProps.join(',')}`;
        if (dedupe.has(key)) continue;
        dedupe.add(key);

        const earlierLoc = earlier.rec.file
          ? `${earlier.rec.file}${earlier.rec.line ? `:${earlier.rec.line}` : ''}`
          : `line ${earlier.rec.line ?? '?'}`;
        const laterLoc = later.rec.file
          ? `${later.rec.file}${later.rec.line ? `:${later.rec.line}` : ''}`
          : `line ${later.rec.line ?? '?'}`;
        const layerLabel =
          earlier.rec.layer === 'unlayered' ? 'unlayered CSS' : `@layer sf.${earlier.rec.layer}`;

        diagnostics.push({
          level: 'warning',
          code: 'SF_CASCADE_SHADOW',
          token: earlier.branch,
          file: earlier.rec.file,
          line: earlier.rec.line,
          message: `Modifier rule "${earlier.branch}" (${earlierLoc}) is shadowed in ${layerLabel} by later rule "${later.branch}" (${laterLoc}) on ${shadowedProps.map((p) => `"${p}"`).join(', ')}. Move "${earlier.branch}" after "${later.branch}" or raise its cascade layer.`,
        });
      }
    }
  }

  // 2. Cross-block `@template` shadowing: `@layer sf.utilities` unconditionally overriding `@template` `@state` or `@variant`
  const templateStateOrVariants = allRecords.filter(
    (rec) => (rec.ownerKind === 'state' || rec.ownerKind === 'variant') && rec.ownerTemplate
  );
  const utilityLayeredRules = allRecords.filter(
    (rec) =>
      rec.layer === 'utilities' &&
      (rec.ownerKind === 'layered' || rec.ownerKind === 'nested') &&
      !rec.selector.startsWith('@template ')
  );

  for (const utilRec of utilityLayeredRules) {
    for (const branch of splitTopLevel(utilRec.selector, ',')) {
      const clean = branch.trim();
      // Match unconditional template targeting like `[data-sf~="xl-btn"]` or `[data-sf="xl-btn"]` (without trailing `:hover` / state pseudo / combinator)
      const tplAttrMatch = /^\[[a-zA-Z0-9_-]+~?=["']([a-zA-Z_][a-zA-Z0-9_-]*)["']\]$/.exec(clean);
      if (!tplAttrMatch) continue;
      const targetTpl = tplAttrMatch[1];

      for (const svRec of templateStateOrVariants) {
        if (svRec.ownerTemplate !== targetTpl) continue;
        const shadowedProps: string[] = [];
        for (const prop of svRec.effectiveDecls.keys()) {
          if (utilRec.effectiveDecls.has(prop)) {
            shadowedProps.push(prop);
          }
        }
        if (shadowedProps.length === 0) continue;

        const key = `cross|${svRec.selector}|${clean}|${shadowedProps.join(',')}`;
        if (dedupe.has(key)) continue;
        dedupe.add(key);

        const svLoc = svRec.file
          ? `${svRec.file}${svRec.line ? `:${svRec.line}` : ''}`
          : `line ${svRec.line ?? '?'}`;
        const uLoc = utilRec.file
          ? `${utilRec.file}${utilRec.line ? `:${utilRec.line}` : ''}`
          : `line ${utilRec.line ?? '?'}`;

        diagnostics.push({
          level: 'warning',
          code: 'SF_CASCADE_SHADOW',
          token: clean,
          file: utilRec.file,
          line: utilRec.line,
          message: `Unconditional rule "${clean}" in @layer sf.utilities (${uLoc}) overrides ${shadowedProps.map((p) => `"${p}"`).join(', ')} declared in "${svRec.selector}" (${svLoc}). Move overrides into @layer sf.templates or scope them to a state/variant.`,
        });
      }
    }
  }

  return diagnostics;
}

function isAutoHeightFlexColumn(decls: Map<string, string>): boolean {
  const display = (decls.get('display') ?? '').toLowerCase();
  if (display !== 'flex' && display !== 'inline-flex') return false;
  const dir = (decls.get('flex-direction') ?? '').toLowerCase();
  if (dir !== 'column' && dir !== 'column-reverse') return false;
  const maxHeight = (decls.get('max-height') ?? '').toLowerCase();
  if (!maxHeight || maxHeight === 'none') return false;
  const height = (decls.get('height') ?? '').toLowerCase();
  return !height || height === 'auto';
}

function hasZeroFlexBasisGrow(decls: Map<string, string>): boolean {
  const flexVal = (decls.get('flex') ?? '').toLowerCase().trim();
  if (flexVal) {
    const parts = flexVal.split(/\s+/);
    if (parts.length === 1 && /^\d+(?:\.\d+)?$/.test(parts[0]) && Number(parts[0]) > 0) {
      // CSS shorthand `flex: 1` expands to `flex: 1 1 0%` (zero flex-basis!)
      return true;
    }
    if (parts.length === 3) {
      const grow = Number(parts[0]);
      const basis = parts[2];
      if (grow > 0 && (basis === '0' || basis === '0px' || basis === '0%')) {
        return true;
      }
    }
  }
  const growVal = Number(decls.get('flex-grow') ?? '0');
  const basisVal = (decls.get('flex-basis') ?? '').toLowerCase().trim();
  if (growVal > 0 && (basisVal === '0' || basisVal === '0px' || basisVal === '0%')) {
    return true;
  }
  return false;
}

function hasFlexGrowPositive(decls: Map<string, string>): boolean {
  const growVal = Number(decls.get('flex-grow') ?? '0');
  if (Number.isFinite(growVal) && growVal > 0) return true;
  const flexVal = (decls.get('flex') ?? '').toLowerCase().trim();
  if (!flexVal || flexVal === 'none' || flexVal === 'initial') return false;
  if (flexVal === 'auto') return true;
  const first = flexVal.split(/\s+/)[0];
  return /^\d+(?:\.\d+)?$/.test(first) && Number(first) > 0;
}

function hasVerticalScrollOverflow(decls: Map<string, string>): boolean {
  const oy = (decls.get('overflow-y') ?? '').toLowerCase();
  if (oy === 'auto' || oy === 'scroll') return true;
  const ov = (decls.get('overflow') ?? '').toLowerCase();
  if (ov === 'auto' || ov === 'scroll') return true;
  const parts = ov.split(/\s+/);
  if (parts.length === 2 && (parts[1] === 'auto' || parts[1] === 'scroll')) return true;
  return false;
}

function isScrollingFlexColumn(decls: Map<string, string>): boolean {
  const display = (decls.get('display') ?? '').toLowerCase();
  if (display !== 'flex' && display !== 'inline-flex') return false;
  const dir = (decls.get('flex-direction') ?? '').toLowerCase();
  if (dir !== 'column' && dir !== 'column-reverse') return false;
  return hasVerticalScrollOverflow(decls);
}

function hasClippingOverflowHidden(decls: Map<string, string>): boolean {
  const oy = (decls.get('overflow-y') ?? '').toLowerCase().trim();
  if (oy === 'hidden' || oy === 'clip') return true;
  if (oy === 'auto' || oy === 'scroll' || oy === 'visible') return false;
  const ov = (decls.get('overflow') ?? '').toLowerCase().trim();
  if (ov === 'hidden' || ov === 'clip') return true;
  const parts = ov.split(/\s+/);
  if (parts.length === 2 && (parts[1] === 'hidden' || parts[1] === 'clip')) return true;
  return false;
}

function hasNonShrinkingFlex(decls: Map<string, string>): boolean {
  const pos = (decls.get('position') ?? '').toLowerCase().trim();
  if (pos === 'absolute' || pos === 'fixed') return true;
  const shrink = (decls.get('flex-shrink') ?? '').trim();
  if (shrink === '0') return true;
  const flexVal = (decls.get('flex') ?? '').toLowerCase().trim();
  if (flexVal === 'none') return true;
  if (flexVal) {
    const parts = flexVal.split(/\s+/);
    if (parts.length >= 2 && parts[1] === '0') return true;
  }
  const minH = (decls.get('min-height') ?? '').toLowerCase().trim();
  if (minH && !/^0(?:px|rem|em|%)?$/.test(minH) && minH !== 'auto' && minH !== 'unset') {
    return true;
  }
  return false;
}

function isHorizontalFlexRow(decls: Map<string, string>): boolean {
  const display = (decls.get('display') ?? '').toLowerCase().trim();
  if (display !== 'flex' && display !== 'inline-flex') return false;
  const dir = (decls.get('flex-direction') ?? '').toLowerCase().trim();
  return !dir || dir === 'row' || dir === 'row-reverse';
}

function isNonFlexColumnLayout(decls: Map<string, string>): boolean {
  const display = (decls.get('display') ?? '').toLowerCase().trim();
  if (!display) return false;
  if (
    display === 'grid' ||
    display === 'inline-grid' ||
    display === 'block' ||
    display === 'inline-block' ||
    display === 'table'
  ) {
    return true;
  }
  return isHorizontalFlexRow(decls);
}

function hasZeroMinWidth(decls: Map<string, string>): boolean {
  const minW = (decls.get('min-width') ?? '').toLowerCase().trim();
  return /^0(?:px|rem|em|%)?$/.test(minW);
}

function hasHorizontalFlexItemCue(decls: Map<string, string>): boolean {
  return hasFlexGrowPositive(decls) || hasZeroMinWidth(decls);
}

function hasHorizontalTruncationCue(decls: Map<string, string>): boolean {
  if (hasVerticalScrollOverflow(decls)) return false;
  return (
    hasZeroMinWidth(decls) && (decls.get('text-overflow') ?? '').toLowerCase().trim() === 'ellipsis'
  );
}

interface SelectorCombinatorPart {
  segment: string;
  combinatorBefore: '>' | ' ' | '+' | '~' | null;
}

function splitSelectorCombinators(branch: string): SelectorCombinatorPart[] {
  const result: SelectorCombinatorPart[] = [];
  const trimmed = branch.trim();
  let i = 0;
  let cur = '';
  let depthParen = 0;
  let depthBracket = 0;
  let quote: '"' | "'" | null = null;
  let pendingCombinator: '>' | ' ' | '+' | '~' | null = null;

  const flush = () => {
    const seg = cur.trim();
    if (seg) {
      result.push({ segment: seg, combinatorBefore: pendingCombinator });
      pendingCombinator = null;
    }
    cur = '';
  };

  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (quote) {
      cur += ch;
      if (ch === quote && !isEscapedAt(trimmed, i)) quote = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      i++;
      continue;
    }
    if (ch === '(') {
      depthParen++;
      cur += ch;
      i++;
      continue;
    }
    if (ch === ')') {
      depthParen = Math.max(0, depthParen - 1);
      cur += ch;
      i++;
      continue;
    }
    if (ch === '[') {
      depthBracket++;
      cur += ch;
      i++;
      continue;
    }
    if (ch === ']') {
      depthBracket = Math.max(0, depthBracket - 1);
      cur += ch;
      i++;
      continue;
    }
    if (depthParen === 0 && depthBracket === 0) {
      if (ch === '>' || ch === '+' || ch === '~') {
        flush();
        pendingCombinator = ch;
        i++;
        while (i < trimmed.length && trimmed[i].trim() === '') i++;
        continue;
      }
      if (ch.trim() === '') {
        flush();
        while (i < trimmed.length && trimmed[i].trim() === '') i++;
        if (
          i < trimmed.length &&
          (trimmed[i] === '>' || trimmed[i] === '+' || trimmed[i] === '~')
        ) {
          pendingCombinator = trimmed[i] as '>' | '+' | '~';
          i++;
          while (i < trimmed.length && trimmed[i].trim() === '') i++;
        } else {
          pendingCombinator = ' ';
        }
        continue;
      }
    }
    cur += ch;
    i++;
  }
  flush();
  return result;
}

function extractCompoundClasses(segment: string): string[] {
  const classes: string[] = [];
  let i = 0;
  let depthParen = 0;
  let depthBracket = 0;
  let quote: '"' | "'" | null = null;

  while (i < segment.length) {
    const ch = segment[i];
    if (quote) {
      if (ch === quote && !isEscapedAt(segment, i)) quote = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i++;
      continue;
    }
    if (ch === '(') {
      depthParen++;
      i++;
      continue;
    }
    if (ch === ')') {
      depthParen = Math.max(0, depthParen - 1);
      i++;
      continue;
    }
    if (ch === '[') {
      depthBracket++;
      i++;
      continue;
    }
    if (ch === ']') {
      depthBracket = Math.max(0, depthBracket - 1);
      i++;
      continue;
    }
    if (depthParen === 0 && depthBracket === 0 && ch === '.') {
      let j = i + 1;
      while (j < segment.length && /[a-zA-Z0-9_-]/.test(segment[j])) j++;
      if (j > i + 1) {
        classes.push(segment.slice(i + 1, j));
      }
      i = j;
      continue;
    }
    i++;
  }
  return classes;
}

function matchesFlexColumnParentSelector(
  rec: ExtractedRuleRecord,
  flexColClassPrefixes: ReadonlySet<string>,
  flexColHasRowWrapper: ReadonlySet<string>,
  isLikelyRowGrandchild: boolean
): boolean {
  if (flexColClassPrefixes.size === 0) return false;
  for (const branch of splitTopLevel(rec.selector, ',')) {
    const parts = splitSelectorCombinators(branch);
    if (parts.length === 0) continue;

    if (parts.length >= 2) {
      const targetPart = parts[parts.length - 1];
      const comb = targetPart.combinatorBefore;
      if (comb !== '>' && comb !== ' ') continue;
      const parentClasses = extractCompoundClasses(parts[parts.length - 2].segment);
      for (const parentCls of parentClasses) {
        if (!flexColClassPrefixes.has(parentCls)) continue;
        // Direct child combinator `>` always targets an immediate flex-column item.
        // Loose descendant combinator ` ` skips grandchildren inside a sibling row wrapper.
        if (comb === ' ' && flexColHasRowWrapper.has(parentCls) && isLikelyRowGrandchild) {
          continue;
        }
        return true;
      }
      continue;
    }

    // Single compound selector (no combinators): apply BEM prefix heuristic unless
    // a sibling non-shrinking horizontal flex-row wrapper owns the column-child role
    // and this rule carries horizontal flex-item cues (`#159`).
    const targetClasses = extractCompoundClasses(parts[0].segment);
    for (const cls of targetClasses) {
      for (const prefix of flexColClassPrefixes) {
        if (cls !== prefix && (cls.startsWith(`${prefix}-`) || cls.startsWith(`${prefix}__`))) {
          if (flexColHasRowWrapper.has(prefix) && isLikelyRowGrandchild) {
            continue;
          }
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Opt-in flexbox and truncation layout-safety lint pack (`#111`, `#141`):
 * 1. `noZeroBasisInAutoFlexColumn`: catches `flex: 1` / `flex: 1 1 0` inside auto-height (`max-height`, no `height`) flex columns.
 * 2. `requireMinHeightOnFlexScroll`: catches flex-growing scroll containers missing `min-height: 0`.
 * 3. `requireMinWidthOnEllipsis`: catches `text-overflow: ellipsis` rules missing `min-width: 0`.
 * 4. `requireFlexShrinkOnClippedColumnItem`: catches `overflow: hidden` children inside scrolling flex columns missing `flex-shrink: 0` / `flex: 0 0 auto`.
 */
export function lintLayoutSafety(
  ast: StarfallAST,
  rule: boolean | StarfallLayoutSafetyRule = true
): StarfallDiagnostic[] {
  if (!rule) return [];
  const cfg: StarfallLayoutSafetyRule = rule === true ? { enabled: true } : rule;
  if (cfg.enabled === false) return [];

  const checkZeroBasis = cfg.noZeroBasisInAutoFlexColumn !== false;
  const checkMinHeight = cfg.requireMinHeightOnFlexScroll !== false;
  const checkEllipsis = cfg.requireMinWidthOnEllipsis !== false;
  const checkClippedShrink = cfg.requireFlexShrinkOnClippedColumnItem !== false;
  const allowFiles = cfg.allowFiles ?? [];

  const allRecords = collectAllRuleRecords(ast).filter(
    (rec) => !rec.file || !matchesAllowFilePattern(rec.file, allowFiles)
  );
  const diagnostics: StarfallDiagnostic[] = [];

  // Pre-identify truncation macros so rules invoking them aren't falsely flagged
  const truncationMacros = new Set<string>();
  for (const macro of Object.values(ast.macros)) {
    const decls = extractMacroDecls(macro, ast);
    if ((decls.get('text-overflow') ?? '').toLowerCase() === 'ellipsis') {
      truncationMacros.add(macro.name);
    }
  }

  // Pre-collect auto-height flex column containers and scrolling flex column containers
  const autoFlexTemplates = new Set<string>();
  const autoFlexClassPrefixes = new Set<string>();
  const scrollFlexColTemplates = new Set<string>();
  const scrollFlexColClassPrefixes = new Set<string>();
  const nonShrinkingFlexRowClasses = new Set<string>();
  const templateToContains = new Map<string, Set<string>>();

  for (const tpl of Object.values(ast.templates)) {
    if (tpl.contains && tpl.contains.length > 0) {
      templateToContains.set(
        tpl.name,
        new Set(tpl.contains.filter((c) => c.kind === 'template').map((c) => c.target))
      );
    }
  }

  for (const rec of allRecords) {
    if (isAutoHeightFlexColumn(rec.effectiveDecls)) {
      if (rec.ownerKind === 'template' && rec.ownerTemplate) {
        autoFlexTemplates.add(rec.ownerTemplate);
      }
      for (const branch of splitTopLevel(rec.selector, ',')) {
        const parsed = extractLeadingClassAndTail(branch.trim());
        if (parsed && !parsed.tail) {
          autoFlexClassPrefixes.add(parsed.className);
        }
      }
    }
    if (isScrollingFlexColumn(rec.effectiveDecls)) {
      if (rec.ownerKind === 'template' && rec.ownerTemplate) {
        scrollFlexColTemplates.add(rec.ownerTemplate);
      }
      for (const branch of splitTopLevel(rec.selector, ',')) {
        const parsed = extractLeadingClassAndTail(branch.trim());
        if (parsed && !parsed.tail) {
          scrollFlexColClassPrefixes.add(parsed.className);
        }
      }
    }
    if (isHorizontalFlexRow(rec.effectiveDecls) && hasNonShrinkingFlex(rec.effectiveDecls)) {
      for (const branch of splitTopLevel(rec.selector, ',')) {
        const parsed = extractLeadingClassAndTail(branch.trim());
        if (parsed && !parsed.tail) {
          nonShrinkingFlexRowClasses.add(parsed.className);
        }
      }
    }
  }

  // Track flex-column BEM prefixes that already have a sibling non-shrinking horizontal flex-row wrapper
  // (e.g. `.settings-list-item { flex: 0 0 auto; display: flex; }`), so grandchildren like `.settings-list-value`
  // aren't misclassified as direct column items (`#159`).
  const autoFlexHasRowWrapper = new Set<string>();
  const scrollFlexColHasRowWrapper = new Set<string>();
  for (const rowCls of nonShrinkingFlexRowClasses) {
    for (const prefix of autoFlexClassPrefixes) {
      if (
        rowCls !== prefix &&
        (rowCls.startsWith(`${prefix}-`) || rowCls.startsWith(`${prefix}__`))
      ) {
        autoFlexHasRowWrapper.add(prefix);
      }
    }
    for (const prefix of scrollFlexColClassPrefixes) {
      if (
        rowCls !== prefix &&
        (rowCls.startsWith(`${prefix}-`) || rowCls.startsWith(`${prefix}__`))
      ) {
        scrollFlexColHasRowWrapper.add(prefix);
      }
    }
  }

  // Templates declared via `@contains` inside an auto-height or scrolling flex column parent
  const containedByAutoFlex = new Set<string>();
  for (const autoTpl of autoFlexTemplates) {
    const children = templateToContains.get(autoTpl);
    if (children) {
      for (const ch of children) containedByAutoFlex.add(ch);
    }
  }
  const containedByScrollFlexCol = new Set<string>();
  for (const scrollTpl of scrollFlexColTemplates) {
    const children = templateToContains.get(scrollTpl);
    if (children) {
      for (const ch of children) containedByScrollFlexCol.add(ch);
    }
  }

  for (const rec of allRecords) {
    // 1. noZeroBasisInAutoFlexColumn
    if (checkZeroBasis && hasZeroFlexBasisGrow(rec.effectiveDecls)) {
      let hasAutoFlexParent = false;
      let parentCursor = rec.parentRule;
      while (parentCursor) {
        if (isAutoHeightFlexColumn(parentCursor.effectiveDecls)) {
          hasAutoFlexParent = true;
          break;
        }
        if (isNonFlexColumnLayout(parentCursor.effectiveDecls)) {
          break;
        }
        parentCursor = parentCursor.parentRule;
      }
      if (!hasAutoFlexParent && rec.ownerTemplate && containedByAutoFlex.has(rec.ownerTemplate)) {
        hasAutoFlexParent = true;
      }
      if (!hasAutoFlexParent) {
        hasAutoFlexParent = matchesFlexColumnParentSelector(
          rec,
          autoFlexClassPrefixes,
          autoFlexHasRowWrapper,
          hasHorizontalTruncationCue(rec.effectiveDecls)
        );
      }

      if (hasAutoFlexParent) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_FLEX_ZERO_BASIS_COLLAPSE',
          token: rec.selector,
          suggestion: 'flex: 1 1 auto; min-height: 0;',
          file: rec.file,
          line: rec.line,
          message: `Rule "${rec.selector}" uses zero flex-basis ("flex: ${rec.effectiveDecls.get('flex') ?? '1 1 0'}") inside an auto-height flex column (max-height without explicit height), which collapses height to 0px. Use "flex: 1 1 auto; min-height: 0;" instead.`,
        });
      }
    }

    // 2. requireMinHeightOnFlexScroll
    if (
      checkMinHeight &&
      hasVerticalScrollOverflow(rec.effectiveDecls) &&
      hasFlexGrowPositive(rec.effectiveDecls) &&
      !rec.effectiveDecls.has('min-height')
    ) {
      diagnostics.push({
        level: 'warning',
        code: 'SF_FLEX_SCROLL_MIN_HEIGHT',
        token: rec.selector,
        suggestion: 'min-height: 0;',
        file: rec.file,
        line: rec.line,
        message: `Flex scroll rule "${rec.selector}" sets vertical overflow scrolling with positive flex-grow without "min-height: 0", risking clipped sibling headers. Add "min-height: 0;".`,
      });
    }

    // 3. requireMinWidthOnEllipsis
    if (
      checkEllipsis &&
      (rec.directDecls.get('text-overflow') ?? '').toLowerCase() === 'ellipsis' &&
      !rec.effectiveDecls.has('min-width')
    ) {
      const includesTruncMacro = [...rec.includedMacros].some((m) => truncationMacros.has(m));
      if (!includesTruncMacro) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_ELLIPSIS_MIN_WIDTH',
          token: rec.selector,
          suggestion: 'min-width: 0;',
          file: rec.file,
          line: rec.line,
          message: `Rule "${rec.selector}" sets "text-overflow: ellipsis" without "min-width: 0", which prevents truncation inside flex/grid parents. Add "min-width: 0;".`,
        });
      }
    }

    // 4. requireFlexShrinkOnClippedColumnItem (#141, #159)
    if (
      checkClippedShrink &&
      hasClippingOverflowHidden(rec.effectiveDecls) &&
      !hasNonShrinkingFlex(rec.effectiveDecls)
    ) {
      let hasScrollFlexColParent = false;
      let parentCursor = rec.parentRule;
      while (parentCursor) {
        if (isScrollingFlexColumn(parentCursor.effectiveDecls)) {
          hasScrollFlexColParent = true;
          break;
        }
        if (isNonFlexColumnLayout(parentCursor.effectiveDecls)) {
          break;
        }
        parentCursor = parentCursor.parentRule;
      }
      if (
        !hasScrollFlexColParent &&
        rec.ownerKind === 'template' &&
        rec.ownerTemplate &&
        containedByScrollFlexCol.has(rec.ownerTemplate)
      ) {
        hasScrollFlexColParent = true;
      }
      if (!hasScrollFlexColParent) {
        hasScrollFlexColParent = matchesFlexColumnParentSelector(
          rec,
          scrollFlexColClassPrefixes,
          scrollFlexColHasRowWrapper,
          hasHorizontalFlexItemCue(rec.effectiveDecls)
        );
      }

      if (hasScrollFlexColParent) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_FLEX_CLIP_SHRINK',
          token: rec.selector,
          suggestion: 'flex: 0 0 auto;',
          file: rec.file,
          line: rec.line,
          message: `Rule "${rec.selector}" sets "overflow: hidden" inside a scrolling flex-column container without "flex-shrink: 0" (or "flex: 0 0 auto"), resetting automatic min-height to 0 and risking vertically clipped text. Add "flex: 0 0 auto;" or "flex-shrink: 0;".`,
        });
      }
    }
  }

  return diagnostics;
}
