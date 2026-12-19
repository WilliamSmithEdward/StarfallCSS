import { compileStarfall, emitUtilityRule } from '../core/compiler.js';
import { tokenizeAttributeValue } from '../core/extractor.js';
import type { CompileOptions } from '../core/types.js';
import { KEYFRAME_DEFINITIONS } from '../core/utilities.js';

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
  /** Disconnects the MutationObserver and removes injected `<style>` tags. */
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
  const templateSources: string[] = options.templates ? [options.templates] : [];
  const knownTokens = new Set<string>();
  const emittedKeyframes = new Set<string>();
  const dynamicRuleChunks: string[] = [];
  const managedElementVars = new WeakMap<HTMLElement, Set<string>>();
  let baseCss = '';

  const mountTarget = root instanceof ShadowRoot ? root : doc.head;

  const baseStyleEl = doc.createElement('style');
  baseStyleEl.setAttribute('data-starfall-runtime', attribute);
  mountTarget.appendChild(baseStyleEl);

  const dynamicStyleEl = doc.createElement('style');
  dynamicStyleEl.setAttribute('data-starfall-dynamic', attribute);
  mountTarget.appendChild(dynamicStyleEl);

  const syncElementInlineVars = (el: Element) => {
    if (typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) return;
    const val = el.getAttribute(attribute) ?? '';
    const tokens = tokenizeAttributeValue(val);
    const activeVars = new Set<string>();

    for (const tok of tokens) {
      if (tok.startsWith('$') || tok.startsWith('--')) {
        const colonIdx = tok.indexOf(':');
        if (colonIdx > 1) {
          const rawKey = tok.slice(0, colonIdx);
          const rawVal = tok.slice(colonIdx + 1).replace(/_/g, ' ');
          const cssVar = rawKey.startsWith('--')
            ? rawKey
            : `--sf-${rawKey.slice(1).replace(/\./g, '-')}`;
          el.style.setProperty(cssVar, rawVal);
          activeVars.add(cssVar);
        }
      }
    }

    const prevVars = managedElementVars.get(el);
    if (prevVars) {
      for (const oldVar of prevVars) {
        if (!activeVars.has(oldVar)) {
          el.style.removeProperty(oldVar);
        }
      }
    }
    if (activeVars.size > 0) {
      managedElementVars.set(el, activeVars);
    }
  };

  const collectInlineTemplateBlocks = (): string[] => {
    const blocks: string[] = [];
    const scope =
      root instanceof Element || root instanceof Document || root instanceof ShadowRoot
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
      syncElementInlineVars(node);
      const val = node.getAttribute(attribute) ?? '';
      for (const tok of tokenizeAttributeValue(val)) {
        if (!tok.startsWith('$') && !tok.startsWith('--')) {
          found.push(tok);
        }
      }
    }
    if ('querySelectorAll' in node) {
      const descendants = node.querySelectorAll(`[${attribute}]`);
      descendants.forEach((el) => {
        syncElementInlineVars(el);
        const val = el.getAttribute(attribute) ?? '';
        for (const tok of tokenizeAttributeValue(val)) {
          if (!tok.startsWith('$') && !tok.startsWith('--')) {
            found.push(tok);
          }
        }
      });
    }
    return found;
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
    baseStyleEl.textContent = baseCss;
    dynamicRuleChunks.length = 0;
    dynamicStyleEl.textContent = '';
  };

  const appendDynamicRule = (cssRule: string) => {
    dynamicRuleChunks.push(cssRule);
    const sheet = dynamicStyleEl.sheet;
    if (sheet) {
      try {
        sheet.insertRule(cssRule, sheet.cssRules.length);
        return;
      } catch {
        // Fallback to textContent sync if browser rejects insertRule syntax
      }
    }
    dynamicStyleEl.textContent = dynamicRuleChunks.join('\n');
  };

  const ensureTokens = (tokens: Iterable<string>) => {
    for (const raw of tokens) {
      for (const tok of tokenizeAttributeValue(raw)) {
        // High-frequency $var:val tokens are handled directly via element inline custom properties
        if (tok.startsWith('$') || tok.startsWith('--')) {
          continue;
        }
        if (knownTokens.has(tok)) continue;
        knownTokens.add(tok);
        const rule = emitUtilityRule(attribute, tok);
        if (rule) {
          if (
            rule.keyframeName &&
            !emittedKeyframes.has(rule.keyframeName) &&
            KEYFRAME_DEFINITIONS[rule.keyframeName]
          ) {
            emittedKeyframes.add(rule.keyframeName);
            appendDynamicRule(KEYFRAME_DEFINITIONS[rule.keyframeName]);
          }
          appendDynamicRule(`@layer sf.${rule.layer} {\n${rule.css}\n}`);
        }
      }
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
          syncElementInlineVars(m.target);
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
    getCss: () =>
      dynamicRuleChunks.length > 0
        ? `${baseCss}\n\n${dynamicRuleChunks.join('\n')}`
        : baseCss,
    destroy() {
      observer?.disconnect();
      baseStyleEl.remove();
      dynamicStyleEl.remove();
    },
  };
}
