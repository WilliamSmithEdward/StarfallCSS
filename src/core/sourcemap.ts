const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeVlq(value: number): string {
  let vlq = value < 0 ? (-value << 1) + 1 : value << 1;
  let encoded = '';
  do {
    let digit = vlq & 31;
    vlq >>>= 5;
    if (vlq > 0) {
      digit |= 32;
    }
    encoded += BASE64_CHARS[digit];
  } while (vlq > 0);
  return encoded;
}

export interface SourceMappingPoint {
  generatedLine: number;
  generatedColumn: number;
  sourceFile?: string;
  sourceLine?: number;
  sourceColumn?: number;
  /** Optional original symbol/token identifier recorded in Source Map v3 `names`. */
  name?: string;
  /** When true, emits a 1-field unmapped boundary segment to reset DevTools mapping after a block/declaration. */
  unmapped?: boolean;
}

export interface SourceMapV3 {
  version: 3;
  file?: string;
  sources: string[];
  sourcesContent?: (string | null)[];
  names: string[];
  mappings: string;
}

function normalizeSourcePath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

function lookupSourceContent(
  sourcePath: string,
  sourcesContent?: Record<string, string>
): string | null {
  if (!sourcesContent) return null;
  if (Object.hasOwn(sourcesContent, sourcePath)) return sourcesContent[sourcePath];
  const norm = normalizeSourcePath(sourcePath);
  for (const [key, val] of Object.entries(sourcesContent)) {
    const normKey = normalizeSourcePath(key);
    if (normKey === norm || normKey.endsWith(`/${norm}`) || norm.endsWith(`/${normKey}`)) {
      return val;
    }
  }
  return null;
}

/**
 * Encodes a list of 0-based generated/source coordinate mappings into a standards-compliant
 * Source Map v3 JSON string (VLQ-encoded, deterministic across platforms, supporting
 * per-declaration columns, boundary reset segments, `names`, and `sourcesContent`).
 */
export function buildSourceMapV3(
  points: SourceMappingPoint[],
  options: {
    file?: string;
    sourcesContent?: Record<string, string>;
    includeContent?: boolean;
  } = {}
): string {
  const sources: string[] = [];
  const sourceIndexMap = new Map<string, number>();
  const names: string[] = [];
  const nameIndexMap = new Map<string, number>();

  const getSourceIndex = (rawFile: string): number => {
    const norm = normalizeSourcePath(rawFile);
    const existing = sourceIndexMap.get(norm);
    if (existing !== undefined) return existing;
    const idx = sources.length;
    sources.push(norm);
    sourceIndexMap.set(norm, idx);
    return idx;
  };

  const getNameIndex = (name: string): number => {
    const existing = nameIndexMap.get(name);
    if (existing !== undefined) return existing;
    const idx = names.length;
    names.push(name);
    nameIndexMap.set(name, idx);
    return idx;
  };

  const sorted = [...points].sort(
    (a, b) => a.generatedLine - b.generatedLine || a.generatedColumn - b.generatedColumn
  );

  interface NormalizedSegment {
    gCol: number;
    unmapped: boolean;
    sIdx: number;
    sLine: number;
    sCol: number;
    nIdx: number;
  }

  const lines: NormalizedSegment[][] = [];

  for (const pt of sorted) {
    const genLine = Math.max(0, pt.generatedLine);
    while (lines.length <= genLine) {
      lines.push([]);
    }
    const gCol = Math.max(0, pt.generatedColumn);
    const lineSegs = lines[genLine];

    // Deduplicate identical generated column on the same line (prefer mapped over unmapped)
    const last = lineSegs[lineSegs.length - 1];
    if (last && last.gCol === gCol) {
      if (pt.unmapped && !last.unmapped) continue;
      lineSegs.pop();
    }

    if (pt.unmapped || !pt.sourceFile || pt.sourceLine === undefined) {
      lineSegs.push({ gCol, unmapped: true, sIdx: -1, sLine: 0, sCol: 0, nIdx: -1 });
      continue;
    }

    const sIdx = getSourceIndex(pt.sourceFile);
    const sLine = Math.max(0, pt.sourceLine);
    const sCol = Math.max(0, pt.sourceColumn ?? 0);
    const nIdx = pt.name ? getNameIndex(pt.name) : -1;
    lineSegs.push({ gCol, unmapped: false, sIdx, sLine, sCol, nIdx });
  }

  let prevSourceIdx = 0;
  let prevSourceLine = 0;
  let prevSourceCol = 0;
  let prevNameIdx = 0;

  const encodedLines = lines.map((lineSegs) => {
    let prevGenCol = 0;
    const segments: string[] = [];
    for (const seg of lineSegs) {
      if (seg.unmapped) {
        segments.push(encodeVlq(seg.gCol - prevGenCol));
        prevGenCol = seg.gCol;
        continue;
      }

      let encoded =
        encodeVlq(seg.gCol - prevGenCol) +
        encodeVlq(seg.sIdx - prevSourceIdx) +
        encodeVlq(seg.sLine - prevSourceLine) +
        encodeVlq(seg.sCol - prevSourceCol);

      prevGenCol = seg.gCol;
      prevSourceIdx = seg.sIdx;
      prevSourceLine = seg.sLine;
      prevSourceCol = seg.sCol;

      if (seg.nIdx >= 0) {
        encoded += encodeVlq(seg.nIdx - prevNameIdx);
        prevNameIdx = seg.nIdx;
      }
      segments.push(encoded);
    }
    return segments.join(',');
  });

  const includeContent = options.includeContent !== false && Boolean(options.sourcesContent);
  const sourcesContent = includeContent
    ? sources.map((src) => lookupSourceContent(src, options.sourcesContent))
    : undefined;
  const hasAnyContent = Boolean(sourcesContent && sourcesContent.some((c) => c !== null));

  const payload: SourceMapV3 = {
    version: 3,
    ...(options.file ? { file: normalizeSourcePath(options.file) } : {}),
    sources,
    ...(hasAnyContent && sourcesContent ? { sourcesContent } : {}),
    names,
    mappings: encodedLines.join(';'),
  };

  return JSON.stringify(payload);
}

