import type { StarfallDiagnostic } from './types.js';

export interface StarfallBudgetLimits {
  /** Maximum uncompressed CSS size in kilobytes (1024 bytes). */
  maxKb?: number;
  /** Maximum gzipped CSS size in kilobytes (1024 bytes). */
  maxGzipKb?: number;
  /** Maximum total CSS selectors across the compiled output. */
  maxSelectors?: number;
  /** Maximum total CSS style rules across the compiled output. */
  maxRules?: number;
  /** Maximum percentage (`0` to `100`) of total CSS bytes allowed inside `@layer sf.utilities` (`#130`). */
  maxUtilityPct?: number;
  /** Maximum uncompressed size in kilobytes allowed inside `@layer sf.utilities` (`#130`). */
  maxUtilityKb?: number;
}

export interface CssLayerBudgetBreakdown {
  bytes: number;
  kb: number;
  /** Percentage of total uncompressed CSS bytes occupied by this layer (0 to 100). */
  pct: number;
  rules: number;
  selectors: number;
}

export interface StarfallLayerSummary {
  templateAndSlotBytes: number;
  templateAndSlotKb: number;
  templateAndSlotPct: number;
  utilityBytes: number;
  utilityKb: number;
  utilityPct: number;
  /** Ratio of template/slot/variant bytes to utility bytes (`null` when `@layer sf.utilities` is 0 bytes). */
  templateToUtilityRatio: number | null;
}

export interface StarfallBudgetViolation {
  metric: 'maxKb' | 'maxGzipKb' | 'maxSelectors' | 'maxRules' | 'maxUtilityPct' | 'maxUtilityKb';
  actual: number;
  limit: number;
  message: string;
}

export interface StarfallBudgetReport {
  ok: boolean;
  rawBytes: number;
  rawKb: number;
  gzipBytes?: number;
  gzipKb?: number;
  ruleCount: number;
  selectorCount: number;
  declarationCount: number;
  atRuleCount: number;
  maxSelectorsInRule: number;
  layerBreakdown: Record<string, CssLayerBudgetBreakdown>;
  layerSummary: StarfallLayerSummary;
  violations: StarfallBudgetViolation[];
  diagnostics: StarfallDiagnostic[];
}

function measureUtf8Bytes(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length;
  }
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

function roundKb(bytes: number): number {
  return Math.round((bytes / 1024) * 100) / 100;
}

function roundPct(partBytes: number, totalBytes: number): number {
  if (totalBytes <= 0 || partBytes <= 0) return 0;
  return Math.round((partBytes / totalBytes) * 1000) / 10;
}

function countSelectorsInHeader(header: string): number {
  let count = 1;
  let depth = 0;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < header.length; i++) {
    const ch = header[i];
    if (quote) {
      if (ch === '\\') {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(' || ch === '[') {
      depth++;
    } else if (ch === ')' || ch === ']') {
      depth = Math.max(0, depth - 1);
    } else if (ch === ',' && depth === 0) {
      count++;
    }
  }
  return count;
}

function countDeclarationsInBody(body: string): number {
  let count = 0;
  let depth = 0;
  let quote: '"' | "'" | null = null;
  let hasColon = false;
  let hasContent = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasContent = true;
    } else if (ch === '(' || ch === '[') {
      depth++;
      hasContent = true;
    } else if (ch === ')' || ch === ']') {
      depth = Math.max(0, depth - 1);
    } else if (ch === ':' && depth === 0) {
      hasColon = true;
    } else if (ch === ';' && depth === 0) {
      if (hasColon && hasContent) count++;
      hasColon = false;
      hasContent = false;
    } else if (ch.trim().length > 0) {
      hasContent = true;
    }
  }
  if (hasColon && hasContent) count++;
  return count;
}

interface LayerFrame {
  layerName?: string;
  isAtRule: boolean;
  header: string;
  bodyStart: number;
}

/**
 * Computes browser-safe CSS bundle size, `@layer` breakdown, selector/rule complexity metrics,
 * and optional CI budget threshold checks (`starfall audit --budget`, `starfall build --max-gzip-kb`).
 */
