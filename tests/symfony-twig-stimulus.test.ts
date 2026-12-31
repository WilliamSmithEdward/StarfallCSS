import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractElementContextAtLine, planRenameSymbol } from '../src/core/agent-tools.js';
import { compileStarfall } from '../src/core/compiler.js';
import { convertTailwindMarkup } from '../src/core/converter.js';
import { auditMarkupDuplicates } from '../src/core/dry/audits.js';
import {
  extractCheckableSpans,
  extractDynamicSfWarnings,
  extractTokensFromContent,
} from '../src/core/extractor.js';
import {
  lintDeadClasses,
  lintMarkupForbiddenClasses,
  lintTemplateSlotContracts,
  lintUnusedCssSelectors,
} from '../src/core/linter.js';
import { sfDialog, sfToast, sfTooltip } from '../src/helper/overlays.js';
import { runCli } from '../src/integrations/cli.js';
import {
  checkSymfonyAssetMapperPreflight,
  collectProjectFiles,
  isIgnoredProjectPath,
  isStarfallTemplateFile,
} from '../src/integrations/fs-scan.js';
import { starfallPostcss } from '../src/integrations/postcss.js';
import { starfallVite } from '../src/integrations/vite.js';
import { findDataSfAttributeAtPosition } from '../src/lsp/protocol.js';
import { StarfallLspServer } from '../src/lsp/server.js';
import { initStarfallRuntime } from '../src/runtime/index.js';

function captureConsole<T>(fn: () => T): { result: T; out: string; err: string } {
  const outLines: string[] = [];
  const errLines: string[] = [];
  const origLog = console.log;
  const origErr = console.error;
  const origWarn = console.warn;
  console.log = (...args: unknown[]) => outLines.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => errLines.push(args.map(String).join(' '));
  console.warn = (...args: unknown[]) => errLines.push(args.map(String).join(' '));
  try {
    const result = fn();
    return { result, out: outLines.join('\n'), err: errLines.join('\n') };
  } finally {
    console.log = origLog;
    console.error = origErr;
    console.warn = origWarn;
  }
}

