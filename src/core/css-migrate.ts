import { formatStarfall } from './formatter.js';
import { splitBlockItems, stripComments } from './parser.js';

export interface CssMigrationResult {
  sfCss: string;
  extractedTokens: Record<string, string>;
  extractedMacros: string[];
  extractedTemplates: string[];
  layeredRulesCount: number;
}

interface ParsedCssRule {
  selector: string;
  decls: Array<{ prop: string; val: string }>;
}

const COLOR_VAL_RE =
  /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b|(?:rgba?|hsla?)\([^)]+\)/g;
const SPACE_PROP_SET = new Set([
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'padding-inline',
  'padding-block',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'gap',
]);
const RADIUS_PROP_SET = new Set(['border-radius']);

const PSEUDO_TO_STATE: Record<string, string> = {
  ':hover': 'hover',
  ':focus': 'focus',
  ':focus-visible': 'focus-visible',
  ':active': 'active',
  ':disabled': 'disabled',
  ':checked': 'checked',
};

/**
 * Starter codemod converting a vanilla `.css` stylesheet into canonical StarfallCSS `.sf.css`
 * (`starfall migrate --css <file.css>`, `#118.7`):
 * 1. Extracts repeated colors, radii, and spacing values (`>= 2` occurrences) into `@theme` tokens.
 * 2. Groups repeated `>= 3`-declaration blocks into reusable `@macro` definitions.
 * 3. Wraps component class selectors (`.card`, `.card:hover`, `.card.primary`, `.card .title`)
 *    into `@template` skeletons and places remaining selectors inside `@layer sf.utilities`.
 */
