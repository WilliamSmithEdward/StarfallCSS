import { matchesAllowFilePattern } from '../linter/shared.js';
import type { StarfallAST, StarfallDiagnostic } from '../types.js';
import {
  collectAllRuleRecords,
  extractMacroDecls,
  normalizeDeclProp,
  normalizeDeclVal,
  type DuplicateBlockGroup,
  type DuplicateBlockOccurrence,
  type MacroMatchFinding,
  type StarfallDryAuditResult,
  type StarfallDuplicatesRule,
} from './records.js';

/**
 * Active DRY auditor (`#109`): detects rules whose declarations duplicate an existing
 * `@macro` body (suggesting `@include <macro>;`) and groups rules sharing `>= minDeclarations`
 * identical normalized declarations across `.sf.css` modules.
 */
export function auditStarfallDuplicates(
  ast: StarfallAST,
  options: StarfallDuplicatesRule = {}
): StarfallDryAuditResult {
  const minDeclarations = Math.max(2, options.minDeclarations ?? 3);
  const checkMacroMatches = options.checkMacroMatches !== false;
  const allowFiles = options.allowFiles ?? [];

  const allRecords = collectAllRuleRecords(ast).filter(
    (rec) => !rec.file || !matchesAllowFilePattern(rec.file, allowFiles)
  );

  const macroMatches: MacroMatchFinding[] = [];
  const diagnostics: StarfallDiagnostic[] = [];

  // 1. Macro-match detection
  if (checkMacroMatches) {
    const candidateMacros: Array<{ name: string; decls: Map<string, string> }> = [];
    for (const macro of Object.values(ast.macros)) {
      const hasRequiredParams = macro.params.some((p) => p.defaultValue === '');
      if (hasRequiredParams) continue;
      const decls = extractMacroDecls(macro, ast);
      if (decls.size >= 2) {
        candidateMacros.push({ name: macro.name, decls });
      }
    }
    // Prefer larger macros first so specific matches take priority over tiny subsets
    candidateMacros.sort((a, b) => b.decls.size - a.decls.size);

    for (const rec of allRecords) {
      if (rec.directDecls.size < 2) continue;
      for (const macro of candidateMacros) {
        if (rec.includedMacros.has(macro.name)) continue;
        let allMatched = true;
        const matchedEntries: Array<{ property: string; value: string }> = [];
        for (const [prop, val] of macro.decls) {
          if (rec.directDecls.get(prop) !== val) {
            allMatched = false;
            break;
          }
          matchedEntries.push({ property: prop, value: val });
        }
        if (allMatched) {
          const exactMatch = rec.directDecls.size === macro.decls.size;
          const suggestion = `@include ${macro.name};`;
          macroMatches.push({
            macroName: macro.name,
            selector: rec.selector,
            file: rec.file,
            line: rec.line,
            matchedDeclarations: matchedEntries,
            exactMatch,
            suggestion,
          });
          diagnostics.push({
            level: 'warning',
            code: 'SF_MACRO_MATCH',
            token: macro.name,
            suggestion,
            file: rec.file,
            line: rec.line,
            message: `Rule "${rec.selector}" duplicates all ${macro.decls.size} declarations of @macro "${macro.name}". Replace with "${suggestion}".`,
          });
          break;
        }
      }
    }
  }

  // 2. Duplicate declaration-block detection
  const groupsMap = new Map<
    string,
    {
      declarations: Array<{ property: string; value: string }>;
      occurrences: DuplicateBlockOccurrence[];
    }
  >();

  for (const rec of allRecords) {
    if (rec.directDecls.size < minDeclarations) continue;
    const sortedEntries = [...rec.directDecls.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([property, value]) => ({ property, value }));
    const signature = sortedEntries.map((e) => `${e.property}:${e.value}`).join(';');
    const existing = groupsMap.get(signature);
    const occ: DuplicateBlockOccurrence = {
      selector: rec.selector,
      file: rec.file,
      line: rec.line,
    };
    if (existing) {
      existing.occurrences.push(occ);
    } else {
      groupsMap.set(signature, { declarations: sortedEntries, occurrences: [occ] });
    }
  }

  const duplicateBlocks: DuplicateBlockGroup[] = [];
  for (const group of groupsMap.values()) {
    if (group.occurrences.length < 2) continue;
    duplicateBlocks.push(group);
    const first = group.occurrences[0];
    for (let i = 1; i < group.occurrences.length; i++) {
      const dup = group.occurrences[i];
      const firstLoc = first.file
        ? `${first.file}${first.line ? `:${first.line}` : ''}`
        : first.selector;
      diagnostics.push({
        level: 'warning',
        code: 'SF_DUPLICATE_BLOCK',
        token: dup.selector,
        file: dup.file,
        line: dup.line,
        message: `Rule "${dup.selector}" duplicates ${group.declarations.length} declarations identical to "${first.selector}" (${firstLoc}). Extract a shared @macro or @template.`,
      });
    }
  }

  return { macroMatches, duplicateBlocks, diagnostics };
}

