import { compileStarfallAst } from '../compiler.js';
import { extractTokensFromContent } from '../extractor.js';
import { parseStarfall } from '../parser.js';
import { generateTypesFromAst, inspectStarfallSchema } from '../typegen.js';
import type { StarfallAST } from '../types.js';

/* ============================================================================
 * 4. Token-Budgeted Agent Context Generator (`starfall context`, #116.4)
 * ============================================================================ */

export interface StarfallContextResult {
  markdown: string;
  templateCount: number;
  macroCount: number;
  tokenCount: number;
  scopedFiles: string[];
  estimatedCharsSavedVsSchema: number;
}

/**
 * Generates a compact, token-efficient Markdown/DSL summary for AI coding agents
 * (`starfall context [--files ...]`, `#116.4`) containing active lint rules, `@theme` tokens,
 * `@macro` signatures, and either project-wide or file-scoped `@template` contracts.
 */
export function generateCompactAgentContext(
  ast: StarfallAST,
  options: {
    attribute?: string;
    includeStdlib?: boolean;
    scopedFiles?: ReadonlyArray<{ file: string; content: string }>;
    lintConfig?: Record<string, unknown>;
    rawSchemaSource?: string;
  } = {}
): StarfallContextResult {
  const attribute = options.attribute ?? 'data-sf';
  const typegen = generateTypesFromAst(ast, { attribute, augmentJsx: false });
  const allEntries = options.includeStdlib
    ? typegen.schema
    : typegen.schema.filter((e) => !e.isStdlib);

  let selectedTemplates = allEntries;
  const scopedFileNames = (options.scopedFiles ?? []).map((f) => f.file);

  if (options.scopedFiles && options.scopedFiles.length > 0) {
    const usedInScope = new Set<string>();
    for (const f of options.scopedFiles) {
      for (const tok of extractTokensFromContent(f.content, attribute)) {
        const base = tok.includes('(') ? tok.slice(0, tok.indexOf('(')) : tok;
        usedInScope.add(base);
      }
    }
    // Expand to include parent/extends and `@contains` companion templates
    let grew = true;
    while (grew) {
      grew = false;
      for (const entry of allEntries) {
        if (!usedInScope.has(entry.name)) continue;
        if (entry.extends && !usedInScope.has(entry.extends)) {
          usedInScope.add(entry.extends);
          grew = true;
        }
        for (const ch of entry.contains ?? []) {
          const clean = ch.replace(/^@/, '');
          if (!usedInScope.has(clean)) {
            usedInScope.add(clean);
            grew = true;
          }
        }
      }
    }
    const filtered = allEntries.filter((e) => usedInScope.has(e.name));
    if (filtered.length > 0) {
      selectedTemplates = filtered;
    }
  }

  const lines: string[] = [
    `# StarfallCSS Project Context (${selectedTemplates.length} template(s), ${Object.keys(ast.macros).length} macro(s))`,
  ];
  if (scopedFileNames.length > 0) {
    lines.push(`Scope: ${scopedFileNames.join(', ')}`);
  }

  // Active lint rules
  if (options.lintConfig) {
    const activeRules = Object.entries(options.lintConfig)
      .filter(
        ([, v]) =>
          Boolean(v) && (typeof v !== 'object' || (v as { enabled?: boolean }).enabled !== false)
      )
      .map(([k]) => k);
    if (activeRules.length > 0) {
      lines.push(`\n## Active Lint Rules\n${activeRules.join(', ')}`);
    }
  }

  // Custom @theme tokens grouped by prefix
  const customTokens = new Map<string, string>();
  for (const blk of ast.themes) {
    for (const [k, v] of Object.entries(blk.tokens)) {
      if (!customTokens.has(k)) customTokens.set(k, v);
    }
  }
  if (customTokens.size > 0) {
    const byGroup = new Map<string, string[]>();
    for (const key of [...customTokens.keys()].sort((a, b) => a.localeCompare(b))) {
      const dot = key.indexOf('.');
      const grp = dot > 0 ? key.slice(0, dot) : 'misc';
      const list = byGroup.get(grp) ?? [];
      list.push(`$${key}`);
      byGroup.set(grp, list);
    }
    lines.push('\n## @theme Tokens');
    for (const [grp, toks] of byGroup) {
      lines.push(`- **${grp}:** ${toks.join(', ')}`);
    }
  }

  // Macros
  const macroList = Object.values(ast.macros).sort((a, b) => a.name.localeCompare(b.name));
  if (macroList.length > 0) {
    lines.push('\n## @macro Primitives');
    for (const m of macroList) {
      const sig = m.params
        .map((p) => (p.defaultValue ? `$${p.name}: ${p.defaultValue}` : `$${p.name}`))
        .join(', ');
      lines.push(`- \`@include ${m.name}(${sig});\``);
    }
  }

  // Interfaces
  const interfaceList = Object.values(ast.interfaces ?? {}).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  if (interfaceList.length > 0) {
    lines.push('\n## @interface Contracts');
    for (const iface of interfaceList) {
      const parts: string[] = [];
      if (iface.extends && iface.extends.length > 0) {
        parts.push(`extends ${iface.extends.join(', ')}`);
      }
      const reqSlots = iface.members
        .filter((m) => m.kind === 'slot')
        .map((m) => `${m.name.startsWith('@') ? m.name : `@${m.name}`}${m.optional ? '?' : ''}`);
      const reqVariants = iface.members.filter((m) => m.kind === 'variant').map((m) => m.name);
      const reqStates = iface.members.filter((m) => m.kind === 'state').map((m) => m.name);
      const reqBlocks = iface.members.filter((m) => m.kind === 'block').map((m) => m.name);
      if (reqSlots.length > 0) parts.push(`slots:[${reqSlots.join(',')}]`);
      if (reqVariants.length > 0) parts.push(`variants:[${reqVariants.join(',')}]`);
      if (reqStates.length > 0) parts.push(`states:[${reqStates.join(',')}]`);
      if (reqBlocks.length > 0) parts.push(`blocks:[${reqBlocks.join(',')}]`);
      lines.push(`- \`${iface.name}\`${parts.length > 0 ? ` (${parts.join(' | ')})` : ''}`);
    }
  }

  // Templates (1 dense line per template)
  if (selectedTemplates.length > 0) {
    lines.push('\n## @template Catalog');
    for (const tpl of [...selectedTemplates].sort((a, b) => a.name.localeCompare(b.name))) {
      const parts: string[] = [];
      if (tpl.isAbstract) parts.push('abstract');
      if (tpl.extends) parts.push(`extends ${tpl.extends}`);
      if (tpl.implements && tpl.implements.length > 0) {
        parts.push(`implements ${tpl.implements.join(', ')}`);
      }
      if (tpl.variants.length > 0) parts.push(`variants:[${tpl.variants.join(',')}]`);
      if (tpl.slots.length > 0) parts.push(`slots:[${tpl.slots.join(',')}]`);
      if (tpl.requiredSlots && tpl.requiredSlots.length > 0) {
        parts.push(`req:[${tpl.requiredSlots.join(',')}]`);
      }
      if (tpl.contains && tpl.contains.length > 0) {
        parts.push(`contains:[${tpl.contains.join(',')}]`);
      }
      if (tpl.blocks.length > 0) parts.push(`blocks:[${tpl.blocks.join(',')}]`);
      lines.push(`- \`${tpl.name}\`${parts.length > 0 ? ` (${parts.join(' | ')})` : ''}`);
    }
  }

  const markdown = `${lines.join('\n')}\n`;
  let estimatedCharsSavedVsSchema = 0;
  if (options.rawSchemaSource !== undefined) {
    const rawJsonLen = JSON.stringify(
      inspectStarfallSchema(options.rawSchemaSource, { includeStdlib: options.includeStdlib }),
      null,
      2
    ).length;
    estimatedCharsSavedVsSchema = Math.max(0, rawJsonLen - markdown.length);
  }

  // Keep compiler import live for tree-shaking completeness
  void compileStarfallAst;
  void parseStarfall;

  return {
    markdown,
    templateCount: selectedTemplates.length,
    macroCount: macroList.length,
    tokenCount: customTokens.size,
    scopedFiles: scopedFileNames,
    estimatedCharsSavedVsSchema,
  };
}