export function migrateVanillaCssToStarfall(
  cssSource: string,
  options: { minTokenOccurrences?: number; minMacroDeclarations?: number } = {}
): CssMigrationResult {
  const minTokenOcc = Math.max(2, options.minTokenOccurrences ?? 2);
  const minMacroDecls = Math.max(2, options.minMacroDeclarations ?? 3);

  const cleaned = stripComments(cssSource);
  const topItems = splitBlockItems(cleaned, 1, 1);

  const rules: ParsedCssRule[] = [];
  const passthroughBlocks: string[] = [];

  for (const item of topItems) {
    if (item.type !== 'block') {
      if (item.header.trim()) passthroughBlocks.push(`${item.header.trim()};`);
      continue;
    }
    const hdr = item.header.trim();
    if (
      hdr.startsWith('@keyframes') ||
      hdr.startsWith('@font-face') ||
      hdr.startsWith('@property') ||
      hdr.startsWith('@media') ||
      hdr.startsWith('@supports') ||
      hdr.startsWith('@container')
    ) {
      passthroughBlocks.push(`${hdr} {\n${(item.body ?? '').trim()}\n}`);
      continue;
    }

    const bodyItems = splitBlockItems(item.body ?? '');
    const decls: Array<{ prop: string; val: string }> = [];
    for (const bi of bodyItems) {
      if (bi.type !== 'statement') continue;
      const colon = bi.header.indexOf(':');
      if (colon <= 0) continue;
      const prop = bi.header.slice(0, colon).trim().toLowerCase();
      const val = bi.header.slice(colon + 1).trim();
      if (prop && val) decls.push({ prop, val });
    }
    if (decls.length > 0) {
      rules.push({ selector: hdr, decls });
    }
  }

  // 1. Count repeated colors, radii, and single-length spacing values
  const colorCounts = new Map<string, number>();
  const radiusCounts = new Map<string, number>();
  const spaceCounts = new Map<string, number>();

  for (const rule of rules) {
    for (const { prop, val } of rule.decls) {
      COLOR_VAL_RE.lastIndex = 0;
      let cm: RegExpExecArray | null;
      while ((cm = COLOR_VAL_RE.exec(val)) !== null) {
        const lit = cm[0].toLowerCase();
        colorCounts.set(lit, (colorCounts.get(lit) ?? 0) + 1);
      }
      if (RADIUS_PROP_SET.has(prop) && /^\d+(?:\.\d+)?(?:px|rem)$/.test(val)) {
        radiusCounts.set(val, (radiusCounts.get(val) ?? 0) + 1);
      } else if (
        SPACE_PROP_SET.has(prop) &&
        /^\d+(?:\.\d+)?(?:px|rem)$/.test(val) &&
        val !== '0px'
      ) {
        spaceCounts.set(val, (spaceCounts.get(val) ?? 0) + 1);
      }
    }
  }

  const extractedTokens: Record<string, string> = {};
  const colorToTok = new Map<string, string>();
  const radiusToTok = new Map<string, string>();
  const spaceToTok = new Map<string, string>();

  let colorIdx = 1;
  for (const [val, cnt] of [...colorCounts.entries()].sort((a, b) => b[1] - a[1])) {
    if (cnt < minTokenOcc) continue;
    const key = `color.migrated-${colorIdx++}`;
    extractedTokens[key] = val;
    colorToTok.set(val, `$${key}`);
  }
  let radiusIdx = 1;
  for (const [val, cnt] of [...radiusCounts.entries()].sort((a, b) => b[1] - a[1])) {
    if (cnt < minTokenOcc) continue;
    const key = `radius.migrated-${radiusIdx++}`;
    extractedTokens[key] = val;
    radiusToTok.set(val, `$${key}`);
  }
  let spaceIdx = 1;
  for (const [val, cnt] of [...spaceCounts.entries()].sort((a, b) => b[1] - a[1])) {
    if (cnt < minTokenOcc) continue;
    const key = `space.migrated-${spaceIdx++}`;
    extractedTokens[key] = val;
    spaceToTok.set(val, `$${key}`);
  }

  // Replace extracted token literals in declarations
  const tokenizedRules: ParsedCssRule[] = rules.map((r) => ({
    selector: r.selector,
    decls: r.decls.map(({ prop, val }) => {
      let nextVal = val.replace(COLOR_VAL_RE, (m) => colorToTok.get(m.toLowerCase()) ?? m);
      if (RADIUS_PROP_SET.has(prop) && radiusToTok.has(nextVal)) {
        nextVal = radiusToTok.get(nextVal)!;
      } else if (SPACE_PROP_SET.has(prop) && spaceToTok.has(nextVal)) {
        nextVal = spaceToTok.get(nextVal)!;
      }
      return { prop, val: nextVal };
    }),
  }));

  // 2. Group repeated `>= minMacroDecls` identical declaration blocks into `@macro` candidates
  const sigGroups = new Map<
    string,
    { decls: Array<{ prop: string; val: string }>; ruleIndices: number[] }
  >();
  tokenizedRules.forEach((rule, idx) => {
    if (rule.decls.length < minMacroDecls) return;
    const sorted = [...rule.decls].sort((a, b) => a.prop.localeCompare(b.prop));
    const sig = sorted.map((d) => `${d.prop}:${d.val}`).join(';');
    const existing = sigGroups.get(sig);
    if (existing) {
      existing.ruleIndices.push(idx);
    } else {
      sigGroups.set(sig, { decls: sorted, ruleIndices: [idx] });
    }
  });

  const ruleMacroReplacement = new Map<number, string>();
  const macroDefs: Array<{ name: string; decls: Array<{ prop: string; val: string }> }> = [];
  let macroIdx = 1;
  for (const grp of sigGroups.values()) {
    if (grp.ruleIndices.length < 2) continue;
    const mName = `shared-block-${macroIdx++}`;
    macroDefs.push({ name: mName, decls: grp.decls });
    for (const rIdx of grp.ruleIndices) {
      ruleMacroReplacement.set(rIdx, mName);
    }
  }

  // 3. Group `.class` selectors into `@template` skeletons and non-class rules into `@layer sf.utilities`
  interface TemplateDraft {
    baseDecls: string[];
    states: Map<string, string[]>;
    variants: Map<string, string[]>;
    nested: Array<{ sel: string; lines: string[] }>;
  }
  const templates = new Map<string, TemplateDraft>();
  const layeredRules: Array<{ selector: string; lines: string[] }> = [];

  const getDraft = (name: string): TemplateDraft => {
    let d = templates.get(name);
    if (!d) {
      d = { baseDecls: [], states: new Map(), variants: new Map(), nested: [] };
      templates.set(name, d);
    }
    return d;
  };

  tokenizedRules.forEach((rule, idx) => {
    const macroName = ruleMacroReplacement.get(idx);
    const lines = macroName
      ? [`@include ${macroName};`]
      : rule.decls.map((d) => `${d.prop}: ${d.val};`);

    const sel = rule.selector.trim();
    // Single class selector: `.card`
    const baseClass = /^\.([a-zA-Z_][a-zA-Z0-9_-]*)$/.exec(sel);
    if (baseClass) {
      getDraft(baseClass[1]).baseDecls.push(...lines);
      return;
    }

    // Class + pseudo state: `.card:hover`, `.btn:focus-visible`
    const stateClass = /^\.([a-zA-Z_][a-zA-Z0-9_-]*)(:[a-zA-Z-]+)$/.exec(sel);
    if (stateClass && Object.hasOwn(PSEUDO_TO_STATE, stateClass[2])) {
      const draft = getDraft(stateClass[1]);
      const stName = PSEUDO_TO_STATE[stateClass[2]];
      const existing = draft.states.get(stName) ?? [];
      existing.push(...lines);
      draft.states.set(stName, existing);
      return;
    }

    // Compound class modifier: `.btn.primary`
    const variantClass = /^\.([a-zA-Z_][a-zA-Z0-9_-]*)\.([a-zA-Z_][a-zA-Z0-9_-]*)$/.exec(sel);
    if (variantClass) {
      const draft = getDraft(variantClass[1]);
      const existing = draft.variants.get(variantClass[2]) ?? [];
      existing.push(...lines);
      draft.variants.set(variantClass[2], existing);
      return;
    }

    // Descendant under a known base class: `.card .title` or `.card > header`
    const descPrefix = /^\.([a-zA-Z_][a-zA-Z0-9_-]*)(?=\s)/.exec(sel);
    if (descPrefix && templates.has(descPrefix[1])) {
      const rest = sel.slice(descPrefix[0].length);
      if (rest.trim().length > 0) {
        getDraft(descPrefix[1]).nested.push({ sel: `&${rest}`, lines });
        return;
      }
    }

    layeredRules.push({ selector: sel, lines });
  });

  const sections: string[] = [];

  if (Object.keys(extractedTokens).length > 0) {
    const tokenLines = Object.entries(extractedTokens).map(([k, v]) => `  $${k}: ${v};`);
    sections.push(`@theme {\n${tokenLines.join('\n')}\n}`);
  }

  for (const m of macroDefs) {
    const mLines = m.decls.map((d) => `  ${d.prop}: ${d.val};`);
    sections.push(`@macro ${m.name} {\n${mLines.join('\n')}\n}`);
  }

  for (const [tplName, draft] of templates) {
    const bodyParts: string[] = [];
    for (const l of draft.baseDecls) bodyParts.push(`  ${l}`);
    for (const [vName, vLines] of draft.variants) {
      bodyParts.push(`  @variant ${vName} {\n${vLines.map((l) => `    ${l}`).join('\n')}\n  }`);
    }
    for (const [stName, stLines] of draft.states) {
      bodyParts.push(`  @state ${stName} {\n${stLines.map((l) => `    ${l}`).join('\n')}\n  }`);
    }
    for (const n of draft.nested) {
      bodyParts.push(`  ${n.sel} {\n${n.lines.map((l) => `    ${l}`).join('\n')}\n  }`);
    }
    sections.push(`@template ${tplName} {\n${bodyParts.join('\n')}\n}`);
  }

  if (layeredRules.length > 0) {
    const inner = layeredRules
      .map((r) => `  ${r.selector} {\n${r.lines.map((l) => `    ${l}`).join('\n')}\n  }`)
      .join('\n\n');
    sections.push(`@layer sf.utilities {\n${inner}\n}`);
  }

  for (const pt of passthroughBlocks) {
    sections.push(pt);
  }

  const rawSfCss = `${sections.join('\n\n')}\n`;
  let formatted: string;
  try {
    formatted = formatStarfall(rawSfCss, { verifySafety: false }).output;
  } catch {
    formatted = rawSfCss;
  }

  return {
    sfCss: formatted,
    extractedTokens,
    extractedMacros: macroDefs.map((m) => m.name),
    extractedTemplates: [...templates.keys()],
    layeredRulesCount: layeredRules.length,
  };
}
