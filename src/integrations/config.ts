import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { StarfallBudgetLimits } from '../core/budget.js';
import type { StarfallLintConfig } from '../core/linter.js';
import { isUnsafeKey } from '../core/theme.js';
import type { StarfallContrastPair } from '../core/types.js';

export interface StarfallEntryConfig {
  name?: string;
  templates?: string[];
  content?: string[];
  out: string;
  types?: string;
  minify?: boolean;
  sourceMap?: boolean | 'inline';
  sourceMapIncludeContent?: boolean;
  treeShakeTemplates?: boolean;
  safelist?: string[];
  contrastIgnoreSelectors?: string[];
  budget?: StarfallBudgetLimits;
}

export interface StarfallAuditTokensConfig {
  allowFiles?: string[];
  exactOnly?: boolean;
  categories?: Array<'color' | 'space' | 'radius' | 'text'>;
}

export interface StarfallAuditConfig {
  tokens?: StarfallAuditTokensConfig;
}

export interface StarfallVerifyConfig {
  /** Per-scenario headless browser timeout in milliseconds (`starfall verify`, default: 30000). */
  timeoutMs?: number;
  /** Optional explicit Chrome/Edge/Chromium executable path for `starfall verify`. */
  browser?: string;
}

export interface StarfallConfig {
  $schema?: string;
  attribute?: string;
  templates?: string[];
  content?: string[];
  out?: string;
  types?: string;
  /** Emit `declare module 'starfallcss/helper'` augmentation from `starfall types` (`#150`). Defaults to true. */
  augmentHelper?: boolean;
  /** Emit `declare global` JSX `HTMLAttributes` augmentation from strict `.d.ts` typegen. Defaults to true. */
  augmentJsx?: boolean;
  minify?: boolean;
  sourceMap?: boolean | 'inline';
  sourceMapIncludeContent?: boolean;
  includeReset?: boolean;
  includeHiddenReset?: boolean;
  includeFocusReset?: boolean;
  includeScriptLineHeight?: boolean;
  includeInterpolateSize?: boolean;
  includeTheme?: boolean;
  includeDefaultDarkTheme?: boolean;
  autoMotionReduce?: boolean;
  rtlSelector?: 'dir-pseudo' | 'attr' | 'both';
  prependLayers?: string[];
  layers?: string[];
  treeShakeStdlib?: boolean;
  treeShakeTemplates?: boolean;
  safelist?: string[];
  /** Inline map of host CSS custom properties OR relative path to a `.json`/`.js`/`.cjs`/`.mjs` palette module (`#129`). */
  contrastThemes?: Record<string, Record<string, string>> | string;
  /** External `.json`, `.js`, `.cjs`, or `.mjs` palette module for multi-theme WCAG contrast checking (`#129`). */
  contrastThemesFile?: string;
  /** Declarative foreground/background token or color pairs audited across all themes (`#129`). */
  contrastPairs?: StarfallContrastPair[];
  /** Selector names or `*` globs exempted from `SF_TEMPLATE_CONTRAST` checks (`#155`). */
  contrastIgnoreSelectors?: string[];
  budget?: StarfallBudgetLimits;
  audit?: StarfallAuditConfig;
  verify?: StarfallVerifyConfig;
  entries?: StarfallEntryConfig[];
  lint?: StarfallLintConfig;
}

export interface LoadedStarfallConfig {
  config: StarfallConfig;
  configPath?: string;
}

/**
 * Loads `starfall.config.json` from `rootDir` (or an explicit `explicitPath`),
 * returning `{ config: {} }` when no config file exists.
 */
