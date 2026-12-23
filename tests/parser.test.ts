import { describe, expect, it } from 'vitest';
import { compileStarfall } from '../src/core/compiler.js';
import { convertTailwindMarkup } from '../src/core/converter.js';
import { evaluateValueExpression } from '../src/core/filters.js';
import { highlightStarfallCode } from '../demo/app/highlight.js';
import { parseStarfall, stripComments } from '../src/core/parser.js';
import { explainStarfall } from '../src/core/typegen.js';

describe('Starfall Parser', () => {
  it('strips line and block comments without breaking https:// URLs', () => {
    const input = `
      // Line comment
      /* Block comment */
      @template hero {
        background-image: url(https://example.com/stars.png); // inline comment
      }
    `;
    const cleaned = stripComments(input);
    expect(cleaned).not.toContain('Line comment');
    expect(cleaned).not.toContain('Block comment');
    expect(cleaned).not.toContain('inline comment');
    expect(cleaned).toContain('url(https://example.com/stars.png);');
  });

  it('parses @theme default and dark blocks including nested token groups', () => {
    const ast = parseStarfall(`
      @theme {
        $color.primary: #6366f1;
        radius {
          card: 1.25rem;
        }
      }
      @theme dark {
        $color.bg: #050811;
      }
    `);

    expect(ast.themes).toHaveLength(2);
    expect(ast.themes[0].mode).toBe('default');
    expect(ast.themes[0].tokens['color.primary']).toBe('#6366f1');
    expect(ast.themes[0].tokens['radius.card']).toBe('1.25rem');
    expect(ast.themes[1].mode).toBe('dark');
    expect(ast.themes[1].tokens['color.bg']).toBe('#050811');
  });

  it('parses @template inheritance, parameters, @block, @parent, @variant, @state, @slot, and @macro', () => {
    const ast = parseStarfall(`
      @macro glow(color: $color.primary, size = 24px) {
        box-shadow: 0 0 $size ($color | alpha(35%));
      }

      @template card(pad: 6, radius = xl) {
        @use focusable;

        @block layout {
          @apply col gap:4;
          padding: $space(pad);
        }

        @block surface {
          background: $color.surface;
          border-radius: $radius(radius);
        }

        @variant tone {
          primary {
            border-color: $color.primary;
          }
          danger {
            border-color: $color.danger;
          }
        }

        @variant elevated {
          box-shadow: $shadow.lg;
        }

        @state hover {
          transform: translateY(-2px);
        }

        @slot header {
          @apply row between center;
        }
      }

      @template glass-card extends card {
        @block surface {
          @parent;
          @include glow($color.accent, 32px);
        }
      }
    `);

    expect(ast.diagnostics).toHaveLength(0);
    expect(ast.macros['glow'].params).toEqual([
      { name: 'color', defaultValue: '$color.primary' },
      { name: 'size', defaultValue: '24px' },
    ]);

    const card = ast.templates['card'];
    expect(card.params).toEqual([
      { name: 'pad', defaultValue: '6' },
      { name: 'radius', defaultValue: 'xl' },
    ]);
    expect(card.uses).toEqual(['focusable']);
    expect(card.blockOrder).toEqual(['layout', 'surface']);
    expect(card.variants).toHaveLength(3);
    expect(card.variants[0].group).toBe('tone');
    expect(card.variants[0].name).toBe('primary');
    expect(card.variants[2].group).toBeUndefined();
    expect(card.variants[2].name).toBe('elevated');
    expect(card.states[0].name).toBe('hover');
    expect(card.slots[0].target).toBe('header');

    const glass = ast.templates['glass-card'];
    expect(glass.extends).toBe('card');
    expect(glass.blocks['surface'].statements[0]).toEqual({ kind: 'parent' });
    expect(glass.blocks['surface'].statements[1]).toEqual({
      kind: 'include',
      name: 'glow',
      args: ['$color.accent', '32px'],
    });
  });

  it('handles escaped trailing backslashes, nested parens in @template/@macro defaults, whole-expression pipes, safe Vue/Svelte class boundaries, and @use trait state deduplication', () => {
    const sfSource = `
      @macro ring-fx(tint: $color.primary | alpha(25%)) {
        box-shadow: 0 0 0 2px $tint;
      }

      @template icon-sep {
        &::after {
          content: "\\\\"; // comment after escaped backslash string must still strip!
        }
        @state hover {
          opacity: 0.9;
        }
      }

      @template press-trait {
        @state hover {
          @parent;
          transform: translateY(-2px);
        }
      }

      @template card-shell(tint: $color.accent | alpha(30%), pad: 5) extends icon-sep {
        @use press-trait;
        padding: $space(pad);
        border: $space.0.5 solid $color.primary | alpha(30%);
        transition: 160ms cubic-bezier(0.2, 1, 0.3, 1) | for(opacity, transform);
        @include ring-fx();
      }
    `;

    const compiled = compileStarfall(sfSource);
    expect(compiled.diagnostics).toHaveLength(0);
    expect(compiled.layers.templates).toContain('content: "\\\\";');
    expect(compiled.layers.templates).not.toContain('comment after escaped backslash');
    expect(compiled.layers.templates).toContain(
      'border: var(--sf-space-0_5) solid color-mix(in oklab, var(--sf-color-primary) 30%, transparent);'
    );
    expect(compiled.layers.templates).toContain(
      'transition: opacity 160ms cubic-bezier(0.2, 1, 0.3, 1), transform 160ms cubic-bezier(0.2, 1, 0.3, 1);'
    );
    // Trait + parent @state hover deduplicated into a single :hover block with @parent spliced cleanly
    const hoverMatches = compiled.layers.templates.match(/\[data-sf~="card-shell"\]:hover/g) ?? [];
    expect(hoverMatches).toHaveLength(1);
    expect(compiled.layers.templates).toContain('opacity: 0.9;');
    expect(compiled.layers.templates).toContain('transform: translateY(-2px);');

    // Whole-expression pipe filter check
    expect(
      evaluateValueExpression('160ms cubic-bezier(0.2, 1, 0.3, 1) | for(opacity, transform)')
    ).toBe(
      'opacity 160ms cubic-bezier(0.2, 1, 0.3, 1), transform 160ms cubic-bezier(0.2, 1, 0.3, 1)'
    );

    // convertTailwindMarkup ignores Vue `:class`, `data-class`, and Svelte `class="flex {extra}"`
    const vueSvelteSample = `<div :class="open ? 'flex' : 'hidden'" data-class="flex p-4" class="flex items-center p-4"><span class="flex {dynamicCls}">Hi</span></div>`;
    const migrated = convertTailwindMarkup(vueSvelteSample);
    expect(migrated.convertedAttributes).toBe(1);
    expect(migrated.code).toContain(`:class="open ? 'flex' : 'hidden'"`);
    expect(migrated.code).toContain(`data-class="flex p-4"`);
    expect(migrated.code).toContain(`class="flex {dynamicCls}"`);
    expect(migrated.code).toContain(`data-sf="row center | pad:4"`);

    // highlightStarfallCode preserves https:// URLs while highlighting trailing // comments
    const hl = highlightStarfallCode('background: url(https://example.com/bg.png); // sky');
    expect(hl).toContain('url(https://example.com/bg.png);');
    expect(hl).toContain('<span class="hl-comment">// sky</span>');

    // explainStarfall does not false-positive suggest unrelated tokens just because prefix: matches
    const unk = explainStarfall('text:zzzzz bg:99999');
    expect(unk[0].layer).toBe('unknown');
    expect(unk[0].suggestion).toBeUndefined();
    expect(unk[1].layer).toBe('unknown');
    expect(unk[1].suggestion).toBeUndefined();
  });

  it('preserves unquoted protocol-relative url(//...) in stripComments and retains incomplete unclosed block bodies', () => {
    const stripped = stripComments(
      'background: url(//cdn.example.com/bg.png); // trailing comment\ncolor: red;'
    );
    expect(stripped).toContain('url(//cdn.example.com/bg.png);');
    expect(stripped).not.toContain('trailing comment');
    expect(stripped).toContain('color: red;');

    const incompleteAst = parseStarfall('@template draft { color: red');
    expect(incompleteAst.templates['draft']?.baseStatements).toEqual([
      { kind: 'declaration', property: 'color', value: 'red' },
    ]);
  });
});
