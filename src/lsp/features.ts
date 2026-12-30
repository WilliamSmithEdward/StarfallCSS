import { expandGroupedTokens, tokenizeAttributeValue } from '../core/extractor.js';
import { formatStarfall } from '../core/formatter.js';
import { SYSTEM_COLOR_TOKENS, tokenToCssVarName } from '../core/theme.js';
import {
  explainStarfall,
  inspectStarfallCapabilities,
  type TemplateSchemaEntry,
} from '../core/typegen.js';
import { KNOWN_UTILITY_EXAMPLES, resolveUtilityToken } from '../core/utilities.js';
import { isStarfallTemplateFile } from '../integrations/fs-scan.js';
import type { LspServerContext, SymbolLocation } from './indexer.js';
import {
  extractWordAtPosition,
  findDataSfAttributeAtPosition,
  fsPathToUri,
  LSP_DIRECTIVES,
  type LspCompletionItem,
  type LspHover,
  type LspLocation,
  type LspPosition,
  type LspRange,
  type LspTextEdit,
} from './protocol.js';

export function computeLspCompletions(
  ctx: LspServerContext,
  uri: string,
  pos: LspPosition
): LspCompletionItem[] {
  const doc = ctx.documents.get(uri);
  if (!doc) return [];

  const index = ctx.buildWorkspaceIndex();
  const items: LspCompletionItem[] = [];
  const seen = new Set<string>();
  const addItem = (item: LspCompletionItem) => {
    if (!seen.has(item.label)) {
      seen.add(item.label);
      items.push(item);
    }
  };

  if (isStarfallTemplateFile(doc.filePath)) {
    const lines = doc.text.replace(/\r\n?/g, '\n').split('\n');
    const linePrefix = (lines[pos.line] ?? '').slice(0, pos.character);

    if (
      /\bimplements\s+[a-zA-Z0-9_,\s-]*$/.test(linePrefix) ||
      (/^\s*@interface\b/.test(linePrefix) && /\bextends\s+[a-zA-Z0-9_,\s-]*$/.test(linePrefix))
    ) {
      for (const iface of Object.values(index.ast.interfaces ?? {})) {
        addItem({
          label: iface.name,
          kind: 8, // Interface
          detail:
            iface.extends && iface.extends.length > 0
              ? `@interface extends ${iface.extends.join(', ')}`
              : '@interface contract',
        });
      }
      return items;
    }

    if (
      /@(?:use|contains)\s+(?:required\s+)?[a-zA-Z0-9_@,\s-]*$/.test(linePrefix) ||
      /\bextends\s+[a-zA-Z0-9_-]*$/.test(linePrefix)
    ) {
      for (const entry of index.typegen.schema) {
        addItem({
          label: entry.name,
          kind: 7, // Class
          detail: entry.isAbstract
            ? `@abstract template${entry.extends ? ` extends ${entry.extends}` : ''}`
            : entry.extends
              ? `@template extends ${entry.extends}`
              : '@template',
        });
      }
      return items;
    }

    if (/@include\s+[a-zA-Z0-9_-]*$/.test(linePrefix)) {
      for (const m of Object.values(index.ast.macros)) {
        const sig = m.params
          .map((p) => (p.defaultValue ? `$${p.name}: ${p.defaultValue}` : `$${p.name}`))
          .join(', ');
        addItem({
          label: m.name,
          kind: 3, // Function
          detail: `@macro ${m.name}(${sig})`,
        });
      }
      return items;
    }

    if (/\$(?:[a-zA-Z0-9_.-]*)$/.test(linePrefix)) {
      for (const [key, val] of Object.entries(index.palettes.light)) {
        const darkVal = index.palettes.dark[key];
        addItem({
          label: `$${key}`,
          kind: 16, // Color / Variable
          detail: darkVal && darkVal !== val ? `light: ${val} | dark: ${darkVal}` : val,
        });
      }
      for (const [key, kw] of Object.entries(SYSTEM_COLOR_TOKENS)) {
        addItem({
          label: `$${key}`,
          kind: 16,
          detail: `CSS system color (${kw})`,
        });
      }
      return items;
    }

    if (/var\(\s*--sf-[a-zA-Z0-9_-]*$/.test(linePrefix)) {
      for (const [cssVar, key] of index.cssVarToToken) {
        addItem({
          label: cssVar,
          kind: 6, // Variable
          detail: index.palettes.light[key] ?? '',
        });
      }
      return items;
    }

    if (/@apply\s+/.test(linePrefix)) {
      for (const util of KNOWN_UTILITY_EXAMPLES) {
        addItem({ label: util, kind: 12, detail: 'Starfall utility' });
      }
      return items;
    }

    if (/(?:^|\s)@[a-zA-Z-]*$/.test(linePrefix)) {
      for (const d of LSP_DIRECTIVES) {
        addItem({ label: d.label, kind: 14, detail: d.detail });
      }
      return items;
    }

    for (const d of LSP_DIRECTIVES) {
      addItem({ label: d.label, kind: 14, detail: d.detail });
    }
    return items;
  }

  // Inside HTML/TS/JS/JSX/TSX/Twig/PHP `data-sf="..."` or `data-sf-slot="..."`
  const attrCtx = findDataSfAttributeAtPosition(doc.text, pos, ctx.getAttribute());
  if (!attrCtx) return [];

  if (attrCtx.isSlotAttr) {
    for (const entry of index.typegen.schema) {
      for (const sl of entry.slots) {
        const cleanSlot = sl.startsWith('@') ? sl.slice(1) : sl;
        addItem({ label: cleanSlot, kind: 5, detail: `@slot ${sl} (${entry.name})` });
        addItem({ label: sl, kind: 5, detail: `@slot ${sl} (${entry.name})` });
      }
    }
    return items;
  }

  const existingTokens = tokenizeAttributeValue(attrCtx.attrValue).flatMap(expandGroupedTokens);
  const activeEntries: TemplateSchemaEntry[] = [];
  for (const tok of existingTokens) {
    const base = tok.includes('(') ? tok.slice(0, tok.indexOf('(')) : tok;
    const entry = index.templateEntryMap.get(base);
    if (entry) activeEntries.push(entry);
  }

  // Active template's variants, slots, and states first
  for (const entry of activeEntries) {
    for (const v of entry.variants) {
      addItem({ label: v, kind: 20, detail: `@variant on ${entry.name}` });
    }
    for (const sl of entry.slots) {
      addItem({ label: sl, kind: 5, detail: `@slot on ${entry.name}` });
    }
    for (const st of entry.states ?? []) {
      addItem({ label: `${st}:`, kind: 14, detail: `@state modifier on ${entry.name}` });
    }
  }

  for (const entry of index.typegen.schema) {
    if (entry.isAbstract) continue;
    addItem({
      label: entry.name,
      kind: 7,
      detail: entry.extends ? `@template extends ${entry.extends}` : '@template',
    });
    for (const sl of entry.slots) {
      addItem({ label: sl, kind: 5, detail: `@slot (${entry.name})` });
    }
  }

  const caps = inspectStarfallCapabilities();
  for (const st of caps.states) {
    addItem({ label: `${st}:`, kind: 14, detail: 'Starfall state modifier' });
  }
  for (const mod of ['rtl:', 'ltr:', 'forced-colors:', 'contrast-more:', 'motion-reduce:']) {
    addItem({ label: mod, kind: 14, detail: 'Starfall accessibility/direction modifier' });
  }
  for (const util of KNOWN_UTILITY_EXAMPLES) {
    addItem({ label: util, kind: 12, detail: 'Built-in Starfall utility' });
  }

  return items;
}

export function computeLspHover(
  ctx: LspServerContext,
  uri: string,
  pos: LspPosition
): LspHover | null {
  const doc = ctx.documents.get(uri);
  if (!doc) return null;

  const index = ctx.buildWorkspaceIndex();
  const { word, startChar, endChar, lineText } = extractWordAtPosition(doc.text, pos);
  if (!word) return null;

  const wordRange: LspRange = {
    start: { line: pos.line, character: startChar },
    end: { line: pos.line, character: endChar },
  };

  if (isStarfallTemplateFile(doc.filePath)) {
    if (word.startsWith('$')) {
      const key = word.slice(1);
      if (Object.hasOwn(SYSTEM_COLOR_TOKENS, key)) {
        return {
          range: wordRange,
          contents: {
            kind: 'markdown',
            value: `**\`$${key}\`**: CSS System Color \`${SYSTEM_COLOR_TOKENS[key]}\``,
          },
        };
      }
      const lightVal = index.palettes.light[key];
      const darkVal = index.palettes.dark[key];
      if (lightVal !== undefined || darkVal !== undefined) {
        const cssVar = tokenToCssVarName(key);
        const parts = [`**\`$${key}\`** (\`${cssVar}\`)`];
        if (lightVal !== undefined) parts.push(`- Light: \`${lightVal}\``);
        if (darkVal !== undefined) parts.push(`- Dark: \`${darkVal}\``);
        return { range: wordRange, contents: { kind: 'markdown', value: parts.join('\n') } };
      }
    }

    if (word.startsWith('--sf-')) {
      const key = index.cssVarToToken.get(word);
      if (key) {
        const lightVal = index.palettes.light[key];
        const darkVal = index.palettes.dark[key];
        return {
          range: wordRange,
          contents: {
            kind: 'markdown',
            value: `**\`${word}\`** (\`$${key}\`)\n- Light: \`${lightVal ?? 'n/a'}\`\n- Dark: \`${darkVal ?? 'n/a'}\``,
          },
        };
      }
    }

    const tplEntry = index.templateEntryMap.get(word);
    if (tplEntry) {
      const headerTag = tplEntry.isAbstract ? '@abstract template' : '@template';
      const lines = [
        `**\`${headerTag} ${tplEntry.name}\`**${tplEntry.extends ? ` extends \`${tplEntry.extends}\`` : ''}${tplEntry.implements && tplEntry.implements.length > 0 ? ` implements ${tplEntry.implements.map((i) => `\`${i}\``).join(', ')}` : ''}`,
      ];
      if (tplEntry.abstractMembers && tplEntry.abstractMembers.length > 0) {
        lines.push(
          `- Abstract hooks: ${tplEntry.abstractMembers.map((m) => `\`@${m.kind} ${m.name}\``).join(', ')}`
        );
      }
      if (tplEntry.variants.length > 0)
        lines.push(`- Variants: ${tplEntry.variants.map((v) => `\`${v}\``).join(', ')}`);
      if (tplEntry.slots.length > 0)
        lines.push(`- Slots: ${tplEntry.slots.map((s) => `\`${s}\``).join(', ')}`);
      if (tplEntry.requiredSlots && tplEntry.requiredSlots.length > 0)
        lines.push(`- Required slots: ${tplEntry.requiredSlots.map((s) => `\`${s}\``).join(', ')}`);
      if (tplEntry.contains && tplEntry.contains.length > 0)
        lines.push(`- Contains: ${tplEntry.contains.map((c) => `\`${c}\``).join(', ')}`);
      if (tplEntry.blocks.length > 0)
        lines.push(`- Blocks: ${tplEntry.blocks.map((b) => `\`${b}\``).join(', ')}`);
      return { range: wordRange, contents: { kind: 'markdown', value: lines.join('\n') } };
    }

    if (index.ast.interfaces && Object.hasOwn(index.ast.interfaces, word)) {
      const iface = index.ast.interfaces[word];
      const lines = [
        `**\`@interface ${iface.name}\`**${iface.extends && iface.extends.length > 0 ? ` extends ${iface.extends.map((e) => `\`${e}\``).join(', ')}` : ''}`,
      ];
      const slots = iface.members
        .filter((m) => m.kind === 'slot')
        .map((m) => `\`@${m.name}${m.optional ? '?' : ''}\``);
      const variants = iface.members
        .filter((m) => m.kind === 'variant')
        .map((m) => `\`${m.name}\``);
      const states = iface.members.filter((m) => m.kind === 'state').map((m) => `\`${m.name}\``);
      const blocks = iface.members.filter((m) => m.kind === 'block').map((m) => `\`${m.name}\``);
      const reqs = iface.requirements.map((r) => {
        if (r.kind === 'focus-visible') return '`focus-visible`';
        if (r.kind === 'min-width-zero') return `\`min-width: 0 on @slot ${r.targetSlot ?? ''}\``;
        const propText = r.value !== undefined ? `${r.property}: ${r.value}` : (r.property ?? '');
        return `\`${r.targetSlot ? `${propText} on @slot ${r.targetSlot}` : propText}\``;
      });
      if (slots.length > 0) lines.push(`- Slots: ${slots.join(', ')}`);
      if (variants.length > 0) lines.push(`- Variants: ${variants.join(', ')}`);
      if (states.length > 0) lines.push(`- States: ${states.join(', ')}`);
      if (blocks.length > 0) lines.push(`- Blocks: ${blocks.join(', ')}`);
      if (reqs.length > 0) lines.push(`- Requires: ${reqs.join(', ')}`);
      return { range: wordRange, contents: { kind: 'markdown', value: lines.join('\n') } };
    }

    if (Object.hasOwn(index.ast.macros, word)) {
      const macro = index.ast.macros[word];
      const sig = macro.params
        .map((p) => (p.defaultValue ? `$${p.name}: ${p.defaultValue}` : `$${p.name}`))
        .join(', ');
      return {
        range: wordRange,
        contents: { kind: 'markdown', value: `**\`@macro ${macro.name}(${sig})\`**` },
      };
    }

    if (lineText.trimStart().startsWith('@apply')) {
      const util = resolveUtilityToken(word);
      if (util) {
        const decls = util.declarations.map(([p, v]) => `${p}: ${v};`).join('\n');
        return {
          range: wordRange,
          contents: {
            kind: 'markdown',
            value: `**\`${word}\`** (\`sf.${util.layer}\`)\n\`\`\`css\n${decls}\n\`\`\``,
          },
        };
      }
    }

    return null;
  }

  // Hover inside `data-sf="..."` or `data-sf-slot="..."` attribute
  const attrCtx = findDataSfAttributeAtPosition(doc.text, pos, ctx.getAttribute());
  if (!attrCtx) return null;

  const lookupWord = attrCtx.isSlotAttr && !word.startsWith('@') ? `@${word}` : word;
  const explainInput = attrCtx.isSlotAttr ? lookupWord : attrCtx.attrValue;
  const explained = explainStarfall(explainInput, index.typegen);
  const match = explained.find((item) => item.token === lookupWord || item.token === word);
  if (!match) return null;

  return {
    range: wordRange,
    contents: {
      kind: 'markdown',
      value: `**\`${match.token}\`** (\`${match.layer}\`)\n\n${match.detail}`,
    },
  };
}

