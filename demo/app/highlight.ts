function escapeCodeBody(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function escapeHtml(raw: string): string {
  return escapeCodeBody(raw).replace(/"/g, '&quot;');
}

const TOKEN_REGEX =
  /(\/\*(?:[^*]|\*(?!\/))*\*\/|(?<![:(])\/\/[^\n]*|&lt;!--(?:[^-]|-(?!-&gt;))*--&gt;|\{#(?:[^#]|#(?!\}))*#\})|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(@[a-zA-Z_-]+|\bextends\b)|(\$[a-zA-Z_][a-zA-Z0-9_.-]*|--sf-[a-zA-Z0-9_-]+)|(\|\s*[a-zA-Z_][a-zA-Z0-9_-]*(?=\s*\())|\b(data-sf|sf)\b/g;

/**
 * Single-pass syntax highlighter for Starfall `.sf.css`, compiled `@layer` CSS,
 * HTML `data-sf` snippets, and JSX/Vue/Svelte/Twig examples.
 */
export function highlightStarfallCode(raw: string): string {
  const escaped = escapeCodeBody(raw);
  return escaped.replace(
    TOKEN_REGEX,
    (
      match,
      comment?: string,
      strLit?: string,
      atRule?: string,
      variable?: string,
      pipeFilter?: string,
      sfKeyword?: string
    ) => {
      if (comment) return `<span class="hl-comment">${comment}</span>`;
      if (strLit) return `<span class="hl-str">${strLit}</span>`;
      if (atRule) return `<span class="hl-at">${atRule}</span>`;
      if (variable) return `<span class="hl-var">${variable}</span>`;
      if (pipeFilter) return `<span class="hl-pipe">${pipeFilter}</span>`;
      if (sfKeyword) return `<span class="hl-sf">${sfKeyword}</span>`;
      return match;
    }
  );
}
