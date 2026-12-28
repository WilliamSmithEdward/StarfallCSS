import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { planRenameSymbol } from '../src/core/agent-tools.js';
import { compileStarfall } from '../src/core/compiler.js';
import { extractCheckableSpans, extractTokensFromContent } from '../src/core/extractor.js';
import {
  lintDeadClasses,
  lintMarkupForbiddenClasses,
  lintTemplateSlotContracts,
  lintUnusedCssSelectors,
} from '../src/core/linter.js';
import { sfDialog, sfToast, sfTooltip } from '../src/helper/overlays.js';
import { runCli } from '../src/integrations/cli.js';
import {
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
});
