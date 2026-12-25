import fs from 'node:fs';
import path from 'node:path';
import type { StarfallLintConfig } from '../core/linter.js';

export interface StarfallEntryConfig {
  name?: string;
  templates?: string[];
  content?: string[];
  out: string;
  types?: string;
  minify?: boolean;
  sourceMap?: boolean;
  treeShakeTemplates?: boolean;
}

export interface StarfallConfig {
  attribute?: string;
  templates?: string[];
  content?: string[];
  out?: string;
  types?: string;
  minify?: boolean;
  sourceMap?: boolean;
  includeReset?: boolean;
  includeTheme?: boolean;
  includeDefaultDarkTheme?: boolean;
  autoMotionReduce?: boolean;
  rtlSelector?: 'dir-pseudo' | 'attr' | 'both';
  prependLayers?: string[];
  layers?: string[];
  treeShakeStdlib?: boolean;
  treeShakeTemplates?: boolean;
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

  if (!fs.existsSync(candidate)) {
    if (explicitPath) {
      throw new Error(`Starfall config file not found: ${explicitPath}`);
    }
    return { config: {} };
  }

  const raw = fs.readFileSync(candidate, 'utf8');
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Invalid Starfall config in ${candidate}: expected a JSON object.`);
  }

  return {
    config: parsed as StarfallConfig,
    configPath: candidate,
  };
}
