import { parseHexRgb, type SfRgbTuple } from '../../helper/sf.js';
import { evaluateTokenColorExpr, resolveThemePalettes } from '../compiler.js';
import { isEscapedAt } from '../filters.js';
import { matchesAllowFilePattern } from '../linter/shared.js';
import type { StarfallAST } from '../types.js';

/* ============================================================================
 * 5. Auto-Tokenization Reverse Lookup (`starfall audit --tokens [--fix]`, #115.4)
 * ============================================================================ */

export interface TokenMatchFinding {
  category: 'color' | 'space' | 'radius' | 'text';
  file: string;
  line: number;
  column: number;
  property: string;
  rawValue: string;
  suggestedToken: string;
  exact: boolean;
  distance?: number;
}

export interface TokenAuditResult {
  findings: TokenMatchFinding[];
  exactCount: number;
  approximateCount: number;
}

function srgbChannelToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function rgbToOklab(rgb: SfRgbTuple): [number, number, number] {
  const r = srgbChannelToLinear(rgb[0]);
  const g = srgbChannelToLinear(rgb[1]);
  const b = srgbChannelToLinear(rgb[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabDistance(a: SfRgbTuple, b: SfRgbTuple): number {
  const la = rgbToOklab(a);
  const lb = rgbToOklab(b);
  const dL = la[0] - lb[0];
  const da = la[1] - lb[1];
  const db = la[2] - lb[2];
  return Math.sqrt(dL * dL + da * da + db * db);
}

function parseLengthPx(raw: string): number | null {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === '0') return 0;
  const pxMatch = /^(-?\d+(?:\.\d+)?)px$/.exec(trimmed);
  if (pxMatch) return Number(pxMatch[1]);
  const remMatch = /^(-?\d+(?:\.\d+)?)rem$/.exec(trimmed);
  if (remMatch) return Math.round(Number(remMatch[1]) * 16 * 1000) / 1000;
  return null;
}

const SPACE_PROPS = new Set([
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'padding-inline',
  'padding-inline-start',
  'padding-inline-end',
  'padding-block',
  'padding-block-start',
  'padding-block-end',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'margin-inline',
  'margin-inline-start',
  'margin-inline-end',
  'margin-block',
  'gap',
  'row-gap',
  'column-gap',
]);

const RADIUS_PROPS = new Set([
  'border-radius',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-left-radius',
  'border-bottom-right-radius',
  'border-start-start-radius',
  'border-start-end-radius',
  'border-end-start-radius',
  'border-end-end-radius',
]);

export type TokenAuditCategory = 'color' | 'space' | 'radius' | 'text';

export interface TokenAuditOptions {
  maxColorDelta?: number;
  allowFiles?: string[];
  /** Exclude perceptual nearest-neighbor matches (`exact: false`) and return only exact token matches (`#153`). */
  exactOnly?: boolean;
  /** Restrict reverse lookup to specific categories (`color`, `space`, `radius`, `text`) (`#153`). */
  categories?: ReadonlyArray<TokenAuditCategory>;
}

/**
 * Matches raw colors (exact or perceptual OKLab distance, including alpha -> `$color.* | alpha(N%)`),
 * spacing lengths, border radii, and font sizes in `.sf.css` modules back to resolved `@theme` `$tokens`
 * (`starfall audit --tokens`, `#115.4`, `#153`).
 */
export function auditTokenization(
  ast: StarfallAST,
  files: ReadonlyArray<{ file: string; content: string }>,
  options: TokenAuditOptions = {}
): TokenAuditResult {
  const maxColorDelta = options.maxColorDelta ?? 0.035;
  const allowFiles = options.allowFiles ?? [];
  const exactOnly = options.exactOnly ?? false;
  const enabledCategories: ReadonlySet<TokenAuditCategory> | null =
    options.categories && options.categories.length > 0 ? new Set(options.categories) : null;
  const categoryEnabled = (cat: TokenAuditCategory): boolean =>
    enabledCategories === null || enabledCategories.has(cat);
  const palette = resolveThemePalettes(ast).light;

  const colorTokens: Array<{ name: string; rgb: SfRgbTuple }> = [];
  const spaceByPx = new Map<number, string>();
  const radiusByPx = new Map<number, string>();
  const textByPx = new Map<number, string>();

  for (const [key, val] of Object.entries(palette)) {
    if (key.startsWith('color.')) {
      const rgb = parseHexRgb(val) ?? evaluateTokenColorExpr(val, palette)?.rgb ?? null;
      if (rgb) colorTokens.push({ name: `$${key}`, rgb });
    } else if (key.startsWith('space.')) {
      const px = parseLengthPx(val);
      if (px !== null && px > 0 && !spaceByPx.has(px)) spaceByPx.set(px, `$${key}`);
    } else if (key.startsWith('radius.')) {
      const px = parseLengthPx(val);
      if (px !== null && px > 0 && !radiusByPx.has(px)) radiusByPx.set(px, `$${key}`);
    } else if (key.startsWith('text.')) {
      const px = parseLengthPx(val);
      if (px !== null && px > 0 && !textByPx.has(px)) textByPx.set(px, `$${key}`);
    }
  }

  const findColorMatch = (
    rawLit: string
  ): { token: string; exact: boolean; distance: number } | null => {
    const parsed = evaluateTokenColorExpr(rawLit, palette);
    if (!parsed || parsed.alpha <= 0) return null;
    let best: { name: string; dist: number; exact: boolean } | null = null;
    for (const ct of colorTokens) {
      const exactRgb =
        ct.rgb[0] === parsed.rgb[0] && ct.rgb[1] === parsed.rgb[1] && ct.rgb[2] === parsed.rgb[2];
      const dist = exactRgb ? 0 : oklabDistance(parsed.rgb, ct.rgb);
      if (dist <= maxColorDelta && (!best || dist < best.dist)) {
        best = { name: ct.name, dist, exact: exactRgb };
      }
    }
    if (!best) return null;
    const pct = Math.round(parsed.alpha * 100);
    const token = pct < 100 ? `${best.name} | alpha(${pct}%)` : best.name;
    return { token, exact: best.exact, distance: Math.round(best.dist * 10000) / 10000 };
  };

  const findings: TokenMatchFinding[] = [];

  for (const { file, content } of files) {
    if (matchesAllowFilePattern(file, allowFiles)) continue;
    const lines = content.replace(/\r\n?/g, '\n').split('\n');
    let inTheme = false;
    let themeDepth = 0;

    for (let ln = 0; ln < lines.length; ln++) {
      const lineText = lines[ln];
      const trimmed = lineText.trim();
      if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*')) continue;

      if (!inTheme && /^@theme\b/.test(trimmed) && trimmed.includes('{')) {
        inTheme = true;
        themeDepth = 0;
      }
      if (inTheme) {
        for (const ch of trimmed) {
          if (ch === '{') themeDepth++;
          else if (ch === '}') themeDepth--;
        }
        if (themeDepth <= 0) inTheme = false;
        continue;
      }

      if (trimmed.startsWith('@') || trimmed.includes('{') || trimmed.includes('}')) continue;
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx <= 0) continue;
      const prop = trimmed.slice(0, colonIdx).trim().toLowerCase();
      let rawValPart = trimmed.slice(colonIdx + 1);
      const commentIdx = rawValPart.indexOf('//');
      if (commentIdx >= 0 && rawValPart[commentIdx - 1] !== ':') {
        rawValPart = rawValPart.slice(0, commentIdx);
      }
      rawValPart = rawValPart.trim();
      if (rawValPart.endsWith(';')) {
        rawValPart = rawValPart.slice(0, -1).trim();
      }
      if (!rawValPart || rawValPart.includes('$') || rawValPart.includes('var(')) continue;

      // 1. Color literals (hex / rgb / rgba / hsl / hsla / oklch / oklab)
      if (categoryEnabled('color')) {
        const colorRe =
          /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b|(?:rgba?|hsla?|oklch|oklab)\([^)]+\)/g;
        let cm: RegExpExecArray | null;
        while ((cm = colorRe.exec(rawValPart)) !== null) {
          const hit = findColorMatch(cm[0]);
          if (hit && (!exactOnly || hit.exact)) {
            const col = Math.max(1, lineText.indexOf(cm[0]) + 1);
            findings.push({
              category: 'color',
              file,
              line: ln + 1,
              column: col,
              property: prop,
              rawValue: cm[0],
              suggestedToken: hit.token,
              exact: hit.exact,
              distance: hit.distance,
            });
          }
        }
      }

      // 2. Exact spacing / radius / font-size single-length match
      const px = parseLengthPx(rawValPart);
      if (px !== null && px > 0) {
        let matchedTok: string | undefined;
        let category: 'space' | 'radius' | 'text' | null = null;
        if (SPACE_PROPS.has(prop)) {
          matchedTok = spaceByPx.get(px);
          category = 'space';
        } else if (RADIUS_PROPS.has(prop)) {
          matchedTok = radiusByPx.get(px);
          category = 'radius';
        } else if (prop === 'font-size') {
          matchedTok = textByPx.get(px);
          category = 'text';
        }
        if (matchedTok && category && categoryEnabled(category)) {
          const col = Math.max(1, lineText.indexOf(rawValPart, lineText.indexOf(':')) + 1);
          findings.push({
            category,
            file,
            line: ln + 1,
            column: col,
            property: prop,
            rawValue: rawValPart,
            suggestedToken: matchedTok,
            exact: true,
          });
        }
      }
    }
  }

  return {
    findings,
    exactCount: findings.filter((f) => f.exact).length,
    approximateCount: findings.filter((f) => !f.exact).length,
  };
}