export function computeLspDefinition(
  ctx: LspServerContext,
  uri: string,
  pos: LspPosition
): LspLocation | null {
  const doc = ctx.documents.get(uri);
  if (!doc) return null;

  const index = ctx.buildWorkspaceIndex();
  const { word, lineText } = extractWordAtPosition(doc.text, pos);
  if (!word) return null;

  const toLocation = (loc: SymbolLocation | undefined): LspLocation | null => {
    if (!loc) return null;
    return {
      uri: fsPathToUri(loc.file),
      range: {
        start: { line: Math.max(0, loc.line - 1), character: Math.max(0, loc.col - 1) },
        end: {
          line: Math.max(0, loc.line - 1),
          character: Math.max(0, loc.col - 1 + word.length),
        },
      },
    };
  };

  if (isStarfallTemplateFile(doc.filePath)) {
    if (word.startsWith('$')) {
      return toLocation(index.tokenLocs.get(word.slice(1)));
    }
    if (word.startsWith('--sf-')) {
      const key = index.cssVarToToken.get(word);
      return key ? toLocation(index.tokenLocs.get(key)) : null;
    }
    if (/@include\b/.test(lineText) && index.macroLocs.has(word)) {
      return toLocation(index.macroLocs.get(word));
    }
    if (index.interfaceLocs.has(word)) {
      return toLocation(index.interfaceLocs.get(word));
    }
    if (index.templateLocs.has(word)) {
      return toLocation(index.templateLocs.get(word));
    }
    if (index.macroLocs.has(word)) {
      return toLocation(index.macroLocs.get(word));
    }
    return null;
  }

  // Go-to-definition from `data-sf="..."` or `data-sf-slot="..."` in HTML/TS/JS/JSX/TSX/Twig/PHP
  const attrCtx = findDataSfAttributeAtPosition(doc.text, pos, ctx.getAttribute());
  if (!attrCtx) return null;

  if (attrCtx.isSlotAttr) {
    const slotKey = word.startsWith('@') ? word : `@${word}`;
    const candidates = index.slotLocs.get(slotKey) ?? [];
    return toLocation(candidates[0]);
  }

  const cleanName = word.includes('(') ? word.slice(0, word.indexOf('(')) : word;
  if (index.templateLocs.has(cleanName)) {
    return toLocation(index.templateLocs.get(cleanName));
  }

  const activeTemplates = tokenizeAttributeValue(attrCtx.attrValue)
    .flatMap(expandGroupedTokens)
    .map((t) => (t.includes('(') ? t.slice(0, t.indexOf('(')) : t))
    .filter((t) => index.templateEntryMap.has(t));

  if (word.startsWith('@')) {
    const candidates = index.slotLocs.get(word) ?? [];
    const preferred = candidates.find((c) => activeTemplates.includes(c.template)) ?? candidates[0];
    return toLocation(preferred);
  }

  const varCandidates = index.variantLocs.get(word) ?? [];
  if (varCandidates.length > 0) {
    const preferred =
      varCandidates.find((c) => activeTemplates.includes(c.template)) ?? varCandidates[0];
    return toLocation(preferred);
  }

  return null;
}

export function computeLspFormatting(ctx: LspServerContext, uri: string): LspTextEdit[] {
  const doc = ctx.documents.get(uri);
  if (!doc || !isStarfallTemplateFile(doc.filePath)) return [];

  try {
    const formatted = formatStarfall(doc.text, { verifySafety: true });
    if (!formatted.changed) return [];
    const lines = doc.text.split('\n');
    const lastLine = Math.max(0, lines.length - 1);
    const lastChar = (lines[lastLine] ?? '').length;
    return [
      {
        range: {
          start: { line: 0, character: 0 },
          end: { line: lastLine, character: lastChar },
        },
        newText: formatted.output,
      },
    ];
  } catch {
    return [];
  }
}