describe('Symfony, Twig, Stimulus, and Turbo integration', () => {
  it('extracts Twig expressions, shorthand ternaries, matching quotes, Symfony UX Twig Components, and PHP FormBuilder arrays while ignoring Twig comments', () => {
    const twig = `
{# <div data-sf="commented-card | pad:12">Ignored</div> #}
<article
  data-controller="modal"
  data-action="click->modal#open"
  data-sf="sym-card {{ is_featured ? 'featured' }} {% if role == "admin" %}danger{% endif %} | pad:6"
>
  <button data-sf="sym-btn {{ active ? "primary" : "ghost" }} {{ user.role == 'admin' ? 'sm' }}">
    Save
  </button>
</article>

<div {{ attributes.defaults({
  'data-sf': 'sym-panel '
    ~ (elevated ? 'raised'),
  'data-sf-slot': '@body'
}) }}>
  {{ form_widget(form.title, { attr: { 'data-sf': 'sym-input | w:full' } }) }}
</div>
`;

    const php = `<?php
$builder->add('email', EmailType::class, [
    'attr' => [
        'data-sf' => $hasError
            ? 'sym-input invalid | px:4'
            : 'sym-input '
            . 'sm',
        'data-sf-slot' => '@field',
    ],
    'label_attr' => ['data-sf' => 'text:sm font:semibold'],
]);

switch ($attrName) {
    case 'data-sf':
        return 'not-a-starfall-token';
}
`;

    const tokens = extractTokensFromContent(`${twig}\n${php}`);
    // Twig HTML attributes (including shorthand ternary & matching nested quotes)
    expect(tokens.has('sym-card')).toBe(true);
    expect(tokens.has('featured')).toBe(true);
    expect(tokens.has('danger')).toBe(true);
    expect(tokens.has('pad:6')).toBe(true);
    expect(tokens.has('sym-btn')).toBe(true);
    expect(tokens.has('primary')).toBe(true);
    expect(tokens.has('ghost')).toBe(true);
    expect(tokens.has('sm')).toBe(true);
    // Shorthand ternary condition literal (`'admin'`) and Twig comment must NOT leak
    expect(tokens.has('admin')).toBe(false);
    expect(tokens.has('commented-card')).toBe(false);
    expect(tokens.has('pad:12')).toBe(false);
    // Twig Component `attributes.defaults` + `form_widget` + multi-line `~`
    expect(tokens.has('sym-panel')).toBe(true);
    expect(tokens.has('raised')).toBe(true);
    expect(tokens.has('@body')).toBe(true);
    expect(tokens.has('sym-input')).toBe(true);
    expect(tokens.has('w:full')).toBe(true);
    // PHP FormBuilder arrays + multi-line `.` concat + `data-sf-slot`
    expect(tokens.has('invalid')).toBe(true);
    expect(tokens.has('px:4')).toBe(true);
    expect(tokens.has('@field')).toBe(true);
    expect(tokens.has('text:sm')).toBe(true);
    expect(tokens.has('font:semibold')).toBe(true);
    // `case 'data-sf':` in switch must NOT be scanned as an attribute value
    expect(tokens.has('not-a-starfall-token')).toBe(false);

    // Tree-shaking keeps Twig Component & PHP FormBuilder templates and drops commented-out templates
    const sfCss = `
@template sym-card { padding: 12px; @variant featured { border-color: $color.brand; } }
@template sym-panel { padding: 16px; @slot @body { display: grid; } }
@template sym-input { padding: 8px; }
@template commented-card { padding: 24px; }
`;
    const compiled = compileStarfall(sfCss, {
      treeShakeTemplates: true,
      content: [twig, php],
    });
    expect(compiled.emittedTemplates).toContain('sym-card');
    expect(compiled.emittedTemplates).toContain('sym-panel');
    expect(compiled.emittedTemplates).toContain('sym-input');
    expect(compiled.emittedTemplates).not.toContain('commented-card');
  });

  it('validates Twig and PHP FormBuilder keyed attributes via starfall check without false positives on shorthand ternaries', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-symfony-check-'));
    try {
      fs.mkdirSync(path.join(tmp, 'templates'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'src', 'Form'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'assets', 'controllers'), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, 'assets', 'app.sf.css'),
        `
@template sym-btn {
  padding: 8px 16px;
  @variant primary { background: $color.brand; color: $color.on-brand; }
  @variant danger { background: #b91c1c; color: #ffffff; }
}
@template sym-input { padding: 8px; border: 1px solid $color.border; }
`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'templates', 'form.html.twig'),
        `{# <button data-sf="nonexistent-comment-tpl">Skip</button> #}
<button data-sf="sym-btn {{ user.role == 'admin' ? 'danger' }} {{ active ? "primary" : "danger" }}">
  Submit
</button>
<div {{ attributes.defaults({ 'data-sf': 'sym-input | w:full' }) }}></div>
`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'src', 'Form', 'ProfileType.php'),
        `<?php
$builder->add('name', TextType::class, [
    'attr' => ['data-sf' => 'sym-input | w:full'],
]);
`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'assets', 'controllers', 'modal_controller.ts'),
        `export default class {
  declare element: HTMLElement;
  toggle(active: boolean) {
    this.element.dataset.sf = active ? 'sym-btn primary' : 'sym-btn danger';
  }
}
`,
        'utf8'
      );

      const okCheck = captureConsole(() => runCli(['check', '--json'], tmp));
      expect(okCheck.result).toBe(0);
      const okJson = JSON.parse(okCheck.out) as { ok: boolean; diagnostics: unknown[] };
      expect(okJson.ok).toBe(true);
      expect(okJson.diagnostics).toEqual([]);

      // Introduce a typo inside PHP FormBuilder array -> `starfall check` catches it!
      fs.writeFileSync(
        path.join(tmp, 'src', 'Form', 'ProfileType.php'),
        `<?php
$builder->add('name', TextType::class, [
    'attr' => ['data-sf' => 'sym-inptu | w:full'],
]);
`,
        'utf8'
      );
      const badCheck = captureConsole(() => runCli(['check', '--json'], tmp));
      expect(badCheck.result).toBe(1);
      const badJson = JSON.parse(badCheck.out) as {
        ok: boolean;
        diagnostics: Array<{ token?: string; suggestion?: string }>;
      };
      expect(badJson.ok).toBe(false);
      expect(
        badJson.diagnostics.some((d) => d.token === 'sym-inptu' && d.suggestion === 'sym-input')
      ).toBe(true);

      // Direct span extraction sanity check on matching double-quoted Twig attribute
      const spans = extractCheckableSpans(
        `<button data-sf="sym-btn {{ active ? "primary" : "danger" }}"></button>`
      );
      expect(spans).toHaveLength(1);
      expect(spans[0].attrValue).toContain('primary');
      expect(spans[0].attrValue).toContain('danger');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('recognizes Twig class expressions, Stimulus data-*-class hooks, and Twig comments in lint.unusedCssSelectors', () => {
    const sfCss = `
@layer sf.utilities {
  .twig-card { padding: 12px; }
  .is-active { font-weight: 700; }
  .is-wide { width: 100%; }
  .stim-open { display: block; }
  .admin { color: red; }
  .commented-only { color: gray; }
  .truly-dead { color: magenta; }
}
`;
    const twigMarkup = `
{# <div class="commented-only"></div> #}
<section
  data-controller="drawer"
  data-drawer-open-class="stim-open"
  class="twig-card {{ user.role == 'admin' ? "is-active" }} {% if wide %}is-wide{% endif %}"
></section>
`;
    const diags = lintUnusedCssSelectors([{ file: 'app.sf.css', content: sfCss }], [twigMarkup], {
      enabled: true,
    });
    const flagged = diags.map((d) => d.token);
    expect(flagged).toContain('.truly-dead');
    expect(flagged).toContain('.commented-only');
    // Condition string `'admin'` in Twig shorthand ternary must NOT count as a used CSS class
    expect(flagged).toContain('.admin');
    expect(flagged).not.toContain('.twig-card');
    expect(flagged).not.toContain('.is-active');
    expect(flagged).not.toContain('.is-wide');
    expect(flagged).not.toContain('.stim-open');
  });

  it('integrates sf.dialog, sf.tooltip, and sf.toast cleanly with Turbo Drive cache lifecycle', async () => {
    type Listener = (e: Event) => void;
    const docListeners = new Map<string, Set<Listener>>();
    const bodyChildren: Array<{ attrs: Map<string, string> }> = [];

    const makeMockEl = () => {
      const attrs = new Map<string, string>();
      const listeners = new Map<string, Set<Listener>>();
      let open = false;
      let returnValue = '';
      const el = {
        attrs,
        style: {} as Record<string, string>,
        textContent: '',
        type: '',
        children: [] as unknown[],
        onclick: null as (() => void) | null,
        get open() {
          return open;
        },
        get returnValue() {
          return returnValue;
        },
        set returnValue(v: string) {
          returnValue = v;
        },
        getAttribute(name: string) {
          return attrs.get(name) ?? null;
        },
        setAttribute(name: string, val: string) {
          attrs.set(name, val);
          if (name === 'open') open = true;
        },
        removeAttribute(name: string) {
          attrs.delete(name);
          if (name === 'open') open = false;
        },
        hasAttribute(name: string) {
          return attrs.has(name);
        },
        showModal() {
          open = true;
          attrs.set('open', '');
        },
        close(val?: string) {
          if (val !== undefined) returnValue = val;
          open = false;
          attrs.delete('open');
          for (const fn of listeners.get('close') ?? []) fn({} as Event);
        },
        addEventListener(type: string, fn: Listener) {
          const set = listeners.get(type) ?? new Set<Listener>();
          set.add(fn);
          listeners.set(type, set);
        },
        removeEventListener(type: string, fn: Listener) {
          listeners.get(type)?.delete(fn);
        },
        appendChild(child: unknown) {
          return child;
        },
        remove() {},
        querySelector() {
          return null;
        },
        querySelectorAll() {
          return [];
        },
      };
      return el;
    };

    const origDocument = globalThis.document;
    const mockBody = {
      querySelector: () => null,
      appendChild: (node: { attrs: Map<string, string> }) => {
        bodyChildren.push(node);
        return node;
      },
    };
    const mockDocument = {
      body: mockBody,
      createElement: () => makeMockEl(),
      addEventListener(type: string, fn: Listener) {
        const set = docListeners.get(type) ?? new Set<Listener>();
        set.add(fn);
        docListeners.set(type, set);
      },
      removeEventListener(type: string, fn: Listener) {
        docListeners.get(type)?.delete(fn);
      },
    };
    const dispatchDocEvent = (type: string) => {
      for (const fn of [...(docListeners.get(type) ?? [])]) {
        fn({ type } as Event);
      }
    };

    (globalThis as unknown as { document: unknown }).document = mockDocument;
    try {
      // 1. sf.toast stamps `data-turbo-temporary` on toast stack
      const toastHandle = sfToast({ title: 'Saved', duration: 0 });
      expect(bodyChildren.some((n) => n.attrs.has('data-turbo-temporary'))).toBe(true);
      toastHandle.dismiss();

      // 2. sf.dialog closes open modal on `turbo:before-cache` and unsubscribes on `destroy()`
      const dialogEl = makeMockEl();
      const ctrl = sfDialog(dialogEl as unknown as HTMLDialogElement);
      const openPromise = ctrl.open();
      expect(dialogEl.open).toBe(true);
      dispatchDocEvent('turbo:before-cache');
      expect(dialogEl.open).toBe(false);
      expect(await openPromise).toBe('turbo-cache');
      ctrl.destroy();
      expect(docListeners.get('turbo:before-cache')?.size ?? 0).toBe(0);

      // 3. sf.tooltip hides open tooltip on `turbo:before-cache` and cleans up its listener
      const btnEl = makeMockEl();
      sfTooltip(btnEl as unknown as Element, 'Copied!', { duration: 0 });
      expect(btnEl.getAttribute('data-tooltip-open')).toBe('true');
      dispatchDocEvent('turbo:before-cache');
      expect(btnEl.getAttribute('data-tooltip-open')).toBeNull();
      expect(docListeners.get('turbo:before-cache')?.size ?? 0).toBe(0);
    } finally {
      (globalThis as unknown as { document: unknown }).document = origDocument;
    }
  });

  it('supports starfall refactor rename across Twig hashes, PHP FormBuilder arrays, matching quotes, and Stimulus helpers', () => {
    const plan = planRenameSymbol({
      kind: 'template',
      oldName: 'old-card',
      newName: 'new-card',
      templateFiles: [
        {
          file: 'assets/app.sf.css',
          content: '@template old-card {\n  padding: 12px;\n  @slot @body { display: grid; }\n}\n',
        },
      ],
      markupFiles: [
        {
          file: 'templates/card.html.twig',
          content: [
            `<div data-sf="old-card {{ active ? "primary" : "ghost" }}"></div>`,
            `<div {{ attributes.defaults({ 'data-sf': 'old-card | pad:6' }) }}></div>`,
          ].join('\n'),
        },
        {
          file: 'src/Form/CardType.php',
          content: [
            `<?php`,
            `$builder->add('note', TextType::class, ['attr' => ['data-sf' => 'old-card | w:full']]);`,
            `switch ($k) { case 'data-sf': return 'old-card'; }`,
          ].join('\n'),
        },
        {
          file: 'assets/controllers/card_controller.ts',
          content: `sf.template('old-card', 'primary'); sf.set(this.element, 'old-card');`,
        },
      ],
    });

    const byFile = new Map(plan.files.map((f) => [f.file, f.after]));
    expect(byFile.get('assets/app.sf.css')).toContain('@template new-card');
    expect(byFile.get('templates/card.html.twig')).toContain(
      `data-sf="new-card {{ active ? "primary" : "ghost" }}"`
    );
    expect(byFile.get('templates/card.html.twig')).toContain(`'data-sf': 'new-card | pad:6'`);
    expect(byFile.get('src/Form/CardType.php')).toContain(`'data-sf' => 'new-card | w:full'`);
    // `case 'data-sf':` switch branch must stay untouched
    expect(byFile.get('src/Form/CardType.php')).toContain(`case 'data-sf': return 'old-card';`);
    expect(byFile.get('assets/controllers/card_controller.ts')).toBe(
      `sf.template('new-card', 'primary'); sf.set(this.element, 'new-card');`
    );

    const slotPlan = planRenameSymbol({
      kind: 'slot',
      oldName: 'old-slot',
      newName: 'new-slot',
      templateFiles: [
        { file: 'assets/app.sf.css', content: '@template c { @slot @old-slot { gap: 4px; } }\n' },
      ],
      markupFiles: [
        {
          file: 'templates/c.html.twig',
          content: `<div data-sf-slot="@old-slot"></div>\n<div {{ attributes.defaults({ 'data-sf-slot': '@old-slot' }) }}></div>`,
        },
        {
          file: 'src/Form/CType.php',
          content: `['attr' => ['data-sf-slot' => '@old-slot']]`,
        },
      ],
    });
    const slotFiles = new Map(slotPlan.files.map((f) => [f.file, f.after]));
    expect(slotFiles.get('templates/c.html.twig')).toContain('data-sf-slot="@new-slot"');
    expect(slotFiles.get('templates/c.html.twig')).toContain(`'data-sf-slot': '@new-slot'`);
    expect(slotFiles.get('src/Form/CType.php')).toContain(`'data-sf-slot' => '@new-slot'`);
  });

  it('handles Twig > expressions, attributes.defaults, and {# comments #} in markup linters and LSP', () => {
    // 1. Markup linters do not truncate opening tags at `{% if count > 0 %}` and recognize keyed `attributes.defaults`
    const twigTag = `<div {% if count > 0 %}data-open{% endif %} class="codicon" data-sf="sym-card"></div>`;
    const deadOnTag = lintDeadClasses(
      twigTag,
      'templates/card.html.twig',
      'data-sf',
      new Set(),
      new Set(),
      { templates: ['sym-card'], slots: [] },
      true
    );
    expect(deadOnTag).toEqual([]);

    const forbiddenOnTag = lintMarkupForbiddenClasses(
      twigTag,
      'templates/card.html.twig',
      'data-sf',
      ['codicon']
    );
    expect(forbiddenOnTag).toHaveLength(1);
    expect(forbiddenOnTag[0].token).toBe('codicon');

    const twigComponentTag = `<div {{ attributes.defaults({ 'data-sf': 'sym-card' }) }} class="unmatched-hook"></div>`;
    expect(
      lintDeadClasses(
        twigComponentTag,
        'templates/comp.html.twig',
        'data-sf',
        new Set(),
        new Set(),
        { templates: ['sym-card'], slots: [] },
        true
      )
    ).toEqual([]);

    // 2. `lintTemplateSlotContracts` ignores `{# ... #}` Twig comments even after prose apostrophes
    //    and does not treat `//` in HTML prose as a line comment
    const commentedContract = [
      `<p>User's notes // inline divider</p>`,
      `{# <section data-sf="panel"><span>Missing body</span></section> #}`,
      `<section data-sf="panel"><p>It's A // B</p><div data-sf="@body">Present</div></section>`,
    ].join('\n');
    expect(
      lintTemplateSlotContracts(
        commentedContract,
        'templates/panel.html.twig',
        'data-sf',
        [
          {
            name: 'panel',
            blocks: [],
            variants: [],
            slots: ['@body'],
            requiredSlots: ['@body'],
            vars: [],
            params: [],
          },
        ],
        true
      )
    ).toEqual([]);

    // 3. LSP finds cursor inside Twig hashes, PHP FormBuilder arrays, and matching-quote Twig attributes
    const twigLine = `<div {{ attributes.defaults({ 'data-sf': 'sym-card ' }) }}></div>`;
    const twigHit = findDataSfAttributeAtPosition(
      twigLine,
      { line: 0, character: twigLine.indexOf('sym-card') + 4 },
      'data-sf'
    );
    expect(twigHit?.attrValue).toBe('sym-card ');

    const phpLine = `'attr' => ['data-sf' => 'sym-card | w:full'],`;
    const phpHit = findDataSfAttributeAtPosition(
      phpLine,
      { line: 0, character: phpLine.indexOf('sym-card') + 4 },
      'data-sf'
    );
    expect(phpHit?.attrValue).toBe('sym-card | w:full');

    const quoteLine = `<button data-sf="sym-card {{ active ? "primary" : "ghost" }}"></button>`;
    const quoteHit = findDataSfAttributeAtPosition(
      quoteLine,
      { line: 0, character: quoteLine.indexOf('ghost') + 2 },
      'data-sf'
    );
    expect(quoteHit?.attrValue).toContain('ghost');

    // End-to-end LSP completion + go-to-definition inside a PHP FormBuilder array
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-lsp-symfony-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'app.sf.css'),
        `@template sym-card {\n  padding: 12px;\n  @variant elevated { box-shadow: none; }\n}\n`,
        'utf8'
      );
      const phpUri = `file:///${path.join(tmp, 'CardType.php').replace(/\\/g, '/')}`;
      const phpDoc = `<?php\n$form = ['attr' => ['data-sf' => 'sym-card ']];\n`;
      const server = new StarfallLspServer(tmp);
      server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
      server.handleMessage({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: { textDocument: { uri: phpUri, text: phpDoc } },
      });
      const compResp = server.handleMessage({
        jsonrpc: '2.0',
        id: 2,
        method: 'textDocument/completion',
        params: {
          textDocument: { uri: phpUri },
          position: { line: 1, character: 43 },
        },
      });
      const labels = (
        (compResp?.result as { items?: Array<{ label: string }> } | undefined)?.items ?? []
      ).map((i) => i.label);
      expect(labels).toContain('elevated');

      const defResp = server.handleMessage({
        jsonrpc: '2.0',
        id: 3,
        method: 'textDocument/definition',
        params: {
          textDocument: { uri: phpUri },
          position: { line: 1, character: 37 },
        },
      });
      const loc = defResp?.result as { uri?: string; range?: { start: { line: number } } } | null;
      expect(loc?.uri).toContain('app.sf.css');
      expect(loc?.range?.start.line).toBe(0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('ignores Symfony published public/ directories, skips unchanged build writes atomically, and fixes keyed Twig/PHP typos', () => {
    expect(isIgnoredProjectPath('public/assets/styles/app-abc123.sf.css')).toBe(true);
    expect(isIgnoredProjectPath('public/build/app.js')).toBe(true);
    expect(isIgnoredProjectPath('public/bundles/easyadmin/app.js')).toBe(true);
    expect(isIgnoredProjectPath('assets/vendor/@hotwired/stimulus/index.js')).toBe(true);
    expect(isIgnoredProjectPath('public/index.html')).toBe(false);
    expect(isIgnoredProjectPath('assets/styles/app.sf.css')).toBe(false);
    expect(isIgnoredProjectPath('../shared/Button.tsx')).toBe(false);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-assetmapper-'));
    try {
      fs.mkdirSync(path.join(tmp, 'styles'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'assets', 'styles'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'assets', 'controllers'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'assets', 'vendor', 'pkg'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'templates'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'src', 'Form'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'public', 'assets', 'styles'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'public', 'assets', 'controllers'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'public', 'build'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'public', 'bundles', 'ux'), { recursive: true });

      fs.writeFileSync(
        path.join(tmp, 'styles', 'app.sf.css'),
        `@template sym-card {\n  padding: $space.4;\n}\n`,
        'utf8'
      );
      // Fingerprinted published copies in public/assets, public/build, public/bundles must be ignored
      fs.writeFileSync(
        path.join(tmp, 'public', 'assets', 'styles', 'app-deadbeef.sf.css'),
        `@template leaked-public-tpl { color: red; }\n`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'public', 'assets', 'controllers', 'app-deadbeef.js'),
        `el.dataset.sf = 'bogus-public-token';\n`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'public', 'build', 'app.js'),
        `el.dataset.sf = 'bogus-build-token';\n`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'public', 'bundles', 'ux', 'app.js'),
        `el.dataset.sf = 'bogus-bundle-token';\n`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'assets', 'vendor', 'pkg', 'index.js'),
        `el.dataset.sf = 'bogus-vendor-token';\n`,
        'utf8'
      );
      // Plain public/index.html stays scanned
      fs.writeFileSync(
        path.join(tmp, 'public', 'index.html'),
        `<main data-sf="sym-card | pad:2"></main>\n`,
        'utf8'
      );
      // Twig hash + PHP FormBuilder typos for `starfall check --fix`
      const twigFile = path.join(tmp, 'templates', 'card.html.twig');
      fs.writeFileSync(
        twigFile,
        `<div {{ attributes.defaults({ 'data-sf': 'sym-crd | padd:4' }) }}></div>\n`,
        'utf8'
      );
      const phpFile = path.join(tmp, 'src', 'Form', 'CardType.php');
      fs.writeFileSync(
        phpFile,
        `<?php\n$opts = ['attr' => ['data-sf' => 'sym-crd | padd:6']];\n$dyn = ['data-sf' => 'sym-card ' . ($ok ? 'pad:2' : 'pad:4')];\nswitch ($k) { case 'data-sf': break; }\n`,
        'utf8'
      );

      // 1. Template discovery ignores `public/assets/*.sf.css`
      const foundTemplates = collectProjectFiles([tmp], isStarfallTemplateFile);
      expect(foundTemplates).toHaveLength(1);
      expect(foundTemplates[0]).toContain(path.join('styles', 'app.sf.css'));

      // 2. `starfall check --fix` fixes keyed Twig hashes & PHP arrays and ignores public/assets & assets/vendor
      const fixRun = captureConsole(() => runCli(['check', '--fix', '--json'], tmp));
      expect(fixRun.result).toBe(0);
      expect(fs.readFileSync(twigFile, 'utf8')).toContain(`'data-sf': 'sym-card | pad:4'`);
      expect(fs.readFileSync(phpFile, 'utf8')).toContain(`'data-sf' => 'sym-card | pad:6'`);
      expect(fs.readFileSync(phpFile, 'utf8')).toContain(`case 'data-sf':`);

      // 3. `starfall build` skips writing when bytes are identical (preserving mtime) and leaves no stray temp files
      const readWithMtime = (filePath: string): { text: string; mtimeMs: number } => {
        const fd = fs.openSync(filePath, 'r');
        try {
          return {
            text: fs.readFileSync(fd, 'utf8'),
            mtimeMs: fs.fstatSync(fd).mtimeMs,
          };
        } finally {
          fs.closeSync(fd);
        }
      };
      const outCss = path.join(tmp, 'assets', 'styles', 'starfall.built.css');
      const build1 = captureConsole(() =>
        runCli(['build', '-o', 'assets/styles/starfall.built.css'], tmp)
      );
      expect(build1.result).toBe(0);
      const snap1 = readWithMtime(outCss);
      expect(snap1.text).not.toContain('leaked-public-tpl');

      // Backdate mtime via fd to detect whether a second identical build avoids touching disk
      const sentinelTime = new Date(Date.now() - 60_000);
      const utimeFd = fs.openSync(outCss, 'r+');
      let mtimeBefore: number;
      try {
        fs.futimesSync(utimeFd, sentinelTime, sentinelTime);
        mtimeBefore = fs.fstatSync(utimeFd).mtimeMs;
      } finally {
        fs.closeSync(utimeFd);
      }

      const build2 = captureConsole(() =>
        runCli(['build', '-o', 'assets/styles/starfall.built.css'], tmp)
      );
      expect(build2.result).toBe(0);
      expect(readWithMtime(outCss).mtimeMs).toBe(mtimeBefore);

      // Adding a new utility triggers an atomic update and leaves zero `.tmp` files
      fs.writeFileSync(
        twigFile,
        `<div {{ attributes.defaults({ 'data-sf': 'sym-card | pad:4 gap:3' }) }}></div>\n`,
        'utf8'
      );
      const build3 = captureConsole(() =>
        runCli(['build', '-o', 'assets/styles/starfall.built.css'], tmp)
      );
      expect(build3.result).toBe(0);
      const snap3 = readWithMtime(outCss);
      expect(snap3.text).toContain('gap:3');
      expect(snap3.mtimeMs).toBeGreaterThan(mtimeBefore);
      const leftoverTmp = fs.readdirSync(path.dirname(outCss)).filter((f) => f.endsWith('.tmp'));
      expect(leftoverTmp).toEqual([]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('scopes PostCSS dir-dependency to config.content, filters Vite HMR public/ paths, and applies runtime CSP nonce', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-sf-integrations-'));
    try {
      fs.mkdirSync(path.join(tmp, 'templates'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'assets'), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify({ content: ['templates', 'assets'] }),
        'utf8'
      );
      fs.writeFileSync(path.join(tmp, 'app.sf.css'), `@template box { padding: 8px; }\n`, 'utf8');
      fs.writeFileSync(
        path.join(tmp, 'templates', 'home.html.twig'),
        `<div data-sf="box | pad:4"></div>\n`,
        'utf8'
      );

      // 1. PostCSS dir-dependency uses config.content (preventing Webpack Encore rootDir watch loops)
      const plugin = starfallPostcss({ rootDir: tmp });
      const messages: Array<Record<string, unknown>> = [];
      let replacedCss = '';
      plugin.Once(
        {
          source: { input: { file: path.join(tmp, 'assets', 'app.css') } },
          toString: () => '@starfall;',
          walkAtRules: (name, cb) => {
            if (name === 'starfall') {
              cb({
                replaceWith: (css) => {
                  replacedCss = css;
                },
              });
            }
          },
        },
        { result: { messages } }
      );
      expect(replacedCss).toContain('box');
      const dirDeps = messages.filter((m) => m.type === 'dir-dependency').map((m) => String(m.dir));
      expect(dirDeps).toContain(path.join(tmp, 'templates'));
      expect(dirDeps).toContain(path.join(tmp, 'assets'));
      expect(dirDeps).not.toContain(tmp);

      // 2. Vite HMR skips public/assets & public/build and invalidates virtual CSS on .twig edits even without JS modules
      const vitePlugin = starfallVite();
      vitePlugin.configResolved?.({ root: tmp });
      const virtualMod = { id: '\0virtual:starfall.css' };
      const invalidatedIds: string[] = [];
      const mockServer = {
        moduleGraph: {
          getModuleById: (id: string) => (id === '\0virtual:starfall.css' ? virtualMod : undefined),
          invalidateModule: (mod: { id: string }) => invalidatedIds.push(mod.id),
        },
        ws: { send: () => {} },
      };

      const ignoredRes = vitePlugin.handleHotUpdate?.({
        file: path.join(tmp, 'public', 'assets', 'controllers', 'app-1234.js'),
        modules: undefined,
        server: mockServer,
      });
      expect(ignoredRes).toBeUndefined();
      expect(invalidatedIds).toHaveLength(0);

      const twigRes = vitePlugin.handleHotUpdate?.({
        file: path.join(tmp, 'templates', 'home.html.twig'),
        modules: undefined,
        server: mockServer,
      });
      expect(twigRes).toEqual([virtualMod]);
      expect(invalidatedIds).toEqual(['\0virtual:starfall.css']);

      // 3. Runtime CSP `nonce` attaches to injected `<style>` tags
      const createdStyles: Array<Record<string, unknown>> = [];
      const origDoc = (globalThis as Record<string, unknown>).document;
      const makeStyleEl = () => {
        const attrs = new Map<string, string>();
        const el: Record<string, unknown> = {
          textContent: '',
          setAttribute: (k: string, v: string) => attrs.set(k, v),
          getAttribute: (k: string) => attrs.get(k) ?? null,
          remove: () => {},
        };
        createdStyles.push(el);
        return el;
      };
      const fakeRoot = {
        getAttribute: () => null,
        querySelectorAll: () => [],
      };
      (globalThis as Record<string, unknown>).document = {
        documentElement: fakeRoot,
        head: { appendChild: () => {} },
        querySelectorAll: () => [],
        createElement: () => makeStyleEl(),
      };
      try {
        const ctrl = initStarfallRuntime({
          templates: `@template box { padding: 8px; }`,
          observe: false,
          nonce: 'sf-nonce-xyz',
        });
        expect(createdStyles).toHaveLength(2);
        for (const st of createdStyles) {
          expect((st.getAttribute as (k: string) => string | null)('nonce')).toBe('sf-nonce-xyz');
        }
        ctrl.destroy();
      } finally {
        if (origDoc === undefined) {
          delete (globalThis as Record<string, unknown>).document;
        } else {
          (globalThis as Record<string, unknown>).document = origDoc;
        }
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('resolves Twig {% set %} vars/lookup maps, suppresses attributes.render/filter noise, and supports sf.attrs + html_classes', () => {
    const sfCss = `
@template sym-badge {
  padding: 2px 8px;
  @variant ghost { opacity: 0.7; }
  @variant success { color: #066a4e; }
  @variant danger { color: #b91c1c; }
}
@template sym-card {
  padding: 16px;
  @variant elevated { box-shadow: none; }
}
@template sym-btn {
  padding: 8px 14px;
  @variant primary { background: #3f34c2; color: #ffffff; }
  @variant sm { font-size: 12px; }
}
@layer sf.utilities {
  .hc-base { display: block; }
  .hc-active { font-weight: 700; }
  .hc-open { opacity: 1; }
  .hc-unused { color: #94a3b8; }
}
`;

    const twigMarkup = `
{% import '_starfall.html.twig' as sf %}
{% set tone = {
  draft: 'ghost',
  published: 'success',
  archived: 'danger',
}[post.status] ?? 'ghost' %}
{% set cardSf = 'sym-card | pad:6' ~ (featured ? ' elevated') %}
{% set extraGap %}gap:4{% endset %}

<article {{ sf.attrs(attributes, 'sym-card | pad:4', { elevated: isFeatured, 'hover:lift': interactive }) }}>
  <div {{ attributes.without('data-sf') }} data-sf="{{ cardSf }} {{ extraGap }} {{ attributes.render('data-sf')|trim }}">
    <span data-sf="sym-badge {{ tone|default('ghost')|join(' ')|trim }}">{{ post.status }}</span>
    <button data-sf="{{ sf('sym-btn', { primary: isPrimary, sm: isSmall }) }} {{ is_granted('ROLE_ADMIN') ? 'pad:2' }}">Go</button>
    <div class="{{ html_classes('hc-base', { 'hc-open': isOpen, 'hc-active': isActive }) }}"></div>
  </div>
</article>
`;

    // 1. Extraction resolves {% set %} lookup map values (without leaking keys like `draft` or `data-sf` / `ROLE_ADMIN`)
    const tokens = extractTokensFromContent(twigMarkup, 'data-sf');
    expect(tokens.has('sym-badge')).toBe(true);
    expect(tokens.has('ghost')).toBe(true);
    expect(tokens.has('success')).toBe(true);
    expect(tokens.has('danger')).toBe(true);
    expect(tokens.has('sym-card')).toBe(true);
    expect(tokens.has('elevated')).toBe(true);
    expect(tokens.has('pad:6')).toBe(true);
    expect(tokens.has('gap:4')).toBe(true);
    expect(tokens.has('hover:lift')).toBe(true);
    expect(tokens.has('sym-btn')).toBe(true);
    expect(tokens.has('primary')).toBe(true);
    expect(tokens.has('sm')).toBe(true);
    expect(tokens.has('draft')).toBe(false);
    expect(tokens.has('published')).toBe(false);
    expect(tokens.has('data-sf')).toBe(false);
    expect(tokens.has('ROLE_ADMIN')).toBe(false);

    // 2. Tree-shaking keeps every lookup-map variant and sf.attrs variant automatically
    const compiled = compileStarfall(sfCss, {
      content: [twigMarkup],
      treeShakeTemplates: true,
    });
    expect(compiled.css).toContain('[data-sf~="sym-badge"][data-sf~="ghost"]');
    expect(compiled.css).toContain('[data-sf~="sym-badge"][data-sf~="success"]');
    expect(compiled.css).toContain('[data-sf~="sym-badge"][data-sf~="danger"]');
    expect(compiled.css).toContain('[data-sf~="sym-card"][data-sf~="elevated"]');
    expect(compiled.css).toContain('[data-sf~="sym-btn"][data-sf~="primary"]');

    // 3. `starfall check` reports 0 false positives on `attributes.render('data-sf')`, `is_granted`, and lookup-map keys
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-twig-qol-'));
    try {
      fs.writeFileSync(path.join(tmp, 'styles.sf.css'), sfCss, 'utf8');
      fs.mkdirSync(path.join(tmp, 'templates'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'templates', 'post.html.twig'), twigMarkup, 'utf8');
      const checkRes = captureConsole(() => runCli(['check', '--json'], tmp));
      expect(checkRes.result).toBe(0);
      const parsed = JSON.parse(checkRes.out) as { ok: boolean; diagnostics: unknown[] };
      expect(parsed.ok).toBe(true);
      expect(parsed.diagnostics).toEqual([]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }

    // 4. `lint.unusedCssSelectors` recognizes `html_classes(...)` conditional map keys (quoted & unquoted)
    const unquotedHtmlClasses = `<div class="{{ html_classes('hc-base', { hc_unused_no: false, 'hc-active': true, 'hc-open': open }) }}"></div>`;
    const unusedDiags = lintUnusedCssSelectors(
      [{ file: 'styles.sf.css', content: sfCss }],
      [unquotedHtmlClasses],
      { enabled: true }
    );
    const flagged = unusedDiags.map((d) => d.token);
    expect(flagged).not.toContain('.hc-base');
    expect(flagged).not.toContain('.hc-active');
    expect(flagged).not.toContain('.hc-open');
    expect(flagged).toContain('.hc-unused');

    // 5. `starfall refactor rename` updates tokens inside `sf.attrs(...)`
    const renamed = planRenameSymbol({
      kind: 'template',
      oldName: 'sym-card',
      newName: 'article-card',
      templateFiles: [{ file: 'styles.sf.css', content: sfCss }],
      markupFiles: [{ file: 'templates/post.html.twig', content: twigMarkup }],
    });
    const updatedTwig = renamed.files.find((f) => f.file === 'templates/post.html.twig')?.after;
    expect(updatedTwig).toContain(`sf.attrs(attributes, 'article-card | pad:4'`);
  });

  it('scaffolds Symfony/Twig projects via starfall init --symfony and warns on unexcluded assets/*.sf.css in AssetMapper', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-init-symfony-'));
    try {
      const init1 = captureConsole(() => runCli(['init', '--symfony'], tmp));
      expect(init1.result).toBe(0);
      expect(init1.out).toContain('Symfony/Twig StarfallCSS scaffold');

      const cfg = JSON.parse(fs.readFileSync(path.join(tmp, 'starfall.config.json'), 'utf8')) as {
        templates: string[];
        content: string[];
        out: string;
        treeShakeTemplates: boolean;
      };
      expect(cfg.templates).toEqual(['styles/app.sf.css']);
      expect(cfg.content).toEqual(['templates', 'assets', 'src']);
      expect(cfg.out).toBe('assets/styles/starfall.built.css');
      expect(cfg.treeShakeTemplates).toBe(true);

      const macroSrc = fs.readFileSync(path.join(tmp, 'templates', '_starfall.html.twig'), 'utf8');
      expect(macroSrc).toContain('macro merge(');
      expect(macroSrc).toContain('macro attrs(');
      expect(fs.readFileSync(path.join(tmp, 'styles', 'app.sf.css'), 'utf8')).toContain(
        '@import "starfall:ui"'
      );

      // Re-running init --twig preserves existing files safely
      const init2 = captureConsole(() => runCli(['init', '--twig'], tmp));
      expect(init2.result).toBe(0);
      expect(init2.out).toContain('Kept existing file(s)');

      // AssetMapper preflight warns when a .sf.css template sits inside assets/ without excluded_patterns
      fs.mkdirSync(path.join(tmp, 'config', 'packages'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'assets', 'styles'), { recursive: true });
      const exposedSf = path.join(tmp, 'assets', 'styles', 'exposed.sf.css');
      fs.writeFileSync(exposedSf, `@template x { padding: 4px; }\n`, 'utf8');
      const assetMapperYaml = path.join(tmp, 'config', 'packages', 'asset_mapper.yaml');
      fs.writeFileSync(
        assetMapperYaml,
        `framework:\n  asset_mapper:\n    paths:\n      - assets/\n`,
        'utf8'
      );

      const preflightWarn = checkSymfonyAssetMapperPreflight(tmp, [exposedSf]);
      expect(preflightWarn).toHaveLength(1);
      expect(preflightWarn[0].code).toBe('SF_SYMFONY_ASSETMAPPER_EXPOSED_TEMPLATE');

      // Also surfaces via `starfall check --json`
      const exposedCheck = captureConsole(() =>
        runCli(['check', '-t', 'assets/styles/exposed.sf.css', '--json'], tmp)
      );
      const exposedJson = JSON.parse(exposedCheck.out) as {
        diagnostics: Array<{ code?: string }>;
      };
      expect(
        exposedJson.diagnostics.some((d) => d.code === 'SF_SYMFONY_ASSETMAPPER_EXPOSED_TEMPLATE')
      ).toBe(true);

      // Adding `excluded_patterns` with `.sf.css` clears the warning
      fs.writeFileSync(
        assetMapperYaml,
        `framework:\n  asset_mapper:\n    paths:\n      - assets/\n    excluded_patterns:\n      - '*/**/*.sf.css'\n`,
        'utf8'
      );
      expect(checkSymfonyAssetMapperPreflight(tmp, [exposedSf])).toEqual([]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('migrates Twig dynamic class attributes and keyed Twig/PHP class maps, explains Twig elements, and provides LSP data-sf-slot support', () => {
    // 1. Twig-aware `convertTailwindMarkup`
    const twigTailwind = [
      `<div class="flex items-center gap-4 js-hook {{ extraClass }}"></div>`,
      `<span class="px-4 py-2 {% if active %}is-active{% endif %}"></span>`,
      `<div {{ attributes.defaults({ class: 'flex gap-4 custom-hook' }) }}></div>`,
      `<?php $f = ['attr' => ['class' => 'flex items-center gap-2']]; switch ($k) { case 'class': break; }`,
      `<div className={dynamicExpr}></div>`,
    ].join('\n');

    const migrated = convertTailwindMarkup(twigTailwind);
    expect(migrated.convertedAttributes).toBe(4);
    expect(migrated.code).toContain(`class="js-hook {{ extraClass }}" data-sf="row center gap:4"`);
    expect(migrated.code).toContain(
      `class="{% if active %}is-active{% endif %}" data-sf="px:4 py:2"`
    );
    expect(migrated.code).toContain(`class: 'custom-hook', 'data-sf': 'row gap:4'`);
    expect(migrated.code).toContain(`'data-sf' => 'row center gap:2'`);
    expect(migrated.code).toContain(`case 'class':`);
    expect(migrated.code).toContain(`className={dynamicExpr}`);

    // 2. Twig-aware `extractElementContextAtLine` (`starfall explain --at`)
    const twigDoc = [
      `{# <div data-sf="ignored"></div> #}`,
      `{% set tone = isAdmin ? 'danger' : 'ghost' %}`,
      `<section {% if count > 0 %}data-open{% endif %} {{ attributes.defaults({ 'data-sf': 'sym-card' }) }}>`,
      `  <header {{ sf.attrs(attributes, 'sym-header | pad:4', { elevated: true }) }}></header>`,
      `  <span data-sf="sym-badge {{ tone }}"></span>`,
      `</section>`,
    ].join('\n');

    const known = new Set(['sym-card', 'sym-header', 'sym-badge']);
    const line3 = extractElementContextAtLine(twigDoc, 3, 'data-sf', known);
    expect(line3?.attrValue).toBe('sym-card');

    const line4 = extractElementContextAtLine(twigDoc, 4, 'data-sf', known);
    expect(line4?.parentTemplates).toContain('sym-card');
    expect(line4?.attrValue).toContain('sym-header');
    expect(line4?.attrValue).toContain('elevated');

    const line5 = extractElementContextAtLine(twigDoc, 5, 'data-sf', known);
    expect(line5?.parentTemplates).toContain('sym-card');
    expect(line5?.attrValue).toContain('sym-badge');
    expect(line5?.attrValue).toContain('danger');
    expect(line5?.attrValue).toContain('ghost');

    // 3. LSP completion, hover, and go-to-definition for `data-sf-slot` & `sf.attrs(...)` in Twig/PHP
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-lsp-slot-twig-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'app.sf.css'),
        `@template sym-card {\n  padding: 12px;\n  @slot header {\n    font-weight: 700;\n  }\n  @variant elevated {\n    box-shadow: none;\n  }\n}\n`,
        'utf8'
      );
      const twigUri = `file:///${path.join(tmp, 'Card.html.twig').replace(/\\/g, '/')}`;
      const twigText = [
        `<section {{ sf.attrs(attributes, 'sym-card ') }}>`,
        `  <header data-sf-slot="header"></header>`,
        `</section>`,
      ].join('\n');
      const phpUri = `file:///${path.join(tmp, 'SlotType.php').replace(/\\/g, '/')}`;
      const phpText = `<?php\n$form = ['attr' => ['data-sf-slot' => '@header']];\n`;

      const server = new StarfallLspServer(tmp);
      server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
      server.handleMessage({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: { textDocument: { uri: twigUri, text: twigText } },
      });
      server.handleMessage({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: { textDocument: { uri: phpUri, text: phpText } },
      });

      // Autocomplete inside `sf.attrs(attributes, 'sym-card ')`
      const sfAttrsComp = server.handleMessage({
        jsonrpc: '2.0',
        id: 2,
        method: 'textDocument/completion',
        params: {
          textDocument: { uri: twigUri },
          position: { line: 0, character: twigText.indexOf(`'sym-card '`) + `'sym-card `.length },
        },
      });
      const sfAttrsLabels = (
        (sfAttrsComp?.result as { items?: Array<{ label: string }> } | undefined)?.items ?? []
      ).map((i) => i.label);
      expect(sfAttrsLabels).toContain('elevated');

      // Autocomplete, hover, and go-to-definition inside `data-sf-slot="header"`
      const slotLine = twigText.split('\n')[1];
      const slotChar = slotLine.indexOf('"header"') + 2;
      const slotComp = server.handleMessage({
        jsonrpc: '2.0',
        id: 3,
        method: 'textDocument/completion',
        params: { textDocument: { uri: twigUri }, position: { line: 1, character: slotChar } },
      });
      const slotLabels = (
        (slotComp?.result as { items?: Array<{ label: string }> } | undefined)?.items ?? []
      ).map((i) => i.label);
      expect(slotLabels).toContain('header');
      expect(slotLabels).toContain('@header');

      const slotHover = server.handleMessage({
        jsonrpc: '2.0',
        id: 4,
        method: 'textDocument/hover',
        params: { textDocument: { uri: twigUri }, position: { line: 1, character: slotChar } },
      });
      expect(
        (slotHover?.result as { contents?: { value?: string } } | null)?.contents?.value
      ).toContain('@header');

      const slotDef = server.handleMessage({
        jsonrpc: '2.0',
        id: 5,
        method: 'textDocument/definition',
        params: { textDocument: { uri: twigUri }, position: { line: 1, character: slotChar } },
      });
      const slotLoc = slotDef?.result as {
        uri?: string;
        range?: { start: { line: number } };
      } | null;
      expect(slotLoc?.uri).toContain('app.sf.css');
      expect(slotLoc?.range?.start.line).toBe(2);

      // Go-to-definition inside PHP FormBuilder `'data-sf-slot' => '@header'`
      const phpSlotLine = phpText.split('\n')[1];
      const phpSlotDef = server.handleMessage({
        jsonrpc: '2.0',
        id: 6,
        method: 'textDocument/definition',
        params: {
          textDocument: { uri: phpUri },
          position: { line: 1, character: phpSlotLine.indexOf('@header') + 3 },
        },
      });
      const phpLoc = phpSlotDef?.result as {
        uri?: string;
        range?: { start: { line: number } };
      } | null;
      expect(phpLoc?.uri).toContain('app.sf.css');
      expect(phpLoc?.range?.start.line).toBe(2);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('covers LSP AssetMapper preflight & squiggle accuracy, Twig {% set %} in unusedCssSelectors, sf.attrs --fix, --warn-dynamic-sf Twig prefixes, and static keyed audits', () => {
    // 1. Twig {% set %} lookup maps in `lint.unusedCssSelectors` (both class="..." and keyed class:)
    const unusedSfCss = `
@layer sf.utilities {
  .cls-draft { opacity: 0.6; }
  .cls-live { font-weight: 700; }
  .cls-keyed { display: flex; }
  .cls-dead { color: #94a3b8; }
}
`;
    const unusedTwig = `
{% set badgeCls = { draft: 'cls-draft', live: 'cls-live' }[status] ?? 'cls-draft' %}
{% set cardCls = 'cls-keyed' %}
<span class="{{ badgeCls }}"></span>
<div {{ attributes.defaults({ class: cardCls }) }}></div>
`;
    const unusedDiags = lintUnusedCssSelectors(
      [{ file: 'app.sf.css', content: unusedSfCss }],
      [unusedTwig],
      { enabled: true }
    );
    const flagged = unusedDiags.map((d) => d.token);
    expect(flagged).not.toContain('.cls-draft');
    expect(flagged).not.toContain('.cls-live');
    expect(flagged).not.toContain('.cls-keyed');
    expect(flagged).toContain('.cls-dead');

    // 2. `--warn-dynamic-sf` flags untrackable Twig partial-token interpolations but allows `$var:{{ val }}` & `{% if %}{{ var }}{% endif %}`
    const dynTwig = [
      `<div data-sf="sym-card | bg:{{ tone }}"></div>`,
      `<button data-sf="btn-{{ size }}"></button>`,
      `<span data-sf="{{ prefix }}-badge"></span>`,
      `<div data-sf="sym-card | $accent:{{ tenant.hex }} {% if ok %}{{ safeVar }}{% endif %}"></div>`,
      `{# <div data-sf="bg:{{ commentedOut }}"></div> #}`,
    ].join('\n');
    const dynWarnings = extractDynamicSfWarnings(dynTwig, 'templates/dyn.html.twig', 'data-sf');
    expect(dynWarnings).toHaveLength(3);
    expect(dynWarnings.map((w) => w.token)).toEqual([
      'bg:{{ tone }}',
      'btn-{{ size }}',
      '{{ prefix }}-badge',
    ]);

    // 3. Static keyed Twig/PHP entries participate in `auditMarkupDuplicates` and `starfall check --strict` conflict checks
    const dupFiles = [
      {
        file: 'src/Form/TypeA.php',
        content: `<?php $a = ['attr' => ['data-sf' => 'row center gap:4 px:4 py:2']];`,
      },
      {
        file: 'src/Form/TypeB.php',
        content: `<?php $b = ['attr' => ['data-sf' => 'row center gap:4 px:4 py:2']];`,
      },
      {
        file: 'templates/comp.html.twig',
        content: `<div {{ attributes.defaults({ 'data-sf': 'row center gap:4 px:4 py:2' }) }}></div>`,
      },
    ];
    const dupReport = auditMarkupDuplicates(dupFiles, { minTokens: 4, minOccurrences: 3 });
    expect(dupReport.groups).toHaveLength(1);
    expect(dupReport.groups[0].occurrences).toHaveLength(3);

    // 4. End-to-end: `starfall check --fix` fixes `sf.attrs(...)` typos, `--strict` flags keyed conflicts,
    //    and LSP emits AssetMapper preflight + token-accurate squiggle ranges
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-twig-parity-'));
    try {
      fs.mkdirSync(path.join(tmp, 'config', 'packages'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'assets', 'styles'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'templates'), { recursive: true });

      fs.writeFileSync(
        path.join(tmp, 'config', 'packages', 'asset_mapper.yaml'),
        `framework:\n  asset_mapper:\n    paths:\n      - assets/\n`,
        'utf8'
      );
      const exposedPath = path.join(tmp, 'assets', 'styles', 'app.sf.css');
      const exposedSrc = `@template sym-card {\n  padding: 12px;\n}\n`;
      fs.writeFileSync(exposedPath, exposedSrc, 'utf8');

      const macroTwigPath = path.join(tmp, 'templates', 'card.html.twig');
      fs.writeFileSync(
        macroTwigPath,
        `<article {{ sf.attrs(attributes, 'sym-crd | padd:4') }}></article>\n`,
        'utf8'
      );

      // `starfall check --fix` repairs static string inside `sf.attrs(...)`
      const fixRun = captureConsole(() => runCli(['check', '--fix', '--json'], tmp));
      expect(fs.readFileSync(macroTwigPath, 'utf8')).toContain(
        `sf.attrs(attributes, 'sym-card | pad:4')`
      );
      const fixJson = JSON.parse(fixRun.out) as { fixedCount: number };
      expect(fixJson.fixedCount).toBe(2);

      // Static keyed conflict flagged under `--strict`
      const conflictTwigPath = path.join(tmp, 'templates', 'conflict.html.twig');
      fs.writeFileSync(
        conflictTwigPath,
        `<div {{ attributes.defaults({ 'data-sf': 'pad:2 pad:6' }) }}></div>\n`,
        'utf8'
      );
      const strictRun = captureConsole(() => runCli(['check', '--strict', '--json'], tmp));
      const strictJson = JSON.parse(strictRun.out) as {
        conflicts: Array<{ property: string }>;
      };
      expect(strictJson.conflicts.some((c) => c.property === 'padding')).toBe(true);

      // LSP AssetMapper preflight diagnostic on exposed `assets/styles/app.sf.css`
      // + accurate squiggle range on misspelled token inside PHP FormBuilder array
      const server = new StarfallLspServer(tmp);
      const sfUri = `file:///${exposedPath.replace(/\\/g, '/')}`;
      server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
      server.handleMessage({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: { textDocument: { uri: sfUri, text: exposedSrc } },
      });
      const sfDiags = server.computeDiagnostics(sfUri);
      expect(sfDiags.some((d) => d.code === 'SF_SYMFONY_ASSETMAPPER_EXPOSED_TEMPLATE')).toBe(true);

      const phpUri = `file:///${path.join(tmp, 'BadForm.php').replace(/\\/g, '/')}`;
      const phpLine = `$f = ['attr' => ['data-sf' => 'sym-card | bogustok']];`;
      const phpDoc = `<?php\n${phpLine}\n`;
      server.handleMessage({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: { textDocument: { uri: phpUri, text: phpDoc } },
      });
      const phpDiags = server.computeDiagnostics(phpUri);
      const bogusDiag = phpDiags.find((d) => d.message.includes('bogustok'));
      expect(bogusDiag).toBeDefined();
      expect(bogusDiag?.range.start.line).toBe(1);
      expect(bogusDiag?.range.start.character).toBe(phpLine.indexOf('bogustok'));
      expect(bogusDiag?.range.end.character).toBe(phpLine.indexOf('bogustok') + 'bogustok'.length);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('handles Twig 3 whitespace-trim tags, same-file {% set %} refactor renames, and starfall migrate custom attributes', () => {
    // 1. Twig 3 whitespace-trim tags (`{{- ... -}}`, `{{~ ... ~}}`, `{%~ ... ~%}`)
    const trimTwig = `
{%~ set toneMap = { draft: 'ghost', live: 'success' } ~%}
{%- set cls = 'trim-cls' -%}
<span data-sf="sym-badge {{- toneMap[status] -}} {{~ { hot: 'danger' }[kind] ~}}" class="{{- cls -}}"></span>
`;
    const trimTokens = extractTokensFromContent(trimTwig, 'data-sf');
    expect(trimTokens.has('sym-badge')).toBe(true);
    expect(trimTokens.has('ghost')).toBe(true);
    expect(trimTokens.has('success')).toBe(true);
    expect(trimTokens.has('danger')).toBe(true);
    expect(trimTokens.has('draft')).toBe(false);
    expect(trimTokens.has('hot')).toBe(false);

    const trimUnused = lintUnusedCssSelectors(
      [{ file: 'app.sf.css', content: `@layer sf.utilities { .trim-cls { display: block; } }` }],
      [trimTwig],
      { enabled: true }
    );
    expect(trimUnused).toEqual([]);

    const trimMigrated = convertTailwindMarkup(
      `<span class="px-4 py-2 {%~ if active ~%}is-active{%~ endif ~%}"></span>`
    );
    expect(trimMigrated.code).toContain(
      `class="{%~ if active ~%}is-active{%~ endif ~%}" data-sf="px:4 py:2"`
    );

    // 2. Same-file `{% set %}` renames in `starfall refactor rename` (preserving hash keys & unrelated copy vars)
    const sfCss = `@template old-card {\n  padding: 12px;\n  @variant old-tone { color: #b91c1c; }\n}\n`;
    const setTwig = [
      `{% set pageTitle = 'old-card' %}`,
      `{% set baseSf = 'old-card' %}`,
      `{% set cardSf = baseSf ~ ' | pad:4' %}`,
      `{% set toneMap = { 'old-tone': 'old-tone', other: 'ghost' } %}`,
      `{% set blockSf %}old-card{% endset %}`,
      `<article data-sf="{{- cardSf -}} {{ toneMap[status] }}"></article>`,
      `<div data-sf="{{ blockSf }}"></div>`,
    ].join('\n');

    const tplRename = planRenameSymbol({
      kind: 'template',
      oldName: 'old-card',
      newName: 'new-card',
      templateFiles: [{ file: 'app.sf.css', content: sfCss }],
      markupFiles: [{ file: 'templates/a.html.twig', content: setTwig }],
    });
    const afterTpl = tplRename.files.find((f) => f.file === 'templates/a.html.twig')?.after ?? '';
    expect(afterTpl).toContain(`{% set pageTitle = 'old-card' %}`);
    expect(afterTpl).toContain(`{% set baseSf = 'new-card' %}`);
    expect(afterTpl).toContain(`{% set blockSf %}new-card{% endset %}`);

    const varRename = planRenameSymbol({
      kind: 'variant',
      oldName: 'old-tone',
      newName: 'new-tone',
      templateFiles: [{ file: 'app.sf.css', content: sfCss }],
      markupFiles: [{ file: 'templates/a.html.twig', content: setTwig }],
    });
    const afterVar = varRename.files.find((f) => f.file === 'templates/a.html.twig')?.after ?? '';
    expect(afterVar).toContain(`'old-tone': 'new-tone'`);

    // 3. `starfall migrate` CLI honors `config.attribute` and `--attr`
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-migrate-attr-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify({ attribute: 'data-ui' }),
        'utf8'
      );
      const twigFile = path.join(tmp, 'card.html.twig');
      fs.writeFileSync(twigFile, `<div class="flex gap-4 {{ extra }}"></div>\n`, 'utf8');
      const migRun = captureConsole(() => runCli(['migrate', '--write'], tmp));
      expect(migRun.result).toBe(0);
      expect(fs.readFileSync(twigFile, 'utf8')).toContain(
        `class="{{ extra }}" data-ui="row gap:4"`
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
