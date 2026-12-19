/**
 * Splits a raw `data-sf` attribute string into clean Starfall tokens,
 * keeping parenthesized template calls like `card(pad: 8, radius: 2xl)` intact
 * while ignoring visual pipe dividers (`|`) and JS falsy string leaks.
 */
export function tokenizeAttributeValue(value: string): string[] {
  const rawTokens: string[] = [];
  let current = '';
  let parenDepth = 0;

  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '(' || ch === '[') {
      parenDepth++;
      current += ch;
      continue;
    }
    if (ch === ')' || ch === ']') {
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
      continue;
    }
    if (parenDepth === 0 && /\s/.test(ch)) {
      const trimmed = current.trim();
      if (trimmed) rawTokens.push(trimmed);
      current = '';
      continue;
    }
    current += ch;
  }

  const trailing = current.trim();
  if (trailing) rawTokens.push(trailing);

  return rawTokens.filter(
    (t) =>
      t.length > 0 &&
      t !== '|' &&
      t !== 'false' &&
      t !== 'null' &&
      t !== 'undefined' &&
      !t.includes('${')
  );
}

/**
 * Finds balanced delimited slices such as `{ ... }` or `( ... )` starting at `openIndex`,
 * properly handling single quotes, double quotes, and JS template literals with `${...}`.
 */
function readBalancedSlice(
  source: string,
  openIndex: number,
  openChar: '{' | '(',
  closeChar: '}' | ')'
): { content: string; endIndex: number } | null {
  if (source[openIndex] !== openChar) return null;
  let depth = 1;
  let i = openIndex + 1;

  while (i < source.length && depth > 0) {
    const ch = source[i];

    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      while (i < source.length) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    if (ch === '`') {
      i++;
      while (i < source.length) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === '$' && source[i + 1] === '{') {
          const interp = readBalancedSlice(source, i + 1, '{', '}');
          if (interp) {
            i = interp.endIndex;
            continue;
          }
        }
        if (source[i] === '`') {
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return {
          content: source.slice(openIndex + 1, i),
          endIndex: i + 1,
        };
      }
    }
    i++;
  }

  return null;
}

/**
 * Extracts string literals, template literal static parts, and nested ternary strings
 * from a JS/TS expression string.
 */
function extractFromJsExpression(expr: string, out: Set<string>): void {
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];

    // Single or double-quoted string literal
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let buf = '';
      i++;
      while (i < expr.length) {
        if (expr[i] === '\\') {
          buf += expr[i + 1] ?? '';
          i += 2;
          continue;
        }
        if (expr[i] === quote) {
          i++;
          break;
        }
        buf += expr[i];
        i++;
      }
      for (const tok of tokenizeAttributeValue(buf)) {
        out.add(tok);
      }
      continue;
    }

    // Template literal `... ${ ... } ...`
    if (ch === '`') {
      let staticBuf = '';
      i++;
      while (i < expr.length) {
        if (expr[i] === '\\') {
          staticBuf += expr[i + 1] ?? '';
          i += 2;
          continue;
        }
        if (expr[i] === '$' && expr[i + 1] === '{') {
          staticBuf += ' ';
          const interp = readBalancedSlice(expr, i + 1, '{', '}');
          if (interp) {
            extractFromJsExpression(interp.content, out);
            i = interp.endIndex;
            continue;
          }
        }
        if (expr[i] === '`') {
          i++;
          break;
        }
        staticBuf += expr[i];
        i++;
      }
      for (const tok of tokenizeAttributeValue(staticBuf)) {
        out.add(tok);
      }
      continue;
    }

    // Object literal keys inside expressions e.g. `{ elevated: active, loading }`
    if (ch === '{') {
      const block = readBalancedSlice(expr, i, '{', '}');
      if (block) {
        extractObjectKeysAndValues(block.content, out);
        i = block.endIndex;
        continue;
      }
    }

    i++;
  }
}

