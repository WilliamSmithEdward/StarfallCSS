import { compileStarfall, emitUtilityRule } from '../core/compiler.js';
import { tokenizeAttributeValue } from '../core/extractor.js';
import { decodeArbitraryCssValue } from '../core/filters.js';
import { stripComments } from '../core/parser.js';
import { tokenToCssVarName } from '../core/theme.js';
import type { CompileOptions } from '../core/types.js';
import { KEYFRAME_DEFINITIONS } from '../core/utilities.js';

const PARAM_CALL_RE = /^([a-zA-Z_][a-zA-Z0-9_-]*)\([\s\S]*\)$/;
const CSS_CUSTOM_PROP_RE = /^--[a-zA-Z0-9_-]+$/;
const STARFALL_VAR_RE = /^\$[a-zA-Z_][a-zA-Z0-9_.-]*$/;

function normalizeTemplateSources(templates?: string | string[]): string[] {
  if (Array.isArray(templates)) return [...templates];
  return templates ? [templates] : [];
}

function resolveRelativeImportUrl(spec: string, baseUrl?: string): string {
  if (/^https?:\/\//i.test(spec) || spec.startsWith('/')) return spec;
  if (!baseUrl) return spec;
  try {
    if (/^https?:\/\//i.test(baseUrl)) {
      return new URL(spec, baseUrl).toString();
    }
    const hasLeadingSlash = baseUrl.startsWith('/');
    const base = hasLeadingSlash
      ? `https://starfall.local${baseUrl}`
      : `https://starfall.local/${baseUrl}`;
    const resolvedPath = new URL(spec, base).pathname;
    return hasLeadingSlash ? resolvedPath : resolvedPath.slice(1);
  } catch {
    return spec;
  }
}

export interface StarfallRuntimeOptions extends Omit<CompileOptions, 'tokens' | 'content'> {
  /** Root DOM node or ShadowRoot to observe. Defaults to `document.documentElement`. */
  root?: Element | Document | ShadowRoot;
  /** Initial `.sf.css` template source code (or list of sources). */
  templates?: string | string[];
  /** Optional external `.sf` / `.sf.css` URLs to fetch and compile automatically. */
  urls?: string[];
  /** Custom fetch function (useful for testing or custom loaders). Defaults to global `fetch`. */
  fetcher?: (url: string) => Promise<string>;
  /** Automatically watch DOM mutations with MutationObserver. Defaults to true. */
  observe?: boolean;
  /** Optional CSP nonce applied to runtime-injected `<style>` tags (strict `style-src 'nonce-...'`). */
  nonce?: string;
}

export interface StarfallRuntimeController {
  /** Re-scans the DOM and recompiles templates + tokens. */
  refresh(): void;
  /** Appends additional `.sf` / `.sf.css` template definitions and recompiles. */
  addTemplates(starfallSource: string): void;
  /** Fetches one or more external `.sf` / `.sf.css` URLs (resolving nested `@import`s) and recompiles. */
  load(urls: string | string[]): Promise<void>;
  /** Incrementally ensures a list of utility tokens are compiled into the runtime sheet. */
  ensureTokens(tokens: Iterable<string>): void;
  /** Returns the current compiled CSS string managed by this runtime instance. */
  getCss(): string;
  /** Disconnects the MutationObserver and removes injected `<style>` tags. */
  destroy(): void;
}

/**
 * Initializes the optional browser micro-runtime (or SSR/Node fallback when `document` is absent)
 * for zero-build `.sf.css` compilation, live DOM `MutationObserver` token synthesis, and 120fps `$var` syncing.
 */
export function initStarfallRuntime(
  options: StarfallRuntimeOptions = {}
): StarfallRuntimeController {
  const attribute = options.attribute ?? 'data-sf';
  const doc = typeof document !== 'undefined' ? document : null;
  const defaultFetcher = async (url: string): Promise<string> => {
    if (options.fetcher) return options.fetcher(url);
    if (typeof fetch === 'function') {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to fetch Starfall stylesheet: ${url} (${res.status})`);
      return res.text();
    }
    return '';
  };

  const fetchWithNestedImports = async (
    url: string,
    visited: Set<string> = new Set()
  ): Promise<string> => {
    if (visited.has(url)) return '';
    visited.add(url);
    const raw = stripComments(await defaultFetcher(url));
    const importRegex = /^\s*@(?:import|use)\s+['"]([^'"]+)['"]\s*;/gm;
    const matches = [...raw.matchAll(importRegex)];
    if (matches.length === 0) return raw;

    let expanded = raw;
    for (const m of matches) {
      const spec = m[1].trim();
      if (spec === 'starfall:ui' || spec.startsWith('url(')) continue;
      const childUrl = resolveRelativeImportUrl(spec, url);
      const childSrc = await fetchWithNestedImports(childUrl, visited);
      expanded = expanded.replace(m[0], () => childSrc);
    }
    return expanded;
  };

  if (!doc) {
    const fallbackSources = normalizeTemplateSources(options.templates);
    const fallbackTokens = new Set<string>();
    const loadedUrls = new Set<string>();
    const inFlightUrls = new Set<string>();
    let fallbackDestroyed = false;
    const recompileFallback = () =>
      compileStarfall(
        fallbackSources,
        fallbackTokens.size > 0 ? { ...options, tokens: fallbackTokens } : options
      ).css;
    let fallbackCss = recompileFallback();
    return {
      refresh() {
        if (fallbackDestroyed) return;
        fallbackCss = recompileFallback();
      },
      addTemplates(src: string) {
        if (fallbackDestroyed) return;
        fallbackSources.push(src);
        fallbackCss = recompileFallback();
      },
      async load(urls: string | string[]) {
        if (fallbackDestroyed) return;
        const list = (Array.isArray(urls) ? urls : [urls]).filter(
          (u) => u && !loadedUrls.has(u) && !inFlightUrls.has(u)
        );
        if (list.length === 0) return;
        for (const u of list) inFlightUrls.add(u);
        try {
          const fetched = await Promise.all(list.map((u) => fetchWithNestedImports(u)));
          if (fallbackDestroyed) return;
          for (const u of list) loadedUrls.add(u);
          fallbackSources.push(...fetched);
          fallbackCss = recompileFallback();
        } finally {
          for (const u of list) inFlightUrls.delete(u);
        }
      },
      ensureTokens(tokens: Iterable<string>) {
        if (fallbackDestroyed) return;
        let added = false;
        for (const raw of tokens) {
          for (const tok of tokenizeAttributeValue(raw)) {
            if (!fallbackTokens.has(tok)) {
              fallbackTokens.add(tok);
              added = true;
            }
          }
        }
        if (added) {
          fallbackCss = recompileFallback();
        }
      },
      getCss: () => fallbackCss,
      destroy() {
        fallbackDestroyed = true;
      },
    };
  }

  const root = options.root ?? doc.documentElement;
  const templateSources = normalizeTemplateSources(options.templates);
  const fetchedUrlSources = new Map<string, string>();
  const inFlightUrls = new Set<string>();
  const knownTokens = new Set<string>();
  const definedTemplates = new Set<string>();
  const emittedTemplates = new Set<string>();
  const emittedParamCalls = new Set<string>();
  const emittedKeyframes = new Set<string>();
  const dynamicRuleChunks: string[] = [];
  const managedElementVars = new WeakMap<HTMLElement, Set<string>>();
  let baseCss = '';
  let destroyed = false;

  const mountTarget =
    typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot ? root : doc.head;

  const baseStyleEl = doc.createElement('style');
  baseStyleEl.setAttribute('data-starfall-runtime', attribute);
  if (options.nonce) baseStyleEl.setAttribute('nonce', options.nonce);
  mountTarget.appendChild(baseStyleEl);

  const dynamicStyleEl = doc.createElement('style');
  dynamicStyleEl.setAttribute('data-starfall-dynamic', attribute);
  if (options.nonce) dynamicStyleEl.setAttribute('nonce', options.nonce);
  mountTarget.appendChild(dynamicStyleEl);

  const syncElementInlineVars = (el: Element): string[] => {
    const val = el.getAttribute(attribute) ?? '';
    if (!val) {
      if (typeof HTMLElement !== 'undefined' && el instanceof HTMLElement) {
        const prevVars = managedElementVars.get(el);
        if (prevVars) {
          for (const oldVar of prevVars) el.style.removeProperty(oldVar);
          managedElementVars.delete(el);
        }
      }
      return [];
    }

    const tokens = tokenizeAttributeValue(val);
    const isHtml = typeof HTMLElement !== 'undefined' && el instanceof HTMLElement;
    let activeVars: Set<string> | null = null;
    const staticTokens: string[] = [];

    for (const tok of tokens) {
      if (tok.startsWith('$') || tok.startsWith('--')) {
        if (isHtml) {
          const colonIdx = tok.indexOf(':');
          const rawKey = colonIdx > 1 ? tok.slice(0, colonIdx) : '';
          const validKey = rawKey.startsWith('--')
            ? CSS_CUSTOM_PROP_RE.test(rawKey)
            : STARFALL_VAR_RE.test(rawKey);
          if (validKey) {
            const rawVal = decodeArbitraryCssValue(tok.slice(colonIdx + 1));
            const cssVar = rawKey.startsWith('--') ? rawKey : tokenToCssVarName(rawKey);
            if (el.style.getPropertyValue(cssVar) !== rawVal) {
              el.style.setProperty(cssVar, rawVal);
            }
            if (!activeVars) activeVars = new Set<string>();
            activeVars.add(cssVar);
          }
        }
      } else {
        staticTokens.push(tok);
      }
    }

    if (isHtml) {
      const prevVars = managedElementVars.get(el);
      if (prevVars) {
        for (const oldVar of prevVars) {
          if (!activeVars?.has(oldVar)) {
            el.style.removeProperty(oldVar);
          }
        }
      }
      if (activeVars && activeVars.size > 0) {
        managedElementVars.set(el, activeVars);
      } else if (prevVars) {
        managedElementVars.delete(el);
      }
    }

    return staticTokens;
  };

  const getQueryScope = (): Element | Document | ShadowRoot =>
    (typeof Element !== 'undefined' && root instanceof Element) ||
    (typeof Document !== 'undefined' && root instanceof Document) ||
    (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot)
      ? root
      : doc;

  const collectInlineTemplateBlocks = (): string[] => {
    const blocks: string[] = [];
    getQueryScope()
      .querySelectorAll('style[type="text/starfall"], script[type="text/starfall"]')
      .forEach((node) => {
        if (node.textContent?.trim()) {
          blocks.push(node.textContent);
        }
      });
    return blocks;
  };

  const scanElementTreeTokens = (node: ParentNode | Element): string[] => {
    const found: string[] = [];
    const collectElement = (el: Element) => {
      found.push(...syncElementInlineVars(el));
    };

    if (typeof Element !== 'undefined' && node instanceof Element && node.hasAttribute(attribute)) {
      collectElement(node);
    }
    if ('querySelectorAll' in node) {
      node.querySelectorAll(`[${attribute}]`).forEach(collectElement);
    }
    return found;
  };

  const collectExternalTemplateUrls = (): string[] => {
    const urls: string[] = [];
    getQueryScope()
      .querySelectorAll(
        'link[rel="starfall"][href], link[type="text/starfall"][href], script[type="text/starfall"][src]'
      )
      .forEach((node) => {
        const ref = node.getAttribute('href') ?? node.getAttribute('src');
        if (ref && ref.trim()) urls.push(ref.trim());
      });
    return urls;
  };

  const fullRecompile = () => {
    if (destroyed) return;
    const inlineSources = collectInlineTemplateBlocks();
    const combinedTemplates = [
      ...templateSources,
      ...fetchedUrlSources.values(),
      ...inlineSources,
    ].join('\n\n');
    const domTokens = scanElementTreeTokens(root as ParentNode);
    for (const t of domTokens) {
      knownTokens.add(t);
    }

    const compiled = compileStarfall(combinedTemplates, {
      ...options,
      attribute,
      tokens: knownTokens,
    });
    definedTemplates.clear();
    for (const t of compiled.templates) definedTemplates.add(t);
    emittedTemplates.clear();
    for (const t of compiled.emittedTemplates) emittedTemplates.add(t);
    emittedParamCalls.clear();
    for (const tok of knownTokens) {
      const m = PARAM_CALL_RE.exec(tok);
      if (m && definedTemplates.has(m[1])) emittedParamCalls.add(tok);
    }
    baseCss = compiled.css;
    baseStyleEl.textContent = baseCss;
    dynamicRuleChunks.length = 0;
    dynamicStyleEl.textContent = '';
    emittedKeyframes.clear();
    for (const kf of Object.keys(KEYFRAME_DEFINITIONS)) {
      if (baseCss.includes(`@keyframes ${kf}`)) {
        emittedKeyframes.add(kf);
      }
    }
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
    if (destroyed) return;
    let needsTemplateRecompile = false;
    for (const raw of tokens) {
      const subTokens =
        /[\s|]/.test(raw) || raw === 'false' || raw === 'null' || raw === 'undefined'
          ? tokenizeAttributeValue(raw)
          : raw
            ? [raw]
            : [];
      for (const tok of subTokens) {
        // High-frequency $var:val tokens are handled directly via element inline custom properties
        if (tok.startsWith('$') || tok.startsWith('--')) {
          continue;
        }
        if (knownTokens.has(tok)) continue;
        knownTokens.add(tok);

        if (definedTemplates.has(tok) && !emittedTemplates.has(tok)) {
          needsTemplateRecompile = true;
          continue;
        }
        const callMatch = PARAM_CALL_RE.exec(tok);
        if (callMatch && definedTemplates.has(callMatch[1]) && !emittedParamCalls.has(tok)) {
          needsTemplateRecompile = true;
          continue;
        }

        const rule = emitUtilityRule(attribute, tok);
        if (rule) {
          for (const kf of rule.keyframeNames ?? []) {
            if (!emittedKeyframes.has(kf) && Object.hasOwn(KEYFRAME_DEFINITIONS, kf)) {
              emittedKeyframes.add(kf);
              appendDynamicRule(KEYFRAME_DEFINITIONS[kf]);
            }
          }
          appendDynamicRule(`@layer sf.${rule.layer} {\n${rule.css}\n}`);
        }
      }
    }
    if (needsTemplateRecompile) {
      fullRecompile();
    }
  };

  const loadExternalUrls = async (urls: string | string[]): Promise<void> => {
    if (destroyed) return;
    const list = (Array.isArray(urls) ? urls : [urls]).filter(
      (u) => u && !fetchedUrlSources.has(u) && !inFlightUrls.has(u)
    );
    if (list.length === 0) return;
    for (const u of list) inFlightUrls.add(u);
    let loadedAny = false;
    try {
      await Promise.all(
        list.map(async (u) => {
          try {
            const src = await fetchWithNestedImports(u);
            if (!destroyed) {
              fetchedUrlSources.set(u, src);
              loadedAny = true;
            }
          } catch (err) {
            console.warn('[starfall]', err);
          }
        })
      );
    } finally {
      for (const u of list) inFlightUrls.delete(u);
    }
    if (!destroyed && loadedAny) fullRecompile();
  };

  fullRecompile();
  const initialUrls = [...(options.urls ?? []), ...collectExternalTemplateUrls()];
  if (initialUrls.length > 0) {
    void loadExternalUrls(initialUrls);
  }

  let observer: MutationObserver | null = null;
  if (options.observe !== false && typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver((mutations) => {
      if (destroyed) return;
      let needsFullRecompile = false;
      const newTokens: string[] = [];
      let seenAttrTargets: Set<Element> | null = null;

      for (const m of mutations) {
        if (m.type === 'attributes' && m.target instanceof Element) {
          if (seenAttrTargets?.has(m.target)) continue;
          if (mutations.length > 1) {
            if (!seenAttrTargets) seenAttrTargets = new Set<Element>();
            seenAttrTargets.add(m.target);
          }
          newTokens.push(...syncElementInlineVars(m.target));
        } else if (m.type === 'childList') {
          m.addedNodes.forEach((added) => {
            if (added instanceof Element) {
              if (
                (added.tagName === 'STYLE' || added.tagName === 'SCRIPT') &&
                added.getAttribute('type') === 'text/starfall'
              ) {
                const srcAttr = added.getAttribute('src');
                if (srcAttr) void loadExternalUrls(srcAttr);
                else needsFullRecompile = true;
              }
              if (
                added.tagName === 'LINK' &&
                (added.getAttribute('rel') === 'starfall' ||
                  added.getAttribute('type') === 'text/starfall')
              ) {
                const hrefAttr = added.getAttribute('href');
                if (hrefAttr) void loadExternalUrls(hrefAttr);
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
      if (destroyed) return;
      templateSources.push(src);
      fullRecompile();
    },
    load: loadExternalUrls,
    ensureTokens,
    getCss: () =>
      dynamicRuleChunks.length > 0 ? `${baseCss}\n\n${dynamicRuleChunks.join('\n')}` : baseCss,
    destroy() {
      destroyed = true;
      observer?.disconnect();
      baseStyleEl.remove();
      dynamicStyleEl.remove();
    },
  };
}
