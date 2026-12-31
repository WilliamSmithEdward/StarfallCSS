import {
  forEachPlainAttrMatch,
  getAttrRegexBundle,
  isPrecededByCaseKeyword,
  readBalancedSlice,
  readJsAssignmentExpr,
} from '../extractor/js-scan.js';
import {
  collectTwigSetBindings,
  resolveReferencedTwigSetVars,
  stripTwigTrimMarkers,
  TWIG_SF_MACRO_CALL_RE,
} from '../extractor/twig.js';
import { formatUnifiedDiff } from '../formatter.js';
import { tokenToCssVarName } from '../theme.js';

/* ============================================================================
 * 1. Atomic Cross-File Refactoring (`starfall refactor rename`, #116.1)
 * ============================================================================ */

export type StarfallRefactorKind =
  'template' | 'variant' | 'slot' | 'macro' | 'token' | 'interface';

export interface RefactorFileChange {
  file: string;
  replacements: number;
  before: string;
  after: string;
  diff: string;
}

export interface StarfallRefactorResult {
  kind: StarfallRefactorKind;
  oldName: string;
  newName: string;
  totalReplacements: number;
  changedFiles: number;
  files: RefactorFileChange[];
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceTokenInAttributeString(
  rawAttr: string,
  oldTok: string,
  newTok: string,
  kind: StarfallRefactorKind
): { updated: string; count: number } {
  let count = 0;
  let out = rawAttr;
  const escaped = escapeRegExp(oldTok);

  if (kind === 'template') {
    // Match bare token `old` or parameterized call `old(...)` on whitespace / pipe / paren boundaries
    const re = new RegExp(`(^|[\\s|(])(${escaped})(?=$|[\\s|)(])`, 'g');
    out = out.replace(re, (_, pre: string) => {
      count++;
      return `${pre}${newTok}`;
    });
  } else if (kind === 'slot') {
    const oldSlot = oldTok.startsWith('@') ? oldTok : `@${oldTok}`;
    const newSlot = newTok.startsWith('@') ? newTok : `@${newTok}`;
    const re = new RegExp(`(^|[\\s|(])(${escapeRegExp(oldSlot)})(?=$|[\\s|)])`, 'g');
    out = out.replace(re, (_, pre: string) => {
      count++;
      return `${pre}${newSlot}`;
    });
  } else if (kind === 'variant') {
    // Match bare variant `old` or scoped `group:old`
    const re = new RegExp(`(^|[\\s|(:])(${escaped})(?=$|[\\s|)])`, 'g');
    out = out.replace(re, (_, pre: string) => {
      count++;
      return `${pre}${newTok}`;
    });
  }
  return { updated: out, count };
}

function replaceWholeIdent(
  text: string,
  oldName: string,
  newName: string,
  isIdentChar: (ch: string | undefined) => boolean
): { out: string; count: number } {
  let count = 0;
  let out = '';
  let i = 0;
  while (i < text.length) {
    const hit = text.indexOf(oldName, i);
    if (hit === -1) {
      out += text.slice(i);
      break;
    }
    const prev = hit > 0 ? text[hit - 1] : undefined;
    const next = text[hit + oldName.length];
    if (!isIdentChar(prev) && !isIdentChar(next)) {
      out += text.slice(i, hit) + newName;
      count++;
      i = hit + oldName.length;
    } else {
      out += text.slice(i, hit + 1);
      i = hit + 1;
    }
  }
  return { out, count };
}

const isSfIdentChar = (ch: string | undefined): boolean => Boolean(ch && /[a-zA-Z0-9_-]/.test(ch));

function refactorTemplateFileContent(
  source: string,
  kind: StarfallRefactorKind,
  oldName: string,
  newName: string
): { output: string; count: number } {
  let count = 0;

  if (kind === 'token') {
    const cleanOld = oldName.replace(/^\$/, '');
    const cleanNew = newName.replace(/^\$/, '');
    const r1 = replaceWholeIdent(source, `$${cleanOld}`, `$${cleanNew}`, (ch) =>
      Boolean(ch && /[a-zA-Z0-9_.-]/.test(ch))
    );
    count += r1.count;
    const oldVar = tokenToCssVarName(cleanOld);
    const newVar = tokenToCssVarName(cleanNew);
    const r2 = replaceWholeIdent(r1.out, oldVar, newVar, isSfIdentChar);
    count += r2.count;
    return { output: r2.out, count };
  }

  const cleanOld = oldName.replace(/^@/, '');
  const cleanNew = newName.replace(/^@/, '');
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.replace(/\r\n?/g, '\n').split('\n');

  const updatedLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//')) return line;

    if (kind === 'template') {
      if (
        /^@(?:template|abstract\s+template|blueprint|use|contains)\b/.test(trimmed) ||
        /\bextends\b/.test(trimmed)
      ) {
        const r = replaceWholeIdent(line, cleanOld, cleanNew, (ch) =>
          Boolean(ch && /[a-zA-Z0-9_@-]/.test(ch))
        );
        count += r.count;
        return r.out;
      }
      if (line.includes(`="${cleanOld}"`) || line.includes(`='${cleanOld}'`)) {
        let cur = line;
        for (const q of ['"', "'"]) {
          const target = `=${q}${cleanOld}${q}]`;
          const repl = `=${q}${cleanNew}${q}]`;
          if (cur.includes(target)) {
            const parts = cur.split(target);
            count += parts.length - 1;
            cur = parts.join(repl);
          }
        }
        return cur;
      }
      return line;
    }

    if (kind === 'macro') {
      if (/^@(?:macro|include|use)\b/.test(trimmed)) {
        const r = replaceWholeIdent(line, cleanOld, cleanNew, isSfIdentChar);
        count += r.count;
        return r.out;
      }
      return line;
    }

    if (kind === 'slot') {
      if (/^@slot\b/.test(trimmed)) {
        const r = replaceWholeIdent(line, cleanOld, cleanNew, isSfIdentChar);
        count += r.count;
        return r.out;
      }
      if (/^@contains\b/.test(trimmed)) {
        const r = replaceWholeIdent(line, `@${cleanOld}`, `@${cleanNew}`, isSfIdentChar);
        count += r.count;
        return r.out;
      }
      return line;
    }

    if (kind === 'interface') {
      if (/^@interface\b/.test(trimmed) || /\bimplements\b/.test(trimmed)) {
        const r = replaceWholeIdent(line, cleanOld, cleanNew, isSfIdentChar);
        count += r.count;
        return r.out;
      }
      return line;
    }

    if (kind === 'variant') {
      if (/^@(?:variant|default)\b/.test(trimmed)) {
        const r = replaceWholeIdent(line, cleanOld, cleanNew, isSfIdentChar);
        count += r.count;
        return r.out;
      }
      return line;
    }

    return line;
  });

  return { output: count > 0 ? updatedLines.join(eol) : source, count };
}

