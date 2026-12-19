import { compileStarfall, emitUtilityRule } from '../core/compiler.js';
import { tokenizeAttributeValue } from '../core/extractor.js';
import type { CompileOptions } from '../core/types.js';

export interface StarfallRuntimeOptions extends Omit<CompileOptions, 'tokens' | 'content'> {
  /** Root DOM node or ShadowRoot to observe. Defaults to `document.documentElement`. */
  root?: Element | Document | ShadowRoot;
  /** Initial `.sf.css` template source code. */
  templates?: string;
  /** Automatically watch DOM mutations with MutationObserver. Defaults to true. */
  observe?: boolean;
}

export interface StarfallRuntimeController {
  /** Re-scans the DOM and recompiles templates + tokens. */
  refresh(): void;
  /** Appends additional `.sf` / `.sf.css` template definitions and recompiles. */
  addTemplates(starfallSource: string): void;
  /** Incrementally ensures a list of utility tokens are compiled into the runtime sheet. */
  ensureTokens(tokens: Iterable<string>): void;
  /** Returns the current compiled CSS string managed by this runtime instance. */
  getCss(): string;
  /** Disconnects the MutationObserver and removes the injected `<style>` tag. */
  destroy(): void;
}

export function initStarfallRuntime(
  options: StarfallRuntimeOptions = {}
): StarfallRuntimeController {
  const attribute = options.attribute ?? 'data-sf';
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc) {
    let fallbackCss = compileStarfall(options.templates ?? '', options).css;
    return {
      refresh() {},
      addTemplates(src: string) {
        fallbackCss = compileStarfall(src, options).css;
      },
      ensureTokens() {},
      getCss: () => fallbackCss,
      destroy() {},
    };
  }

  const root = options.root ?? doc.documentElement;
  let templateSources: string[] = options.templates ? [options.templates] : [];
  const knownTokens = new Set<string>();
  const dynamicRuleChunks: string[] = [];
  let baseCss = '';

  // Create or reuse runtime style element
  const styleEl = doc.createElement('style');
  styleEl.setAttribute('data-starfall-runtime', attribute);
  if (root instanceof ShadowRoot) {
    root.appendChild(styleEl);
  } else {
    doc.head.appendChild(styleEl);
  }

  const collectInlineTemplateBlocks = (): string[] => {
    const blocks: string[] = [];
    const scope = root instanceof Element || root instanceof Document || root instanceof ShadowRoot
      ? root
      : doc;
    const nodes = scope.querySelectorAll(
      'style[type="text/starfall"], script[type="text/starfall"]'
    );
    nodes.forEach((node) => {
      if (node.textContent?.trim()) {
        blocks.push(node.textContent);
      }
    });
    return blocks;
  };

  const scanElementTreeTokens = (node: ParentNode | Element): string[] => {
    const found: string[] = [];
    if (node instanceof Element && node.hasAttribute(attribute)) {
      const val = node.getAttribute(attribute) ?? '';
      found.push(...tokenizeAttributeValue(val));
    }
    if ('querySelectorAll' in node) {
      const descendants = node.querySelectorAll(`[${attribute}]`);
      descendants.forEach((el) => {
        const val = el.getAttribute(attribute) ?? '';
        found.push(...tokenizeAttributeValue(val));
      });
    }
    return found;
  };

  const syncStyleSheet = () => {
    styleEl.textContent =
      dynamicRuleChunks.length > 0
        ? `${baseCss}\n\n${dynamicRuleChunks.join('\n')}`
        : baseCss;
  };

  const fullRecompile = () => {
    const inlineSources = collectInlineTemplateBlocks();
    const combinedTemplates = [...templateSources, ...inlineSources].join('\n\n');
    const domTokens = scanElementTreeTokens(root as ParentNode);
    for (const t of domTokens) {
      knownTokens.add(t);
    }

    const compiled = compileStarfall(combinedTemplates, {
      ...options,
      attribute,
      tokens: knownTokens,
    });
    baseCss = compiled.css;
    dynamicRuleChunks.length = 0;
    syncStyleSheet();
  };

  const ensureTokens = (tokens: Iterable<string>) => {
    let appended = false;
    for (const raw of tokens) {
      for (const tok of tokenizeAttributeValue(raw)) {
        if (knownTokens.has(tok)) continue;
        knownTokens.add(tok);
        const rule = emitUtilityRule(attribute, tok);
        if (rule) {
          dynamicRuleChunks.push(`@layer sf.${rule.layer} {\n${rule.css}\n}`);
          appended = true;
        }
      }
    }
    if (appended) {
      syncStyleSheet();
    }
  };

  fullRecompile();

  let observer: MutationObserver | null = null;
  if (options.observe !== false && typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver((mutations) => {
      let needsFullRecompile = false;
      const newTokens: string[] = [];

      for (const m of mutations) {
        if (m.type === 'attributes' && m.target instanceof Element) {
          const val = m.target.getAttribute(attribute);
          if (val) newTokens.push(val);
        } else if (m.type === 'childList') {
          m.addedNodes.forEach((added) => {
            if (added instanceof Element) {
              if (
                (added.tagName === 'STYLE' || added.tagName === 'SCRIPT') &&
                added.getAttribute('type') === 'text/starfall'
              ) {
                needsFullRecompile = true;
              }
              newTokens.push(...scanElementTreeTokens(added));
            }
          });
        }
      }

      if (needsFullRecompile) {
        fullRecompile();
      } else if (newTokens.length > 0) {
        ensureTokens(newTokens);
      }
    });

    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [attribute],
    });
  }

  return {
    refresh: fullRecompile,
    addTemplates(src: string) {
      templateSources.push(src);
      fullRecompile();
    },
    ensureTokens,
    getCss: () => styleEl.textContent ?? baseCss,
    destroy() {
      observer?.disconnect();
      styleEl.remove();
    },
  };
}