export function analyzeCssBudget(
  css: string,
  options: {
    limits?: StarfallBudgetLimits;
    gzipBytes?: number;
    file?: string;
  } = {}
): StarfallBudgetReport {
  const rawBytes = measureUtf8Bytes(css);
  const rawKb = roundKb(rawBytes);
  const gzipBytes = options.gzipBytes;
  const gzipKb = gzipBytes !== undefined ? roundKb(gzipBytes) : undefined;

  let ruleCount = 0;
  let selectorCount = 0;
  let declarationCount = 0;
  let atRuleCount = 0;
  let maxSelectorsInRule = 0;

  const layerMap = new Map<string, { bytes: number; rules: number; selectors: number }>();
  const touchLayer = (name: string) => {
    let entry = layerMap.get(name);
    if (!entry) {
      entry = { bytes: 0, rules: 0, selectors: 0 };
      layerMap.set(name, entry);
    }
    return entry;
  };

  const stack: LayerFrame[] = [];
  let quote: '"' | "'" | null = null;
  let inComment = false;
  let headerStart = 0;

  const activeLayerName = (): string => {
    for (let s = stack.length - 1; s >= 0; s--) {
      if (stack[s].layerName) return stack[s].layerName!;
    }
    return 'unlayered';
  };

  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (inComment) {
      if (ch === '*' && css[i + 1] === '/') {
        inComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      inComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (ch === ';' && stack.length === 0) {
      const stmt = css.slice(headerStart, i).trim();
      if (stmt.startsWith('@')) atRuleCount++;
      headerStart = i + 1;
      continue;
    }

    if (ch === '{') {
      const header = css.slice(headerStart, i).trim();
      const isAtRule = header.startsWith('@');
      let layerName: string | undefined;
      if (isAtRule) {
        atRuleCount++;
        if (header.startsWith('@layer ')) {
          layerName = header.slice('@layer '.length).trim();
        }
      }
      stack.push({ layerName, isAtRule, header, bodyStart: i + 1 });
      headerStart = i + 1;
      continue;
    }

    if (ch === '}') {
      const frame = stack.pop();
      if (frame) {
        if (frame.layerName) {
          const entry = touchLayer(frame.layerName);
          entry.bytes += measureUtf8Bytes(css.slice(frame.bodyStart, i));
        } else if (!frame.isAtRule && frame.header) {
          const bodySlice = css.slice(frame.bodyStart, i);
          // Skip frames that contained nested blocks (like `@keyframes` wrapper handled via isAtRule)
          if (!bodySlice.includes('{')) {
            const selCount = countSelectorsInHeader(frame.header);
            ruleCount++;
            selectorCount += selCount;
            if (selCount > maxSelectorsInRule) maxSelectorsInRule = selCount;
            declarationCount += countDeclarationsInBody(bodySlice);

            const layer = activeLayerName();
            const entry = touchLayer(layer);
            entry.rules++;
            entry.selectors += selCount;
            if (layer === 'unlayered') {
              entry.bytes += measureUtf8Bytes(frame.header) + measureUtf8Bytes(bodySlice) + 2;
            }
          }
        }
      }
      headerStart = i + 1;
    }
  }

  const layerBreakdownMap = new Map<string, CssLayerBudgetBreakdown>();
  for (const [name, data] of layerMap) {
    layerBreakdownMap.set(name, {
      bytes: data.bytes,
      kb: roundKb(data.bytes),
      pct: roundPct(data.bytes, rawBytes),
      rules: data.rules,
      selectors: data.selectors,
    });
  }
  const layerBreakdown: Record<string, CssLayerBudgetBreakdown> =
    Object.fromEntries(layerBreakdownMap);

  const templateAndSlotBytes =
    (layerMap.get('sf.templates')?.bytes ?? 0) +
    (layerMap.get('sf.slots')?.bytes ?? 0) +
    (layerMap.get('sf.variants')?.bytes ?? 0);
  const utilityBytes = layerMap.get('sf.utilities')?.bytes ?? 0;
  const utilityKb = roundKb(utilityBytes);
  const utilityPct = roundPct(utilityBytes, rawBytes);
  const layerSummary: StarfallLayerSummary = {
    templateAndSlotBytes,
    templateAndSlotKb: roundKb(templateAndSlotBytes),
    templateAndSlotPct: roundPct(templateAndSlotBytes, rawBytes),
    utilityBytes,
    utilityKb,
    utilityPct,
    templateToUtilityRatio:
      utilityBytes > 0 ? Math.round((templateAndSlotBytes / utilityBytes) * 100) / 100 : null,
  };

  const violations: StarfallBudgetViolation[] = [];
  const diagnostics: StarfallDiagnostic[] = [];
  const limits = options.limits;

  const pushViolation = (
    metric: StarfallBudgetViolation['metric'],
    actual: number,
    limit: number,
    unit: string
  ) => {
    const message = `CSS budget exceeded for ${metric}: ${actual}${unit} > ${limit}${unit}.`;
    violations.push({ metric, actual, limit, message });
    diagnostics.push({
      level: 'error',
      code: 'SF_BUDGET_EXCEEDED',
      file: options.file,
      token: metric,
      message,
    });
  };

  if (limits?.maxKb !== undefined && rawKb > limits.maxKb) {
    pushViolation('maxKb', rawKb, limits.maxKb, ' KB');
  }
  if (limits?.maxGzipKb !== undefined && gzipKb !== undefined && gzipKb > limits.maxGzipKb) {
    pushViolation('maxGzipKb', gzipKb, limits.maxGzipKb, ' KB');
  }
  if (limits?.maxSelectors !== undefined && selectorCount > limits.maxSelectors) {
    pushViolation('maxSelectors', selectorCount, limits.maxSelectors, ' selectors');
  }
  if (limits?.maxRules !== undefined && ruleCount > limits.maxRules) {
    pushViolation('maxRules', ruleCount, limits.maxRules, ' rules');
  }
  if (limits?.maxUtilityPct !== undefined && utilityPct > limits.maxUtilityPct) {
    pushViolation('maxUtilityPct', utilityPct, limits.maxUtilityPct, '%');
  }
  if (limits?.maxUtilityKb !== undefined && utilityKb > limits.maxUtilityKb) {
    pushViolation('maxUtilityKb', utilityKb, limits.maxUtilityKb, ' KB');
  }

  return {
    ok: violations.length === 0,
    rawBytes,
    rawKb,
    ...(gzipBytes !== undefined ? { gzipBytes, gzipKb } : {}),
    ruleCount,
    selectorCount,
    declarationCount,
    atRuleCount,
    maxSelectorsInRule,
    layerBreakdown,
    layerSummary,
    violations,
    diagnostics,
  };
}
