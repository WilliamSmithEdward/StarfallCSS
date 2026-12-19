import { describe, expect, it } from 'vitest';
import { parseStarfall, stripComments } from '../src/core/parser.js';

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
});
