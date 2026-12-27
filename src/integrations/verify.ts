import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { classifyThemePaletteMode } from '../core/compiler/contrast.js';
import { tokenToCssVarName } from '../core/theme.js';
import type { TemplateSchemaEntry } from '../core/typegen.js';

export interface VerifyViewport {
  name: string;
  width: number;
  height: number;
}

export interface VerifyScenarioResult {
  theme: string;
  dir: 'ltr' | 'rtl';
  viewport: VerifyViewport;
  ok: boolean;
  horizontalOverflowPx: number;
  bodyBackground: string;
  transparentSurface: boolean;
  zeroSizeTemplates: string[];
  checkedTemplates: number;
  error?: string;
}

export interface StarfallVerifyResult {
  ok: boolean;
  browserPath: string | null;
  scenarios: VerifyScenarioResult[];
  skippedReason?: string;
}

export const DEFAULT_VERIFY_VIEWPORTS: VerifyViewport[] = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
];

/**
 * Returns the platform-ordered list of candidate Chromium/Chrome/Edge binaries.
 * On Linux, native `.deb` Google Chrome and Microsoft Edge are probed ahead of Snap
 * `/usr/bin/chromium` wrappers to avoid slow cold-start timeouts in CI (`#164.1`).
 */
export function getBrowserCandidatesForPlatform(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): string[] {
  if (platform === 'win32') {
    const pf = env['ProgramFiles'] ?? 'C:\\Program Files';
    const pf86 = env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    const local = env['LOCALAPPDATA'] ?? '';
    return [
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ...(local ? [path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
    ];
  }
  if (platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ];
  }
  return [
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/microsoft-edge',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
}

/**
 * Auto-detects a locally installed Chromium/Chrome/Edge executable across Windows, macOS,
 * and Linux without requiring Playwright or Puppeteer as a package dependency (`#118.8`).
 */
export function detectLocalBrowserPath(explicitPath?: string): string | null {
  if (explicitPath && fs.existsSync(explicitPath)) {
    return explicitPath;
  }

  const envOverride = process.env.STARFALL_BROWSER || process.env.CHROME_PATH;
  if (envOverride && fs.existsSync(envOverride)) {
    return envOverride;
  }

  for (const cand of getBrowserCandidatesForPlatform(process.platform, process.env)) {
    if (fs.existsSync(cand)) return cand;
  }
  return null;
}

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function inferVerifyDataTheme(themeName: string, hostVars?: Record<string, string>): string {
  const lower = themeName.trim().toLowerCase();
  if (lower === 'light' || lower === 'dark') return lower;
  if (hostVars) {
    return classifyThemePaletteMode(themeName, { light: {}, dark: {} }, hostVars);
  }
  if (lower.includes('light')) return 'light';
  if (lower.includes('dark')) return 'dark';
  return themeName;
}

function buildHostThemeVarsCss(hostVars: Record<string, string>): string {
  const decls: string[] = [];
  for (const [rawKey, rawVal] of Object.entries(hostVars)) {
    const k = rawKey.trim();
    const v = rawVal.trim();
    if (!k || !v) continue;
    const cssVar = k.startsWith('--') ? k : tokenToCssVarName(k);
    decls.push(`  ${cssVar}: ${v};`);
  }
  if (decls.length === 0) return '';
  return `:root, :host {\n${decls.join('\n')}\n}`;
}

/**
 * Generates a self-contained HTML fixture rendering every project `@template` (and its declared
 * `@slot`s) under a specific `theme` and `dir`, with an inline layout/surface probe script.
 * When `hostThemeVars` is supplied (from `contrastThemes` / `contrastThemesFile`, `#161.4`),
 * injects those host CSS custom properties on `:root` before the compiled stylesheet.
 */
export function buildVerifyFixtureHtml(
  compiledCss: string,
  templates: ReadonlyArray<TemplateSchemaEntry>,
  options: {
    theme: string;
    dir: 'ltr' | 'rtl';
    attribute?: string;
    hostThemeVars?: Record<string, string>;
  }
): string {
  const attr = options.attribute ?? 'data-sf';
  const safeCss = compiledCss.split('</').join('<\\/');
  const hostThemeCss = options.hostThemeVars ? buildHostThemeVarsCss(options.hostThemeVars) : '';
  const safeHostCss = hostThemeCss ? hostThemeCss.split('</').join('<\\/') : '';
  const effectiveDataTheme = inferVerifyDataTheme(options.theme, options.hostThemeVars);

  const templateHtmlBlocks = templates.map((tpl) => {
    const slotChildren = tpl.slots
      .slice(0, 6)
      .map((slot) => {
        const cleanSlot = slot.startsWith('@') ? slot : `@${slot}`;
        return `<div ${attr}="${escapeHtmlAttr(cleanSlot)}">${escapeHtmlAttr(cleanSlot)}</div>`;
      })
      .join('');
    const body = slotChildren || `<span>${escapeHtmlAttr(tpl.name)} sample content</span>`;
    return `<section data-sf-probe-template="${escapeHtmlAttr(tpl.name)}" ${attr}="${escapeHtmlAttr(tpl.name)}">${body}</section>`;
  });

  const probeScript = `
(function() {
  var docEl = document.documentElement;
  var overflow = Math.max(0, Math.round(docEl.scrollWidth - window.innerWidth));
  var bodyStyle = getComputedStyle(document.body);
  var htmlStyle = getComputedStyle(docEl);
  var bg = bodyStyle.backgroundColor && bodyStyle.backgroundColor !== 'rgba(0, 0, 0, 0)'
    ? bodyStyle.backgroundColor
    : htmlStyle.backgroundColor;
  var transparentSurface = !bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent';
  var nodes = document.querySelectorAll('[data-sf-probe-template]');
  var zeroSize = [];
  for (var i = 0; i < nodes.length; i++) {
    var rect = nodes[i].getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      zeroSize.push(nodes[i].getAttribute('data-sf-probe-template') || ('index-' + i));
    }
  }
  var out = document.getElementById('sf-verify-probe-json');
  if (out) {
    out.textContent = JSON.stringify({
      horizontalOverflowPx: overflow,
      bodyBackground: bg || 'transparent',
      transparentSurface: transparentSurface,
      zeroSizeTemplates: zeroSize,
      checkedTemplates: nodes.length
    });
  }
})();
`;

  return [
    '<!doctype html>',
    `<html lang="en" dir="${options.dir}" data-theme="${escapeHtmlAttr(effectiveDataTheme)}"${options.hostThemeVars ? ` data-sf-host-theme="${escapeHtmlAttr(options.theme)}"` : ''}>`,
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    ...(safeHostCss ? [`  <style data-sf-verify-host-theme>${safeHostCss}</style>`] : []),
    `  <style>${safeCss}</style>`,
    '</head>',
    '<body>',
    '  <main style="display:flex;flex-direction:column;gap:12px;padding:12px;max-width:100%;">',
    ...templateHtmlBlocks,
    '  </main>',
    '  <pre id="sf-verify-probe-json"></pre>',
    `  <script>${probeScript}</script>`,
    '</body>',
    '</html>',
  ].join('\n');
}

/**
 * Extracts structured probe metrics written by `buildVerifyFixtureHtml` from `--dump-dom` HTML output.
 */
export function parseVerifyProbeDom(domHtml: string): {
  horizontalOverflowPx: number;
  bodyBackground: string;
  transparentSurface: boolean;
  zeroSizeTemplates: string[];
  checkedTemplates: number;
} | null {
  const openMarker = '<pre id="sf-verify-probe-json">';
  const startIdx = domHtml.indexOf(openMarker);
  if (startIdx < 0) return null;
  const contentStart = startIdx + openMarker.length;
  const endIdx = domHtml.indexOf('</pre>', contentStart);
  if (endIdx < 0) return null;
  const ENTITY_UNESCAPE: Record<string, string> = {
    quot: '"',
    amp: '&',
    lt: '<',
    gt: '>',
  };
  const raw = domHtml
    .slice(contentStart, endIdx)
    .replace(/&(quot|amp|lt|gt);/g, (full, ent: string) => ENTITY_UNESCAPE[ent] ?? full)
    .trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as {
      horizontalOverflowPx: number;
      bodyBackground: string;
      transparentSurface: boolean;
      zeroSizeTemplates: string[];
      checkedTemplates: number;
    };
  } catch {
    return null;
  }
}

/**
 * Runs a zero-dependency headless Chromium/Edge verification probe (`starfall verify`, `#118.8`)
 * across themes, viewports, and `ltr`/`rtl` directions, asserting zero horizontal overflow,
 * non-transparent computed theme surfaces, and non-zero template layout boxes.
 */
export function runHeadlessVerifyProbe(
  compiledCss: string,
  templates: ReadonlyArray<TemplateSchemaEntry>,
  options: {
    themes?: string[];
    contrastThemes?: Record<string, Record<string, string>>;
    dirs?: Array<'ltr' | 'rtl'>;
    viewports?: VerifyViewport[];
    attribute?: string;
    browserPath?: string;
    timeoutMs?: number;
  } = {}
): StarfallVerifyResult {
  const browserPath = detectLocalBrowserPath(options.browserPath);
  if (!browserPath) {
    return {
      ok: false,
      browserPath: null,
      scenarios: [],
      skippedReason:
        'No local Chrome, Edge, or Chromium binary detected. Pass --browser <path> or set STARFALL_BROWSER.',
    };
  }

  const contrastThemes = options.contrastThemes;
  const contrastThemeNames = contrastThemes ? Object.keys(contrastThemes) : [];
  const themes =
    options.themes && options.themes.length > 0
      ? options.themes
      : contrastThemeNames.length > 0
        ? contrastThemeNames
        : ['light', 'dark'];
  const lookupHostVars = (name: string): Record<string, string> | undefined => {
    if (!contrastThemes) return undefined;
    if (Object.hasOwn(contrastThemes, name)) return contrastThemes[name];
    const lower = name.trim().toLowerCase();
    for (const [k, v] of Object.entries(contrastThemes)) {
      if (k.trim().toLowerCase() === lower) return v;
    }
    return undefined;
  };
  const dirs: Array<'ltr' | 'rtl'> =
    options.dirs && options.dirs.length > 0 ? options.dirs : ['ltr', 'rtl'];
  const viewports =
    options.viewports && options.viewports.length > 0
      ? options.viewports
      : DEFAULT_VERIFY_VIEWPORTS;
  const timeoutMs = options.timeoutMs ?? 30000;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-verify-'));
  const profileDir = path.join(tmpDir, 'browser-profile');
  const scenarios: VerifyScenarioResult[] = [];

  const isTimeoutError = (err: Error | undefined): boolean => {
    if (!err) return false;
    return (err as NodeJS.ErrnoException).code === 'ETIMEDOUT' || err.message.includes('ETIMEDOUT');
  };

  try {
    for (let themeIdx = 0; themeIdx < themes.length; themeIdx++) {
      const theme = themes[themeIdx];
      const hostThemeVars = lookupHostVars(theme);
      const rawSlug = theme.replace(/[^a-zA-Z0-9_-]+/g, '_');
      let slugStart = 0;
      let slugEnd = rawSlug.length;
      while (slugStart < slugEnd && rawSlug[slugStart] === '_') slugStart++;
      while (slugEnd > slugStart && rawSlug[slugEnd - 1] === '_') slugEnd--;
      const safeThemeSlug = rawSlug.slice(slugStart, slugEnd) || 'theme';
      for (const dir of dirs) {
        const htmlPath = path.join(tmpDir, `fixture-${themeIdx}-${safeThemeSlug}-${dir}.html`);
        const html = buildVerifyFixtureHtml(compiledCss, templates, {
          theme,
          dir,
          attribute: options.attribute,
          hostThemeVars,
        });
        fs.writeFileSync(htmlPath, html, 'utf8');
        const fileUrl = pathToFileURL(htmlPath).href;

        for (const viewport of viewports) {
          const browserArgs = [
            '--headless=new',
            '--disable-gpu',
            '--no-sandbox',
            '--disable-dev-shm-usage',
            '--no-first-run',
            '--disable-extensions',
            '--disable-background-networking',
            '--disable-default-apps',
            `--user-data-dir=${profileDir}`,
            `--window-size=${viewport.width},${viewport.height}`,
            '--virtual-time-budget=1500',
            '--dump-dom',
            fileUrl,
          ];
          const spawnOpts = {
            encoding: 'utf8' as const,
            timeout: timeoutMs,
            maxBuffer: 8 * 1024 * 1024,
          };
          let proc = spawnSync(browserPath, browserArgs, spawnOpts);
          // Retry a single cold-start ETIMEDOUT once (e.g. first browser launch on CI/Windows, #164.1)
          if (isTimeoutError(proc.error)) {
            proc = spawnSync(browserPath, browserArgs, spawnOpts);
          }

          if (proc.error) {
            scenarios.push({
              theme,
              dir,
              viewport,
              ok: false,
              horizontalOverflowPx: 0,
              bodyBackground: 'unknown',
              transparentSurface: true,
              zeroSizeTemplates: [],
              checkedTemplates: 0,
              error: proc.error.message,
            });
            continue;
          }

          const parsed = parseVerifyProbeDom(proc.stdout ?? '');
          if (!parsed) {
            scenarios.push({
              theme,
              dir,
              viewport,
              ok: false,
              horizontalOverflowPx: 0,
              bodyBackground: 'unknown',
              transparentSurface: true,
              zeroSizeTemplates: [],
              checkedTemplates: 0,
              error: 'Headless browser did not emit probe results.',
            });
            continue;
          }

          const ok =
            parsed.horizontalOverflowPx <= 1 &&
            !parsed.transparentSurface &&
            parsed.zeroSizeTemplates.length === 0;

          scenarios.push({
            theme,
            dir,
            viewport,
            ok,
            ...parsed,
          });
        }
      }
    }
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignore transient Windows file-lock errors on temporary browser profile cleanup
    }
  }

  return {
    ok: scenarios.length > 0 && scenarios.every((s) => s.ok),
    browserPath,
    scenarios,
  };
}
