import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  compileStarfall,
  convertTailwindMarkup,
  evaluateValueExpression,
  expandGroupedTokens,
  extractTokensFromContent,
  fixStarfallAttribute,
  fromTailwind,
  generateStarfallTypes,
  parseStarfall,
  resolveUtilityToken,
  stripComments,
  tokenizeAttributeValue,
  validateStarfallAttribute,
} from '../src/index.js';
import { parseSlotTargetAndRequired } from '../src/core/parser/statements.js';

const RUNS = Math.max(100, Number(process.env.STARFALL_PROPERTY_RUNS ?? 200) || 200);

describe('Property-based parser and compiler fuzzing', () => {
  it('never throws on arbitrary strings across Starfall CSS, attribute, filter, and Tailwind parsers', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 250 }), (input) => {
        const stripped = stripComments(input);
        expect(typeof stripped).toBe('string');

        const ast = parseStarfall(input);
        expect(Array.isArray(ast.templateOrder)).toBe(true);
        expect(Array.isArray(ast.diagnostics)).toBe(true);

        const tokens = tokenizeAttributeValue(input);
        expect(Array.isArray(tokens)).toBe(true);
        expect(Array.isArray(expandGroupedTokens(input))).toBe(true);

        const extracted = extractTokensFromContent(input);
        expect(extracted).toBeInstanceOf(Set);

        expect(typeof evaluateValueExpression(input)).toBe('string');
        resolveUtilityToken(input);

        const tw = fromTailwind(input);
        expect(typeof tw.attribute).toBe('string');
        const migrated = convertTailwindMarkup(input);
        expect(typeof migrated.code).toBe('string');
      }),
      { numRuns: RUNS }
    );
  }, 120_000);

  it('never throws on arbitrary template and attribute inputs in compile, validate, and fix', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 160 }), fc.string({ maxLength: 120 }), (source, attr) => {
        const compiled = compileStarfall(source, { tokens: tokenizeAttributeValue(attr) });
        expect(typeof compiled.css).toBe('string');
        expect(Array.isArray(compiled.diagnostics)).toBe(true);

        const typegen = generateStarfallTypes(source);
        const validation = validateStarfallAttribute(attr, typegen);
        expect(Array.isArray(validation)).toBe(true);

        const fixed = fixStarfallAttribute(attr, typegen);
        expect(typeof fixed.fixed).toBe('string');
      }),
      { numRuns: RUNS }
    );
  }, 120_000);

  it('handles adversarial whitespace in slot targets, @contains, and @interface @require in linear time', () => {
    expect(parseSlotTargetAndRequired('required title')).toEqual({
      target: 'title',
      required: true,
    });
    expect(parseSlotTargetAndRequired('title required')).toEqual({
      target: 'title',
      required: true,
    });
    expect(parseSlotTargetAndRequired('REQUIRED   header > span')).toEqual({
      target: 'header > span',
      required: true,
    });
    expect(parseSlotTargetAndRequired('required')).toEqual({
      target: 'required',
      required: false,
    });
    expect(parseSlotTargetAndRequired('required-icon')).toEqual({
      target: 'required-icon',
      required: false,
    });
    expect(parseSlotTargetAndRequired('is-required')).toEqual({
      target: 'is-required',
      required: false,
    });

    const spaces = ' '.repeat(50_000);
    const start = performance.now();
    expect(parseSlotTargetAndRequired(`required ${spaces}a`)).toEqual({
      target: 'a',
      required: true,
    });
    expect(parseSlotTargetAndRequired(`a${spaces}b`)).toEqual({
      target: `a${spaces}b`,
      required: false,
    });
    expect(parseSlotTargetAndRequired(`a${spaces}required`)).toEqual({
      target: 'a',
      required: true,
    });

    const source = `
      @interface Panel {
        @slot body;
        @require min-height: 0${spaces}on @slot body;
        @require overflow:${spaces}hidden${spaces}x;
      }
      @template card implements Panel {
        @contains required${spaces}@body;
        @cq(min-width: 20rem) {
          @slot required${spaces}body { min-height: 0; }
        }
      }
    `;
    const compiled = compileStarfall(source);
    expect(typeof compiled.css).toBe('string');
    const elapsedMs = performance.now() - start;
    expect(elapsedMs).toBeLessThan(2000);
  });
});
