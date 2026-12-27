import { isEscapedAt } from '../filters.js';
import type { StarfallDiagnostic } from '../types.js';
import {
  getLineColAtOffset,
  LOGICAL_PROPERTY_SUGGESTIONS,
  maskCommentsPreservingOffsets,
  matchesAllowFilePattern,
  matchSimpleGlob,
  normalizeToggle,
  type StarfallNoInlineStylesRule,
} from './shared.js';

function camelToKebabCssProp(prop: string): string {
  if (prop.startsWith('--')) return prop;
  return prop
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/^ms-/, '-ms-')
    .toLowerCase();
}

function isAllowedInlineCssProp(kebabProp: string, allowProperties: readonly string[]): boolean {
  if (allowProperties.length === 0) return false;
  for (const raw of allowProperties) {
    const pat = raw.startsWith('--') ? raw : camelToKebabCssProp(raw.trim());
    if (!pat) continue;
    if (pat === kebabProp) return true;
    if (pat.includes('*') && matchSimpleGlob(kebabProp, pat)) return true;
  }
  return false;
}

function isPhysicalInlineCssProp(kebabProp: string, rawVal?: string): boolean {
  if (Object.hasOwn(LOGICAL_PROPERTY_SUGGESTIONS, kebabProp)) return true;
  if (
    (kebabProp === 'text-align' || kebabProp === 'float' || kebabProp === 'clear') &&
    rawVal !== undefined
  ) {
    const clean = rawVal
      .trim()
      .replace(/^['"]|['"]$/g, '')
      .toLowerCase();
    return clean === 'left' || clean === 'right';
  }
  return false;
}

function containsStaticColorLiteral(rawVal: string): boolean {
  if (/#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![a-zA-Z0-9_-])/.test(rawVal)) {
    return true;
  }
  return /\b(?:rgba?|hsla?|oklch|oklab|hwb)\s*\(/i.test(rawVal);
}

function isEmptyStyleResetValue(rhsExpr: string): boolean {
  const t = rhsExpr.trim();
  return t === '' || t === '""' || t === "''" || t === '``';
}

function isStaticJsInlineValue(rhsExpr: string): boolean {
  const t = rhsExpr.trim();
  if (!t) return false;
  if (/^-?\d+(?:\.\d+)?$/.test(t)) return true;
  if (
    t.length >= 2 &&
    ((t[0] === '"' && t[t.length - 1] === '"') || (t[0] === "'" && t[t.length - 1] === "'"))
  ) {
    return true;
  }
  if (t.length >= 2 && t[0] === '`' && t[t.length - 1] === '`' && !t.includes('${')) {
    return true;
  }
  return false;
}

function parseCssDeclarationString(rawCss: string): Array<{ prop: string; val: string }> {
  const out: Array<{ prop: string; val: string }> = [];
  for (const part of rawCss.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    const prop = camelToKebabCssProp(trimmed.slice(0, colon).trim());
    const val = trimmed.slice(colon + 1).trim();
    if (prop) out.push({ prop, val });
  }
  return out;
}

function parseJsxStyleObjectEntries(innerObj: string): Array<{ prop: string; valExpr: string }> {
  const out: Array<{ prop: string; valExpr: string }> = [];
  let cur = '';
  let depth = 0;
  let q: '"' | "'" | '`' | null = null;
  const parts: string[] = [];
  for (let i = 0; i < innerObj.length; i++) {
    const ch = innerObj[i];
    if (q) {
      cur += ch;
      if (ch === q && !isEscapedAt(innerObj, i)) q = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      q = ch;
      cur += ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());

  for (const part of parts) {
    const colon = part.indexOf(':');
    if (colon <= 0) continue;
    const rawKey = part
      .slice(0, colon)
      .trim()
      .replace(/^['"]|['"]$/g, '');
    const valExpr = part.slice(colon + 1).trim();
    if (rawKey) out.push({ prop: camelToKebabCssProp(rawKey), valExpr });
  }
  return out;
}

/**
 * Inline-style lint rule (`lint.noInlineStyles`, `#118`, `#124`):
 * - `mode: 'all'` (default): strict-CSP mode flagging inline `style="..."` HTML/JSX attributes
 *   and imperative `.style.<prop> = ...` / `.setAttribute('style', ...)` mutations.
 * - `mode: 'physical-only'`: flags only physical directional inline properties (`left`, `right`,
 *   `margin-left`, `padding-right`, etc.) unless listed in `allowProperties`.
 * - `mode: 'static-values'`: allows dynamic runtime geometry/custom-property assignments while
 *   flagging static literal inline style values (and optional `forbidStaticColors` / `forbidPhysicalProperties`).
 */
export function lintNoInlineStyles(
  content: string,
  file: string,
  rule: boolean | StarfallNoInlineStylesRule
): StarfallDiagnostic[] {
  const toggle = normalizeToggle(rule);
  if (!toggle.enabled || matchesAllowFilePattern(file, toggle.allowFiles)) return [];

  const cfg: StarfallNoInlineStylesRule = typeof rule === 'object' && rule !== null ? rule : {};
  const mode = cfg.mode ?? 'all';
  const allowProperties = cfg.allowProperties ?? [];
  const forbidPhysical = cfg.forbidPhysicalProperties ?? mode === 'physical-only';
  const forbidStaticColors = cfg.forbidStaticColors ?? mode === 'static-values';
  const ignoreEmptyResets = cfg.ignoreEmptyResets ?? true;

  const shouldFlagPropVal = (
    prop: string,
    valExpr: string,
    isStaticVal: boolean
  ): string | null => {
    if (mode === 'static-values' && ignoreEmptyResets && isEmptyStyleResetValue(valExpr)) {
      return null;
    }
    const kebab = camelToKebabCssProp(prop);
    const allowed = isAllowedInlineCssProp(kebab, allowProperties);

    if (forbidStaticColors && containsStaticColorLiteral(valExpr)) {
      return `Inline style property "${kebab}" uses hardcoded static color "${valExpr.trim()}". Use a Starfall @theme token instead.`;
    }
    if (forbidPhysical && isPhysicalInlineCssProp(kebab, valExpr) && !allowed) {
      const suggestion = LOGICAL_PROPERTY_SUGGESTIONS[kebab];
      return suggestion
        ? `Inline style uses physical property "${kebab}". Prefer logical "${suggestion}" or a Starfall template/utility.`
        : `Inline style uses physical directional declaration "${kebab}: ${valExpr.trim()}". Prefer a CSS logical value.`;
    }
    if (mode === 'physical-only') {
      return null;
    }
    if (allowed) {
      return null;
    }
    if (mode === 'static-values') {
      if (!isStaticVal) return null;
      return `Static inline style "${kebab}: ${valExpr.trim()}" should live in a Starfall @template, @variant, or utility instead of inline style.`;
    }
    return null;
  };

  const norm = content.replace(/\r\n?/g, '\n');
  const masked = maskCommentsPreservingOffsets(norm);
  const diagnostics: StarfallDiagnostic[] = [];

  // 1. HTML / JSX inline `style="..."`, `style='...'`, or `style={{ ... }}` attributes inside opening tags
  let i = 0;
  while (i < masked.length) {
    const openIdx = masked.indexOf('<', i);
    if (openIdx === -1) break;
    const nextCh = masked[openIdx + 1];
    if (!nextCh || !/[a-zA-Z]/.test(nextCh)) {
      i = openIdx + 1;
      continue;
    }
    let j = openIdx + 2;
    let q: '"' | "'" | null = null;
    let braceDepth = 0;
    while (j < masked.length) {
      const ch = masked[j];
      if (q) {
        if (ch === q && !isEscapedAt(masked, j)) q = null;
      } else if (ch === '"' || ch === "'") {
        q = ch;
      } else if (ch === '{') {
        braceDepth++;
      } else if (ch === '}') {
        braceDepth = Math.max(0, braceDepth - 1);
      } else if (ch === '>' && braceDepth === 0) {
        break;
      }
      j++;
    }
    if (j >= masked.length) break;
    const tagText = masked.slice(openIdx, j + 1);
    const styleMatch = /(?:^|\s)style\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\{)/.exec(tagText);
    if (styleMatch) {
      const attrOffset =
        openIdx +
        styleMatch.index +
        (styleMatch[0].startsWith(' ') ||
        styleMatch[0].startsWith('\n') ||
        styleMatch[0].startsWith('\t')
          ? 1
          : 0);
      const pos = getLineColAtOffset(norm, attrOffset);
      const rawHtmlStyle = styleMatch[1] ?? styleMatch[2];

      if (
        mode === 'all' &&
        allowProperties.length === 0 &&
        !cfg.forbidPhysicalProperties &&
        !cfg.forbidStaticColors
      ) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_NO_INLINE_STYLE',
          token: 'style=',
          file,
          line: pos.line,
          column: pos.column,
          message:
            'Inline "style=" attribute violates strict CSP (style-src without unsafe-inline). Use Starfall data-sf states, bounded @for data-attribute scales, or @vars tokens instead.',
        });
      } else if (rawHtmlStyle !== undefined) {
        const decls = parseCssDeclarationString(rawHtmlStyle);
        if (decls.length === 0 && mode === 'all') {
          diagnostics.push({
            level: 'warning',
            code: 'SF_NO_INLINE_STYLE',
            token: 'style=',
            file,
            line: pos.line,
            column: pos.column,
            message:
              'Inline "style=" attribute violates strict CSP (style-src without unsafe-inline). Use Starfall data-sf states, bounded @for data-attribute scales, or @vars tokens instead.',
          });
        } else {
          for (const d of decls) {
            const isDynamicHtml =
              d.val.includes('${') || d.val.includes('{{') || d.val.includes('<%');
            const granularReason = shouldFlagPropVal(d.prop, d.val, !isDynamicHtml);
            if (granularReason) {
              diagnostics.push({
                level: 'warning',
                code: 'SF_NO_INLINE_STYLE',
                token: `${d.prop}: ${d.val}`,
                file,
                line: pos.line,
                column: pos.column,
                message: granularReason,
              });
            } else if (mode === 'all' && !isAllowedInlineCssProp(d.prop, allowProperties)) {
              diagnostics.push({
                level: 'warning',
                code: 'SF_NO_INLINE_STYLE',
                token: `${d.prop}: ${d.val}`,
                file,
                line: pos.line,
                column: pos.column,
                message:
                  'Inline "style=" attribute violates strict CSP (style-src without unsafe-inline). Use Starfall data-sf states, bounded @for data-attribute scales, or @vars tokens instead.',
              });
            }
          }
        }
      } else {
        const openObjIdx = tagText.indexOf('{{', styleMatch.index);
        let objEnd = openObjIdx + 2;
        let d = 2;
        while (objEnd < tagText.length && d > 0) {
          if (tagText[objEnd] === '{') d++;
          else if (tagText[objEnd] === '}') d--;
          objEnd++;
        }
        const innerObj = tagText.slice(openObjIdx + 2, Math.max(openObjIdx + 2, objEnd - 2));
        const entries = parseJsxStyleObjectEntries(innerObj);
        for (const entry of entries) {
          const isStaticVal = isStaticJsInlineValue(entry.valExpr);
          const granularReason = shouldFlagPropVal(entry.prop, entry.valExpr, isStaticVal);
          if (granularReason) {
            diagnostics.push({
              level: 'warning',
              code: 'SF_NO_INLINE_STYLE',
              token: `${entry.prop}: ${entry.valExpr}`,
              file,
              line: pos.line,
              column: pos.column,
              message: granularReason,
            });
          } else if (mode === 'all' && !isAllowedInlineCssProp(entry.prop, allowProperties)) {
            diagnostics.push({
              level: 'warning',
              code: 'SF_NO_INLINE_STYLE',
              token: 'style=',
              file,
              line: pos.line,
              column: pos.column,
              message:
                'Inline "style=" attribute violates strict CSP (style-src without unsafe-inline). Use Starfall data-sf states, bounded @for data-attribute scales, or @vars tokens instead.',
            });
          }
        }
      }
    }
    i = j + 1;
  }

  // 2. Imperative DOM `.style.<prop> = ...`, `.style.cssText = ...`, `.style.setProperty(...)`, `.setAttribute('style', ...)`
  const stylePropAssignRe =
    /\.style(?:\.([a-zA-Z_$][a-zA-Z0-9_$]*)|\['([^']+)'\]|\["([^"]+)"\])\s*=(?!=)([^;\n]{0,240})/g;
  let m: RegExpExecArray | null;
  while ((m = stylePropAssignRe.exec(masked)) !== null) {
    const rawProp = m[1] ?? m[2] ?? m[3] ?? '';
    const rhs = (m[4] ?? '').trim();
    const pos = getLineColAtOffset(norm, m.index);
    const tokenText = `.style.${rawProp} =`;

    if (rawProp === 'cssText') {
      const litMatch = /^['"]([^'"]*)['"]$/.exec(rhs);
      if (litMatch && (mode !== 'all' || allowProperties.length > 0)) {
        for (const d of parseCssDeclarationString(litMatch[1])) {
          const reason = shouldFlagPropVal(d.prop, d.val, true);
          if (reason) {
            diagnostics.push({
              level: 'warning',
              code: 'SF_NO_INLINE_STYLE',
              token: `${d.prop}: ${d.val}`,
              file,
              line: pos.line,
              column: pos.column,
              message: reason,
            });
          } else if (mode === 'all' && !isAllowedInlineCssProp(d.prop, allowProperties)) {
            diagnostics.push({
              level: 'warning',
              code: 'SF_NO_INLINE_STYLE',
              token: tokenText,
              file,
              line: pos.line,
              column: pos.column,
              message: `Imperative inline style mutation "${tokenText}" violates strict CSP. Toggle data-sf / data-* state attributes or use @for data-attribute scales instead.`,
            });
          }
        }
        continue;
      }
      if (mode === 'all') {
        diagnostics.push({
          level: 'warning',
          code: 'SF_NO_INLINE_STYLE',
          token: tokenText,
          file,
          line: pos.line,
          column: pos.column,
          message: `Imperative inline style mutation "${tokenText}" violates strict CSP. Toggle data-sf / data-* state attributes or use @for data-attribute scales instead.`,
        });
      }
      continue;
    }

    const kebab = camelToKebabCssProp(rawProp);
    const isStaticVal = isStaticJsInlineValue(rhs);
    const granularReason = shouldFlagPropVal(kebab, rhs, isStaticVal);
    if (granularReason) {
      diagnostics.push({
        level: 'warning',
        code: 'SF_NO_INLINE_STYLE',
        token: tokenText,
        file,
        line: pos.line,
        column: pos.column,
        message: granularReason,
      });
    } else if (mode === 'all' && !isAllowedInlineCssProp(kebab, allowProperties)) {
      diagnostics.push({
        level: 'warning',
        code: 'SF_NO_INLINE_STYLE',
        token: tokenText,
        file,
        line: pos.line,
        column: pos.column,
        message: `Imperative inline style mutation "${tokenText}" violates strict CSP. Toggle data-sf / data-* state attributes or use @for data-attribute scales instead.`,
      });
    }
  }

  const styleSetPropRe = /\.style\.setProperty\s*\(\s*(?:['"]([^'"]+)['"]\s*,\s*([^)\n]{0,200}))?/g;
  while ((m = styleSetPropRe.exec(masked)) !== null) {
    const pos = getLineColAtOffset(norm, m.index);
    const rawProp = m[1];
    const rhs = (m[2] ?? '').trim();
    if (rawProp) {
      const kebab = camelToKebabCssProp(rawProp);
      const isStaticVal = isStaticJsInlineValue(rhs);
      const granularReason = shouldFlagPropVal(kebab, rhs, isStaticVal);
      if (granularReason) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_NO_INLINE_STYLE',
          token: `.style.setProperty('${rawProp}', ...)`,
          file,
          line: pos.line,
          column: pos.column,
          message: granularReason,
        });
      } else if (mode === 'all' && !isAllowedInlineCssProp(kebab, allowProperties)) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_NO_INLINE_STYLE',
          token: '.style.setProperty(',
          file,
          line: pos.line,
          column: pos.column,
          message:
            'Imperative ".style.setProperty(...)" violates strict CSP (style-src without unsafe-inline). Use static data-* attribute scales via @for or data-sf variants instead.',
        });
      }
    } else if (mode === 'all') {
      diagnostics.push({
        level: 'warning',
        code: 'SF_NO_INLINE_STYLE',
        token: '.style.setProperty(',
        file,
        line: pos.line,
        column: pos.column,
        message:
          'Imperative ".style.setProperty(...)" violates strict CSP (style-src without unsafe-inline). Use static data-* attribute scales via @for or data-sf variants instead.',
      });
    }
  }

  const setAttrStyleRe = /\.setAttribute\s*\(\s*['"]style['"]\s*,\s*([^)\n]{0,240})/g;
  while ((m = setAttrStyleRe.exec(masked)) !== null) {
    const pos = getLineColAtOffset(norm, m.index);
    const rhs = (m[1] ?? '').trim();
    const litMatch = /^['"]([^'"]*)['"]$/.exec(rhs);
    if (litMatch && (mode !== 'all' || allowProperties.length > 0)) {
      for (const d of parseCssDeclarationString(litMatch[1])) {
        const reason = shouldFlagPropVal(d.prop, d.val, true);
        if (reason) {
          diagnostics.push({
            level: 'warning',
            code: 'SF_NO_INLINE_STYLE',
            token: `${d.prop}: ${d.val}`,
            file,
            line: pos.line,
            column: pos.column,
            message: reason,
          });
        } else if (mode === 'all' && !isAllowedInlineCssProp(d.prop, allowProperties)) {
          diagnostics.push({
            level: 'warning',
            code: 'SF_NO_INLINE_STYLE',
            token: "setAttribute('style', ...)",
            file,
            line: pos.line,
            column: pos.column,
            message:
              'Imperative setAttribute("style", ...) violates strict CSP. Use data-sf states or @for attribute scales instead.',
          });
        }
      }
      continue;
    }
    if (mode === 'all') {
      diagnostics.push({
        level: 'warning',
        code: 'SF_NO_INLINE_STYLE',
        token: "setAttribute('style', ...)",
        file,
        line: pos.line,
        column: pos.column,
        message:
          'Imperative setAttribute("style", ...) violates strict CSP. Use data-sf states or @for attribute scales instead.',
      });
    }
  }

  return diagnostics;
}