export function loadStarfallConfig(rootDir: string, explicitPath?: string): LoadedStarfallConfig {
  const candidate = explicitPath
    ? path.resolve(rootDir, explicitPath)
    : path.resolve(rootDir, 'starfall.config.json');

  let raw: string;
  try {
    raw = fs.readFileSync(candidate, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      if (explicitPath) {
        throw new Error(`Starfall config file not found: ${explicitPath}`, { cause: err });
      }
      return { config: {} };
    }
    throw err;
  }

  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Invalid Starfall config in ${candidate}: expected a JSON object.`);
  }

  return {
    config: parsed as StarfallConfig,
    configPath: candidate,
  };
}

function normalizeThemePaletteMap(
  raw: unknown,
  sourceLabel: string
): Record<string, Record<string, string>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(
      `Invalid contrastThemes in ${sourceLabel}: expected an object mapping theme names to token/variable maps.`
    );
  }
  const outer = new Map<string, Record<string, string>>();
  for (const [themeName, vars] of Object.entries(raw as Record<string, unknown>)) {
    if (isUnsafeKey(themeName)) continue;
    if (!vars || typeof vars !== 'object' || Array.isArray(vars)) continue;
    const inner = new Map<string, string>();
    for (const [varName, varVal] of Object.entries(vars as Record<string, unknown>)) {
      if (isUnsafeKey(varName) || typeof varVal !== 'string') continue;
      inner.set(varName, varVal);
    }
    if (inner.size > 0) {
      outer.set(themeName, Object.fromEntries(inner));
    }
  }
  return Object.fromEntries(outer);
}

/**
 * Returns the resolved absolute path to an external `contrastThemesFile` (or string `contrastThemes`)
 * when configured, so bundlers and `--watch` mode can register it as a watched dependency (`#129`).
 */
export function getContrastThemesFilePath(
  config: Pick<StarfallConfig, 'contrastThemes' | 'contrastThemesFile'>,
  rootDir: string
): string | undefined {
  const fileRef =
    typeof config.contrastThemes === 'string' ? config.contrastThemes : config.contrastThemesFile;
  return fileRef ? path.resolve(rootDir, fileRef) : undefined;
}

/**
 * Resolves `contrastThemes` and/or `contrastThemesFile` (`.json`, `.js`, `.cjs`, `.mjs`)
 * into a validated `Record<string, Record<string, string>>` map (`#129`).
 */
export function resolveContrastThemes(
  config: Pick<StarfallConfig, 'contrastThemes' | 'contrastThemesFile'>,
  rootDir: string,
  explicitOverride?: Record<string, Record<string, string>>
): Record<string, Record<string, string>> | undefined {
  if (explicitOverride) return explicitOverride;

  const fileRef =
    typeof config.contrastThemes === 'string' ? config.contrastThemes : config.contrastThemesFile;
  const inlineThemes =
    config.contrastThemes && typeof config.contrastThemes === 'object'
      ? config.contrastThemes
      : undefined;

  if (!fileRef && !inlineThemes) return undefined;

  const merged = new Map<string, Record<string, string>>();

  if (fileRef) {
    const absPath = path.resolve(rootDir, fileRef);
    const ext = path.extname(absPath).toLowerCase();
    let loadedRaw: unknown;
    if (ext === '.json') {
      const content = fs.readFileSync(absPath, 'utf8');
      loadedRaw = JSON.parse(content) as unknown;
    } else if (ext === '.js' || ext === '.cjs' || ext === '.mjs') {
      const req = createRequire(import.meta.url);
      const mod = req(absPath) as Record<string, unknown>;
      loadedRaw =
        mod && typeof mod === 'object' && 'default' in mod && mod.default !== undefined
          ? mod.default
          : mod && typeof mod === 'object' && 'contrastThemes' in mod
            ? mod.contrastThemes
            : mod;
    } else {
      const content = fs.readFileSync(absPath, 'utf8');
      loadedRaw = JSON.parse(content) as unknown;
    }

    const fromFile = normalizeThemePaletteMap(loadedRaw, fileRef);
    for (const [k, v] of Object.entries(fromFile)) {
      merged.set(k, v);
    }
  }

  if (inlineThemes) {
    const fromInline = normalizeThemePaletteMap(inlineThemes, 'starfall.config.json');
    for (const [k, v] of Object.entries(fromInline)) {
      merged.set(k, v);
    }
  }

  return merged.size > 0 ? Object.fromEntries(merged) : undefined;
}
