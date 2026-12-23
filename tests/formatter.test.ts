import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileStarfall } from '../src/core/compiler.js';
import { formatStarfall, formatUnifiedDiff } from '../src/core/formatter.js';
import { runCli } from '../src/integrations/cli.js';
import { collectProjectFiles, isStarfallTemplateFile } from '../src/integrations/fs-scan.js';

describe('Starfall Formatter (`formatStarfall` & `starfall format`)', () => {
  it('formats indentation, braces, directives, pipe filters, hex colors, and blank lines cleanly', () => {
    const messy = `
//Demo header
@import   "starfall:ui" ;

@theme{
$color.primary : #6366F1 ;
  $color.accent:#2AD6EE;
}
@template   hero-card( pad : 6 , radius:xl )   extends   ui-card{
@block surface{@parent;background:$color.surface|alpha(80%);border-color:($color.primary|alpha(40%));}


@slot header { @apply row between center | gap:2; }
@state hover { transform: translateY(-2px); }
}
@template compact-card(pad:3) extends hero-card {}
`;

    const expected = `// Demo header
@import "starfall:ui";

@theme {
  $color.primary: #6366f1;
  $color.accent: #2ad6ee;
}

@template hero-card(pad: 6, radius: xl) extends ui-card {
  @block surface {
    @parent;
    background: $color.surface | alpha(80%);
    border-color: ($color.primary | alpha(40%));
  }

  @slot header {
    @apply row between center | gap:2;
  }

  @state hover {
    transform: translateY(-2px);
  }
}

@template compact-card(pad: 3) extends hero-card {}
`;

    const res = formatStarfall(messy);
    expect(res.verified).toBe(true);
    expect(res.changed).toBe(true);
    expect(res.output).toBe(expected);

    // Formatting again must be strictly idempotent
    const second = formatStarfall(res.output);
    expect(second.changed).toBe(false);
    expect(second.output).toBe(expected);
  });

  it('preserves string literals, URLs, comments, and ignore directives verbatim', () => {
    const src = `// Leading comment
@template badge {
  content: "Keep #AABBCC | untouched // not-a-comment";
  background-image: url(https://example.com/a|b#FFF.png); // inline note
  // starfall-format-ignore
  border:    1px   solid   #AABBCC;
  // starfall-format-ignore-start
  box-shadow:   0   2px   8px   #112233;
  // starfall-format-ignore-end
}
`;

    const res = formatStarfall(src);
    expect(res.verified).toBe(true);
    expect(res.output).toContain('content: "Keep #AABBCC | untouched // not-a-comment";');
    expect(res.output).toContain(
      'background-image: url(https://example.com/a|b#FFF.png); // inline note'
    );
    expect(res.output).toContain('  border:    1px   solid   #AABBCC;');
    expect(res.output).toContain('  box-shadow:   0   2px   8px   #112233;');

    // Idempotent even with ignore directives
    expect(formatStarfall(res.output).output).toBe(res.output);
  });

  it('formats every .sf.css file in demo/ idempotently with identical compiled CSS', () => {
    const demoDir = path.resolve(process.cwd(), 'demo');
    const files = collectProjectFiles([demoDir], isStarfallTemplateFile);
    expect(files.length).toBeGreaterThanOrEqual(11);

    for (const file of files) {
      const original = fs.readFileSync(file, 'utf8');
      const first = formatStarfall(original, { verifySafety: true });
      expect(first.verified).toBe(true);

      // Idempotence check
      const second = formatStarfall(first.output, { verifySafety: true });
      expect(second.output).toBe(first.output);
      expect(second.changed).toBe(false);

      // Compiled CSS equivalence check (normalize whitespace & hex case only)
      const normCss = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
      const cssBefore = normCss(compileStarfall(original).css);
      const cssAfter = normCss(compileStarfall(first.output).css);
      expect(cssAfter).toBe(cssBefore);
    }
  });

  it('supports `starfall format` CLI with --check, --diff, --json, and in-place writes', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-fmt-cli-'));
    try {
      const target = path.join(tmp, 'styles.sf.css');
      fs.writeFileSync(target, '@template box{padding:$space.4;color:#ABCDEF;}\n', 'utf8');

      // --check fails with exit code 1 before formatting
      expect(runCli(['format', '--check', target], tmp)).toBe(1);

      // --diff returns exit code 1 without modifying the file
      expect(runCli(['format', '--diff', target], tmp)).toBe(1);
      expect(fs.readFileSync(target, 'utf8')).toContain('#ABCDEF');

      // formatUnifiedDiff emits standard hunk headers
      const diff = formatUnifiedDiff(
        'styles.sf.css',
        '@template box{padding:$space.4;color:#ABCDEF;}\n',
        formatStarfall('@template box{padding:$space.4;color:#ABCDEF;}\n').output
      );
      expect(diff).toContain('--- a/styles.sf.css');
      expect(diff).toContain('+++ b/styles.sf.css');

      // In-place write formats and exits 0
      expect(runCli(['format', target], tmp)).toBe(0);
      expect(fs.readFileSync(target, 'utf8')).toBe(
        '@template box {\n  padding: $space.4;\n  color: #abcdef;\n}\n'
      );

      // --check now exits 0
      expect(runCli(['format', '--check', '--json', target], tmp)).toBe(0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