/**
 * Safely replaces matched declaration lines inside a `.sf.css` file with `@include <macro>;`
 * for `starfall audit --duplicates --fix`.
 */
export function applyMacroMatchFixes(
  source: string,
  matches: readonly MacroMatchFinding[]
): { output: string; replacedCount: number } {
  if (matches.length === 0) return { output: source, replacedCount: 0 };
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let replacedCount = 0;

  // Apply bottom-up by line number so line offsets remain valid
  const sorted = [...matches]
    .filter((m) => m.line !== undefined && m.line > 0)
    .sort((a, b) => (b.line ?? 0) - (a.line ?? 0));

  for (const m of sorted) {
    const startIdx = (m.line ?? 1) - 1;
    if (startIdx < 0 || startIdx >= lines.length) continue;

    // Locate the rule's opening `{` and closing `}`
    let openLine = startIdx;
    while (openLine < lines.length && !lines[openLine].includes('{')) openLine++;
    if (openLine >= lines.length) continue;

    let depth = 0;
    let closeLine = openLine;
    for (let i = openLine; i < lines.length; i++) {
      for (const ch of lines[i]) {
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
      }
      if (depth <= 0) {
        closeLine = i;
        break;
      }
    }
    if (closeLine <= openLine) continue;

    const targetMap = new Map(m.matchedDeclarations.map((d) => [d.property, d.value]));
    const matchedLineIndices: number[] = [];
    let declIndent = '  ';

    for (let i = openLine + 1; i < closeLine; i++) {
      const lineText = lines[i];
      const trimmed = lineText.trim();
      if (!trimmed || trimmed.startsWith('//') || trimmed.includes('{') || trimmed.includes('}')) {
        continue;
      }
      const colon = trimmed.indexOf(':');
      if (colon <= 0) continue;
      const prop = normalizeDeclProp(trimmed.slice(0, colon));
      const val = normalizeDeclVal(trimmed.slice(colon + 1));
      if (targetMap.get(prop) === val) {
        if (matchedLineIndices.length === 0) {
          const lead = /^(\s*)/.exec(lineText)?.[1];
          if (lead) declIndent = lead;
        }
        matchedLineIndices.push(i);
      }
    }

    if (matchedLineIndices.length === targetMap.size) {
      const firstMatched = matchedLineIndices[0];
      const matchedSet = new Set(matchedLineIndices);
      const rebuilt: string[] = [];
      for (let i = openLine + 1; i < closeLine; i++) {
        if (i === firstMatched) {
          rebuilt.push(`${declIndent}@include ${m.macroName};`);
        } else if (!matchedSet.has(i)) {
          rebuilt.push(lines[i]);
        }
      }
      lines.splice(openLine + 1, closeLine - openLine - 1, ...rebuilt);
      replacedCount++;
    }
  }

  return {
    output: replacedCount > 0 ? lines.join(eol) : source,
    replacedCount,
  };
}
