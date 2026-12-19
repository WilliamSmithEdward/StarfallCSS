import fs from 'node:fs';
import path from 'node:path';
import { compileStarfall } from '../core/compiler.js';
import type { CompileOptions } from '../core/types.js';

export interface StarfallPostcssOptions extends CompileOptions {
  templates?: string[];
}

export interface MinimalPostcssRoot {
  toString(): string;
  walkAtRules(name: string, callback: (rule: { replaceWith(css: string): void }) => void): void;
}

/**
 * PostCSS plugin for StarfallCSS.
 * Replaces `@starfall;` directives with compiled Starfall `@layer` CSS.
 */
export function starfallPostcss(options: StarfallPostcssOptions = {}) {
  return {
    postcssPlugin: 'postcss-starfallcss',
    Once(root: MinimalPostcssRoot) {
      root.walkAtRules('starfall', (atRule) => {
        const templateSource = (options.templates ?? [])
          .map((p) => {
            const abs = path.resolve(process.cwd(), p);
            return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
          })
          .join('\n\n');

        const result = compileStarfall(templateSource, options);
        atRule.replaceWith(result.css);
      });
    },
  };
}

starfallPostcss.postcss = true;