function extractObjectKeysAndValues(objBody: string, out: Set<string>): void {
  // First extract any quoted keys or string values inside the object body
  extractFromJsExpression(objBody, out);

  // Also capture unquoted identifier keys like `{ elevated: active, loading }`
  const entries = objBody.split(',');
  for (const entry of entries) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    const keyCandidate = (colonIdx >= 0 ? trimmed.slice(0, colonIdx) : trimmed).trim();
    if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(keyCandidate)) {
      out.add(keyCandidate);
    }
  }
}

/**
 * Extracts all Starfall tokens referenced in HTML, JSX/TSX, Vue, Svelte, Astro,
 * Twig, PHP/Blade, and `sf(...)` helper invocations.
 */
export function extractTokensFromContent(
  content: string,
  attribute: string = 'data-sf'
): Set<string> {
  const tokens = new Set<string>();
  const escapedAttr = attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // 1a. Plain HTML / Twig / Svelte / JS-template-literal string attributes:
  //     Handles both static `data-sf="btn primary"` and interpolated
  //     HTML strings like `data-sf="row ${active ? 'bg:primary/18' : 'bg:transparent'}"`
  const plainAttrRegex = new RegExp(
    `(?:^|\\s)${escapedAttr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    'g'
  );
  let match: RegExpExecArray | null;
  while ((match = plainAttrRegex.exec(content)) !== null) {
    const raw = match[1] ?? match[2] ?? '';
    if (raw.includes('${')) {
      let staticBuf = '';
      let idx = 0;
      while (idx < raw.length) {
        if (raw[idx] === '$' && raw[idx + 1] === '{') {
          staticBuf += ' ';
          const interp = readBalancedSlice(raw, idx + 1, '{', '}');
          if (interp) {
            extractFromJsExpression(interp.content, tokens);
            idx = interp.endIndex;
            continue;
          }
        }
        staticBuf += raw[idx];
        idx++;
      }
      for (const tok of tokenizeAttributeValue(staticBuf)) {
        tokens.add(tok);
      }
    } else {
      for (const tok of tokenizeAttributeValue(raw)) {
        tokens.add(tok);
      }
    }
  }

  // 1b. Vue / Angular bound JS expression attributes: :data-sf="sf('grid gap:4', { active })"
  const boundAttrRegex = new RegExp(
    `(?:v-bind:|:|\\[)${escapedAttr}\\]?\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    'g'
  );
  while ((match = boundAttrRegex.exec(content)) !== null) {
    const expr = match[1] ?? match[2] ?? '';
    extractFromJsExpression(expr, tokens);
  }

  // 2. JSX / Svelte balanced curly attribute expressions: data-sf={ ... }
  const attrBracePrefix = new RegExp(`${escapedAttr}\\s*=\\s*\\{`, 'g');
  while ((match = attrBracePrefix.exec(content)) !== null) {
    const openBraceIdx = match.index + match[0].length - 1;
    const slice = readBalancedSlice(content, openBraceIdx, '{', '}');
    if (slice) {
      extractFromJsExpression(slice.content, tokens);
    }
  }

  // 3. Balanced `sf(...)` helper calls anywhere in JS/TS/JSX/Vue/Svelte
  const sfCallPrefix = /\bsf\s*\(/g;
  while ((match = sfCallPrefix.exec(content)) !== null) {
    const openParenIdx = match.index + match[0].length - 1;
    const slice = readBalancedSlice(content, openParenIdx, '(', ')');
    if (slice) {
      extractFromJsExpression(slice.content, tokens);
    }
  }

  // 4. Vanilla DOM `.setAttribute('data-sf', ...)` calls
  const setAttrPrefix = new RegExp(
    `\\.setAttribute\\s*\\(\\s*['"]${escapedAttr}['"]\\s*,`,
    'g'
  );
  while ((match = setAttrPrefix.exec(content)) !== null) {
    const openParenIdx = content.indexOf('(', match.index);
    if (openParenIdx >= 0) {
      const slice = readBalancedSlice(content, openParenIdx, '(', ')');
      if (slice) {
        const commaIdx = slice.content.indexOf(',');
        if (commaIdx >= 0) {
          extractFromJsExpression(slice.content.slice(commaIdx + 1), tokens);
        }
      }
    }
  }

  return tokens;
}
