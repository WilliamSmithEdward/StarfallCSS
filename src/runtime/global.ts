import { compileStarfall } from '../core/compiler.js';
import { fromTailwind } from '../core/converter.js';
import { explainStarfall } from '../core/typegen.js';
import { sf } from '../helper/sf.js';
import { initStarfallRuntime, type StarfallRuntimeController } from './index.js';

declare global {
  interface Window {
    Starfall?: {
      compile: typeof compileStarfall;
      explain: typeof explainStarfall;
      fromTailwind: typeof fromTailwind;
      sf: typeof sf;
      init: typeof initStarfallRuntime;
      instance?: StarfallRuntimeController;
    };
  }
}

export interface GlobalScriptConfig {
  attribute: string;
  initialTemplates: string[];
  urls: string[];
  theme?: string;
}

/**
 * Reads zero-build configuration attributes (`data-ui`, `data-primary`, `data-accent`,
 * `data-theme`, `data-src`, `data-attr`) from a `<script>` element.
 */
export function readScriptConfig(scriptEl: Element | null): GlobalScriptConfig {
  const attribute = scriptEl?.getAttribute('data-attr')?.trim() || 'data-sf';
  const initialTemplates: string[] = [];
  const urls: string[] = [];

  const uiAttr = scriptEl?.getAttribute('data-ui');
  if (scriptEl?.hasAttribute('data-ui') && uiAttr !== 'false') {
    initialTemplates.push('@import "starfall:ui";');
  }

  const primary = scriptEl?.getAttribute('data-primary')?.trim();
  const accent = scriptEl?.getAttribute('data-accent')?.trim();
  if (primary || accent) {
    const themeLines = ['@theme {'];
    if (primary) themeLines.push(`  $color.primary: ${primary};`);
    if (accent) themeLines.push(`  $color.accent: ${accent};`);
    themeLines.push('}');
    initialTemplates.push(themeLines.join('\n'));
  }

  const srcUrl = scriptEl?.getAttribute('data-src')?.trim();
  if (srcUrl) {
    urls.push(srcUrl);
  }

  const theme = scriptEl?.getAttribute('data-theme')?.trim() || undefined;
  return { attribute, initialTemplates, urls, theme };
}

/**
 * Mounts the zero-build global `window.Starfall` API and boots the browser runtime
 * automatically once the DOM is ready.
 */
export function mountGlobalStarfall(
  explicitScript?: Element | null
): StarfallRuntimeController | undefined {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return undefined;
  }

  // Capture currentScript synchronously before DOMContentLoaded clears it
  const scriptEl = explicitScript !== undefined ? explicitScript : document.currentScript;
  const cfg = readScriptConfig(scriptEl);

  if (cfg.theme && document.documentElement) {
    document.documentElement.setAttribute('data-theme', cfg.theme);
  }

  window.Starfall = {
    compile: compileStarfall,
    explain: explainStarfall,
    fromTailwind,
    sf,
    init: initStarfallRuntime,
  };

  const start = () => {
    const controller = initStarfallRuntime({
      attribute: cfg.attribute,
      templates: cfg.initialTemplates,
      urls: cfg.urls,
    });
    if (window.Starfall) {
      window.Starfall.instance = controller;
    }
    return controller;
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
    return undefined;
  }

  return start();
}

mountGlobalStarfall();