/**
 * Encodes a Source Map v3 JSON payload as a standard inline CSS data-URI comment.
 */
export function encodeInlineSourceMapComment(mapJson: string): string {
  let b64: string;
  if (typeof Buffer !== 'undefined') {
    b64 = Buffer.from(mapJson, 'utf8').toString('base64');
  } else {
    const bytes = new TextEncoder().encode(mapJson);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    b64 = btoa(bin);
  }
  return `/*# sourceMappingURL=data:application/json;charset=utf-8;base64,${b64} */`;
}

/**
 * Decodes a Source Map v3 VLQ `mappings` string into 1-based line/column entries
 * (useful for testing and verifying source map accuracy).
 */
export function decodeSourceMapV3(mapJson: string | SourceMapV3): Array<{
  generatedLine: number;
  generatedColumn: number;
  source: string;
  sourceLine: number;
  sourceColumn: number;
  name?: string;
}> {
  const parsed = typeof mapJson === 'string' ? (JSON.parse(mapJson) as SourceMapV3) : mapJson;
  const charToVal = new Map<string, number>();
  for (let i = 0; i < BASE64_CHARS.length; i++) {
    charToVal.set(BASE64_CHARS[i], i);
  }

  const out: Array<{
    generatedLine: number;
    generatedColumn: number;
    source: string;
    sourceLine: number;
    sourceColumn: number;
    name?: string;
  }> = [];

  let sourceIdx = 0;
  let sourceLine = 0;
  let sourceCol = 0;
  let nameIdx = 0;

  const lines = parsed.mappings.split(';');
  for (let genLine = 0; genLine < lines.length; genLine++) {
    const line = lines[genLine];
    if (!line) continue;
    let genCol = 0;
    for (const seg of line.split(',')) {
      if (!seg) continue;
      const fields: number[] = [];
      let pos = 0;
      while (pos < seg.length) {
        let result = 0;
        let shift = 0;
        let continuation = true;
        while (continuation && pos < seg.length) {
          const digit = charToVal.get(seg[pos++]) ?? 0;
          continuation = (digit & 32) !== 0;
          result += (digit & 31) << shift;
          shift += 5;
        }
        const neg = (result & 1) === 1;
        const val = result >>> 1;
        fields.push(neg ? -val : val);
      }
      if (fields.length === 1) {
        genCol += fields[0];
        continue;
      }
      if (fields.length >= 4) {
        genCol += fields[0];
        sourceIdx += fields[1];
        sourceLine += fields[2];
        sourceCol += fields[3];
        let name: string | undefined;
        if (fields.length >= 5) {
          nameIdx += fields[4];
          name = parsed.names?.[nameIdx];
        }
        out.push({
          generatedLine: genLine + 1,
          generatedColumn: genCol,
          source: parsed.sources[sourceIdx] ?? '',
          sourceLine: sourceLine + 1,
          sourceColumn: sourceCol,
          ...(name !== undefined ? { name } : {}),
        });
      }
    }
  }

  return out;
}
