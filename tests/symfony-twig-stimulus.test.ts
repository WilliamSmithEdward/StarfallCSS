import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileStarfall } from '../src/core/compiler.js';
import { extractCheckableSpans, extractTokensFromContent } from '../src/core/extractor.js';
import { lintUnusedCssSelectors } from '../src/core/linter.js';
import { sfDialog, sfToast, sfTooltip } from '../src/helper/overlays.js';
import { runCli } from '../src/integrations/cli.js';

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
});