/**
 * Safely replaces exact raw color/space/radius/text token matches inside a `.sf.css` file
 * with their matching `@theme` `$token` references (`starfall audit --tokens --fix`, `#115.4`).
 */
export function applyTokenizationFixes(
  source: string,
  findings: readonly TokenMatchFinding[]
): { output: string; replacedCount: number } {
  const exactOnly = findings.filter((f) => f.exact && f.line > 0);
  if (exactOnly.length === 0) return { output: source, replacedCount: 0 };

  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let replacedCount = 0;

  // Apply right-to-left per line so column offsets stay exact
  const byLine = new Map<number, TokenMatchFinding[]>();
  for (const f of exactOnly) {
    const list = byLine.get(f.line) ?? [];
    list.push(f);
    byLine.set(f.line, list);
  }

  for (const [lineNum, lineFindings] of byLine) {
    const idx = lineNum - 1;
    if (idx < 0 || idx >= lines.length) continue;
    let text = lines[idx];
    const sorted = [...lineFindings].sort((a, b) => b.column - a.column);
    for (const f of sorted) {
      const start = Math.max(0, f.column - 1);
      if (text.slice(start, start + f.rawValue.length) === f.rawValue) {
        const before = text.slice(0, start);
        const after = text.slice(start + f.rawValue.length);
        // Avoid replacing inside quoted strings
        let quote: '"' | "'" | null = null;
        for (let k = 0; k < before.length; k++) {
          const ch = before[k];
          if (quote) {
            if (ch === quote && !isEscapedAt(before, k)) quote = null;
          } else if (ch === '"' || ch === "'") {
            quote = ch;
          }
        }
        if (quote) continue;
        text = `${before}${f.suggestedToken}${after}`;
        replacedCount++;
      }
    }
    lines[idx] = text;
  }

  return {
    output: replacedCount > 0 ? lines.join(eol) : source,
    replacedCount,
  };
}