function refactorMarkupFileContent(
  source: string,
  kind: StarfallRefactorKind,
  oldName: string,
  newName: string,
  attribute: string
): { output: string; count: number } {
  if (kind === 'macro' || kind === 'interface') return { output: source, count: 0 };

  let count = 0;
  let out = source;

  if (kind === 'token') {
    const cleanOld = oldName.replace(/^\$/, '');
    const cleanNew = newName.replace(/^\$/, '');
    const oldVar = tokenToCssVarName(cleanOld);
    const newVar = tokenToCssVarName(cleanNew);
    const varRe = new RegExp(`${escapeRegExp(oldVar)}(?![a-zA-Z0-9_-])`, 'g');
    out = out.replace(varRe, () => {
      count++;
      return newVar;
    });
    const inlineVarRe = new RegExp(`\\$${escapeRegExp(cleanOld)}(?=:)`, 'g');
    out = out.replace(inlineVarRe, () => {
      count++;
      return `$${cleanNew}`;
    });
    return { output: out, count };
  }

  const escapedAttr = escapeRegExp(attribute);

  const replaceInPlainAttributes = (input: string, attrName: string): string => {
    const openRe = new RegExp(`(?:^|[\\s:])${escapeRegExp(attrName)}\\s*=\\s*(["'])`, 'g');
    const edits: Array<{ start: number; end: number; replacement: string }> = [];
    forEachPlainAttrMatch(input, openRe, (rawVal, matchIdx) => {
      const res = replaceTokenInAttributeString(rawVal, oldName, newName, kind);
      if (res.count === 0) return;
      const eqIdx = input.indexOf('=', matchIdx);
      if (eqIdx < 0) return;
      let valStart = eqIdx + 1;
      while (valStart < input.length && /\s/.test(input[valStart])) valStart++;
      valStart++; // skip opening quote
      count += res.count;
      edits.push({ start: valStart, end: valStart + rawVal.length, replacement: res.updated });
    });
    if (edits.length === 0) return input;
    let cursor = 0;
    let built = '';
    for (const edit of edits) {
      built += input.slice(cursor, edit.start) + edit.replacement;
      cursor = edit.end;
    }
    return built + input.slice(cursor);
  };

  const replaceInKeyedAttributes = (input: string, attrName: string): string => {
    const { keyedAttrPrefix } = getAttrRegexBundle(attrName);
    keyedAttrPrefix.lastIndex = 0;
    const edits: Array<{ start: number; end: number; replacement: string }> = [];
    let km: RegExpExecArray | null;
    while ((km = keyedAttrPrefix.exec(input)) !== null) {
      if (isPrecededByCaseKeyword(input, km.index)) continue;
      const afterKey = km.index + km[0].length;
      const { endIndex } = readJsAssignmentExpr(input, afterKey);
      const valSlice = input.slice(afterKey, endIndex);
      let innerChanged = false;
      const updatedSlice = valSlice.replace(
        /(["'`])([^"'`]*)\1/g,
        (lit, q: string, body: string) => {
          const res = replaceTokenInAttributeString(body, oldName, newName, kind);
          if (res.count === 0) return lit;
          count += res.count;
          innerChanged = true;
          return `${q}${res.updated}${q}`;
        }
      );
      if (innerChanged) {
        edits.push({ start: afterKey, end: endIndex, replacement: updatedSlice });
      }
    }
    if (edits.length === 0) return input;
    let cursor = 0;
    let built = '';
    for (const edit of edits) {
      built += input.slice(cursor, edit.start) + edit.replacement;
      cursor = edit.end;
    }
    return built + input.slice(cursor);
  };

  // 1. Static & interpolated HTML/JSX/Vue/Twig `data-sf="..."` (and `data-sf-slot="..."` for slot renames)
  out = replaceInPlainAttributes(out, attribute);
  if (kind === 'slot') {
    out = replaceInPlainAttributes(out, 'data-sf-slot');
  }

  // 2. Twig hashes, PHP FormBuilder arrays, & hyperscript object props (`'data-sf' => '...'`, `'data-sf': '...'`)
  out = replaceInKeyedAttributes(out, attribute);
  if (kind === 'slot') {
    out = replaceInKeyedAttributes(out, 'data-sf-slot');
  }

  // 3. Quoted strings inside `sf(...)`, `sf.template(...)`, `sf.slot(...)`, `sf.set(...)`, `sf.toggle(...)`,
  //    `sfSlot(...)`, `sf.create(...)`, `.dataset.sf = ...`, `.setAttribute('data-sf', ...)`
  const dsKey = attribute.startsWith('data-')
    ? attribute.slice(5).replace(/-([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase())
    : null;
  const safeDsKey = dsKey && /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(dsKey) ? escapeRegExp(dsKey) : null;
  const jsPatterns: RegExp[] = [
    /\b(?:sf|sfSlot|sf_attrs|sf_merge|sf\.(?:create|template|slot|set|toggle|attrs|merge))\s*\(([^;)\n]{1,400})\)/g,
    new RegExp(`\\.setAttribute\\s*\\(\\s*['"]${escapedAttr}['"]\\s*,([^;)\n]{1,400})\\)`, 'g'),
  ];
  if (safeDsKey) {
    jsPatterns.push(new RegExp(`(\\.dataset\\.${safeDsKey}\\s*=\\s*)([^;\\n]{1,400})`, 'g'));
  }

  for (const pat of jsPatterns) {
    out = out.replace(pat, (full) => {
      let innerChanged = false;
      const updated = full.replace(/(["'`])([^"'`]*)\1/g, (lit, q: string, body: string) => {
        const res = replaceTokenInAttributeString(body, oldName, newName, kind);
        if (res.count === 0) return lit;
        count += res.count;
        innerChanged = true;
        return `${q}${res.updated}${q}`;
      });
      return innerChanged ? updated : full;
    });
  }

  // 4. Same-file Twig `{% set varName = ... %}` bindings referenced by `data-sf` / `data-sf-slot` / `sf.attrs`
  if (out.includes('{%')) {
    const twigBindings = collectTwigSetBindings(out);
    if (twigBindings.size > 0) {
      const refExprs: string[] = [];
      const collectFromPlain = (attrName: string) => {
        const openRe = new RegExp(`(?:^|[\\s:])${escapeRegExp(attrName)}\\s*=\\s*(["'])`, 'g');
        forEachPlainAttrMatch(out, openRe, (rawVal) => {
          let idx = rawVal.indexOf('{{');
          while (idx >= 0) {
            const closeIdx = rawVal.indexOf('}}', idx + 2);
            if (closeIdx < 0) break;
            refExprs.push(stripTwigTrimMarkers(rawVal.slice(idx + 2, closeIdx)));
            idx = rawVal.indexOf('{{', closeIdx + 2);
          }
        });
      };
      const collectFromKeyed = (attrName: string) => {
        const { keyedAttrPrefix } = getAttrRegexBundle(attrName);
        keyedAttrPrefix.lastIndex = 0;
        let km: RegExpExecArray | null;
        while ((km = keyedAttrPrefix.exec(out)) !== null) {
          if (isPrecededByCaseKeyword(out, km.index)) continue;
          const { expr } = readJsAssignmentExpr(out, km.index + km[0].length);
          if (expr) refExprs.push(expr);
        }
      };
      collectFromPlain(attribute);
      collectFromKeyed(attribute);
      if (kind === 'slot') {
        collectFromPlain('data-sf-slot');
        collectFromKeyed('data-sf-slot');
      }
      TWIG_SF_MACRO_CALL_RE.lastIndex = 0;
      let tm: RegExpExecArray | null;
      while ((tm = TWIG_SF_MACRO_CALL_RE.exec(out)) !== null) {
        const slice = readBalancedSlice(out, tm.index + tm[0].length - 1, '(', ')');
        if (slice) refExprs.push(slice.content);
      }

      const referencedVars = resolveReferencedTwigSetVars(refExprs, twigBindings);
      if (referencedVars.size > 0) {
        const setEdits: Array<{ start: number; end: number; replacement: string }> = [];
        let cursor = out.indexOf('{%');
        while (cursor >= 0) {
          const closeIdx = out.indexOf('%}', cursor + 2);
          if (closeIdx < 0) break;
          const rawInner = out.slice(cursor + 2, closeIdx);
          const inner = stripTwigTrimMarkers(rawInner);
          if (/^set\s+/.test(inner)) {
            const rest = inner.slice(3).trim();
            const identMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)/.exec(rest);
            if (identMatch && referencedVars.has(identMatch[1])) {
              const afterIdent = rest.slice(identMatch[1].length).trimStart();
              if (afterIdent.startsWith('=')) {
                const eqPos = out.indexOf('=', cursor + 2);
                if (eqPos > cursor && eqPos < closeIdx) {
                  const rhsSlice = out.slice(eqPos + 1, closeIdx);
                  let innerChanged = false;
                  const updatedRhs = rhsSlice.replace(
                    /(["'])([^"']*)\1/g,
                    (lit, q: string, body: string, offset: number) => {
                      // Preserve hash keys like `{ 'old-variant': 'old-variant' }`
                      const afterLit = rhsSlice.slice(offset + lit.length).trimStart();
                      if (afterLit.startsWith(':')) return lit;
                      const res = replaceTokenInAttributeString(body, oldName, newName, kind);
                      if (res.count === 0) return lit;
                      count += res.count;
                      innerChanged = true;
                      return `${q}${res.updated}${q}`;
                    }
                  );
                  if (innerChanged) {
                    setEdits.push({ start: eqPos + 1, end: closeIdx, replacement: updatedRhs });
                  }
                }
              } else if (afterIdent.length === 0) {
                const endTagIdx = out.indexOf('endset', closeIdx + 2);
                if (endTagIdx > closeIdx) {
                  const openEndTag = out.lastIndexOf('{%', endTagIdx);
                  if (openEndTag > closeIdx) {
                    const body = out.slice(closeIdx + 2, openEndTag);
                    if (!body.includes('<')) {
                      const res = replaceTokenInAttributeString(body, oldName, newName, kind);
                      if (res.count > 0) {
                        count += res.count;
                        setEdits.push({
                          start: closeIdx + 2,
                          end: openEndTag,
                          replacement: res.updated,
                        });
                      }
                    }
                  }
                }
              }
            }
          }
          cursor = out.indexOf('{%', closeIdx + 2);
        }

        if (setEdits.length > 0) {
          let pos = 0;
          let built = '';
          for (const edit of setEdits) {
            built += out.slice(pos, edit.start) + edit.replacement;
            pos = edit.end;
          }
          out = built + out.slice(pos);
        }
      }
    }
  }

  return { output: out, count };
}

/**
 * Plans an atomic cross-file symbol rename across `.sf.css` templates and scanned markup/TS/JS files
 * (`starfall refactor rename <kind> <old> <new>`, `#116.1`), returning exact per-file diffs and updated text.
 */
export function planRenameSymbol(options: {
  kind: StarfallRefactorKind;
  oldName: string;
  newName: string;
  templateFiles: ReadonlyArray<{ file: string; content: string }>;
  markupFiles: ReadonlyArray<{ file: string; content: string }>;
  attribute?: string;
}): StarfallRefactorResult {
  const attribute = options.attribute ?? 'data-sf';
  const files: RefactorFileChange[] = [];
  let totalReplacements = 0;

  for (const tf of options.templateFiles) {
    const res = refactorTemplateFileContent(
      tf.content,
      options.kind,
      options.oldName,
      options.newName
    );
    if (res.count > 0) {
      totalReplacements += res.count;
      files.push({
        file: tf.file,
        replacements: res.count,
        before: tf.content,
        after: res.output,
        diff: formatUnifiedDiff(tf.file, tf.content, res.output),
      });
    }
  }

  for (const mf of options.markupFiles) {
    const res = refactorMarkupFileContent(
      mf.content,
      options.kind,
      options.oldName,
      options.newName,
      attribute
    );
    if (res.count > 0) {
      totalReplacements += res.count;
      files.push({
        file: mf.file,
        replacements: res.count,
        before: mf.content,
        after: res.output,
        diff: formatUnifiedDiff(mf.file, mf.content, res.output),
      });
    }
  }

  return {
    kind: options.kind,
    oldName: options.oldName,
    newName: options.newName,
    totalReplacements,
    changedFiles: files.length,
    files,
  };
}
