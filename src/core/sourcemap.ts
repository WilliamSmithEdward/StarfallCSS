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
  sourceFile: string;
  sourceLine: number;
  sourceColumn?: number;
}

export interface SourceMapV3 {
  version: 3;
  file?: string;
  sources: string[];
  names: string[];
  mappings: string;
}

function normalizeSourcePath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

/**
 * Encodes a list of 0-based generated/source coordinate mappings into a standards-compliant
 * Source Map v3 JSON string (VLQ-encoded, deterministic across platforms).
 */
export function buildSourceMapV3(
  points: SourceMappingPoint[],
  options: { file?: string } = {}
): string {
  const sources: string[] = [];
  const sourceIndexMap = new Map<string, number>();

  const getSourceIndex = (rawFile: string): number => {
    const norm = normalizeSourcePath(rawFile);
    const existing = sourceIndexMap.get(norm);
    if (existing !== undefined) return existing;
    const idx = sources.length;
    sources.push(norm);
    sourceIndexMap.set(norm, idx);
    return idx;
  };

  const sorted = [...points].sort(
    (a, b) => a.generatedLine - b.generatedLine || a.generatedColumn - b.generatedColumn
  );

  const lines: string[][] = [];
  let prevSourceIdx = 0;
  let prevSourceLine = 0;
  let prevSourceCol = 0;

  for (const pt of sorted) {
    const genLine = Math.max(0, pt.generatedLine);
    while (lines.length <= genLine) {
      lines.push([]);
    }
    const lineSegs = lines[genLine];
    const prevGenCol = lineSegs.length === 0 ? 0 : -1;

    // Track per-line generated column deltas separately
    void prevGenCol;
    const srcIdx = getSourceIndex(pt.sourceFile);
    const srcLine = Math.max(0, pt.sourceLine);
    const srcCol = Math.max(0, pt.sourceColumn ?? 0);

    // Store raw tuple first, encode per-line cleanly below
    lineSegs.push(`${pt.generatedColumn}:${srcIdx}:${srcLine}:${srcCol}`);
  }

  prevSourceIdx = 0;
  prevSourceLine = 0;
  prevSourceCol = 0;

  const encodedLines = lines.map((lineSegs) => {
    let prevGenCol = 0;
    const segments: string[] = [];
    for (const raw of lineSegs) {
      const [gColStr, sIdxStr, sLineStr, sColStr] = raw.split(':');
      const gCol = Number(gColStr);
      const sIdx = Number(sIdxStr);
      const sLine = Number(sLineStr);
      const sCol = Number(sColStr);

      const seg =
        encodeVlq(gCol - prevGenCol) +
        encodeVlq(sIdx - prevSourceIdx) +
        encodeVlq(sLine - prevSourceLine) +
        encodeVlq(sCol - prevSourceCol);
      segments.push(seg);

      prevGenCol = gCol;
      prevSourceIdx = sIdx;
      prevSourceLine = sLine;
      prevSourceCol = sCol;
    }
    return segments.join(',');
  });

  const payload: SourceMapV3 = {
    version: 3,
    ...(options.file ? { file: normalizeSourcePath(options.file) } : {}),
    sources,
    names: [],
    mappings: encodedLines.join(';'),
  };

  return JSON.stringify(payload);
}

/**
 * Decodes a Source Map v3 VLQ `mappings` string into 1-based line/column entries
 * (useful for testing and verifying source map accuracy).
 */
export function decodeSourceMapV3(mapJson: string): Array<{
  generatedLine: number;
  generatedColumn: number;
  source: string;
  sourceLine: number;
  sourceColumn: number;
}> {
  const parsed = JSON.parse(mapJson) as SourceMapV3;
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
  }> = [];

  let sourceIdx = 0;
  let sourceLine = 0;
  let sourceCol = 0;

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
      if (fields.length >= 4) {
        genCol += fields[0];
        sourceIdx += fields[1];
        sourceLine += fields[2];
        sourceCol += fields[3];
        out.push({
          generatedLine: genLine + 1,
          generatedColumn: genCol,
          source: parsed.sources[sourceIdx] ?? '',
          sourceLine: sourceLine + 1,
          sourceColumn: sourceCol,
        });
      }
    }
  }

  return out;
}
