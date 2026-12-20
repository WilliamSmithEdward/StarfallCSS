import { compileStarfall } from '../../src/index.js';
import { highlightStarfallCode } from './highlight.js';

export function mountCascadeVisualizer(container: HTMLElement): {
  syncTheme(mode: 'dark' | 'light'): void;
} {
  let useParentDirective = true;
  let enableVariant = true;
  let enableUtilityPad = true;
  let enableForceRadius = false;
  let mode: 'dark' | 'light' =
    document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';

  container.innerHTML = `
    <div data-sf="grid cols:1 @lg:cols:12 gap:5">
      <!-- Controls & Inheritance Chain -->
      <div data-sf="col gap:4 @lg:span:5">
        <div data-sf="glass-panel | gap:3">
          <div data-sf="row between center">
            <span data-sf="text:sm font:bold">Interactive Cascade Switches</span>
            <span data-sf="badge primary">Live AST</span>
          </div>
          <p data-sf="m:0 text:xs text:muted leading:relaxed">
            Toggle Twig inheritance directives and inline attribute tokens to watch how native CSS @layer precedence resolves every property without !important.
          </p>

          <label data-sf="row between center p:3 radius:xl bg:surface-2 border cursor:pointer">
            <div data-sf="col gap:0.5">
              <span data-sf="text:xs font:bold font:mono">@parent; in @block surface</span>
              <span data-sf="text:xs text:muted">Keep parent's border & radius when extending</span>
            </div>
            <input id="viz-parent" data-sf="ui-switch" type="checkbox" role="switch" checked />
          </label>

          <label data-sf="row between center p:3 radius:xl bg:surface-2 border cursor:pointer">
            <div data-sf="col gap:0.5">
              <span data-sf="text:xs font:bold font:mono">@variant spotlight (sf.variants)</span>
              <span data-sf="text:xs text:muted">Adds cyan accent border & glow</span>
            </div>
            <input id="viz-variant" data-sf="ui-switch" type="checkbox" role="switch" checked />
          </label>

          <label data-sf="row between center p:3 radius:xl bg:surface-2 border cursor:pointer">
            <div data-sf="col gap:0.5">
              <span data-sf="text:xs font:bold font:mono">pad:10 (sf.utilities)</span>
              <span data-sf="text:xs text:muted">Inline utility beats template pad:5 cleanly</span>
            </div>
            <input id="viz-pad" data-sf="ui-switch" type="checkbox" role="switch" checked />
          </label>

          <label data-sf="row between center p:3 radius:xl bg:surface-2 border cursor:pointer">
            <div data-sf="col gap:0.5">
              <span data-sf="text:xs font:bold font:mono">!radius:none (sf.overrides)</span>
              <span data-sf="text:xs text:muted">Top override layer beats every lower layer</span>
            </div>
            <input id="viz-override" data-sf="ui-switch" type="checkbox" role="switch" />
          </label>
        </div>

        <!-- Winning Layer Ownership Table -->
        <div data-sf="glass-panel | gap:2.5">
          <span data-sf="text:xs font:bold uppercase tracking:wider text:muted">
            Winning @layer Ownership
          </span>
          <div id="viz-ownership" data-sf="col gap:2 text:xs font:mono"></div>
        </div>
      </div>

      <!-- Live Rendered Specimen & Active Attribute / Source -->
      <div data-sf="col gap:4 @lg:span:7">
        <div data-sf="glass-panel | gap:4">
          <div data-sf="row wrap between center gap:2">
            <span data-sf="text:xs font:bold uppercase tracking:wider text:muted">
              Active Single HTML Attribute
            </span>
            <code id="viz-attr-code" data-sf="px:3 py:1 radius:lg bg:primary/15 text:primary font:mono text:xs"></code>
          </div>

          <div id="viz-preview-host" data-sf="w:full radius:xl overflow:hidden border"></div>
        </div>

        <div data-sf="code-window">
          <header>
            <span>Inheritance Pipeline (.sf.css)</span>
            <span data-sf="text:xs text:accent">base-box -> frosted-box -> hero-box</span>
          </header>
          <pre id="viz-sf-code" data-sf="m:0 p:4 font:mono text:xs leading:relaxed overflow:auto max-h:240px text:#cbd5e1"></pre>
        </div>
      </div>
    </div>
  `;

  const parentToggle = container.querySelector<HTMLInputElement>('#viz-parent')!;
  const variantToggle = container.querySelector<HTMLInputElement>('#viz-variant')!;
  const padToggle = container.querySelector<HTMLInputElement>('#viz-pad')!;
  const overrideToggle = container.querySelector<HTMLInputElement>('#viz-override')!;
  const ownershipEl = container.querySelector<HTMLElement>('#viz-ownership')!;
  const attrCodeEl = container.querySelector<HTMLElement>('#viz-attr-code')!;
  const sfCodeEl = container.querySelector<HTMLElement>('#viz-sf-code')!;
  const previewHost = container.querySelector<HTMLElement>('#viz-preview-host')!;
  const shadow = previewHost.attachShadow({ mode: 'open' });

  const render = () => {
    const sfSource = `@template base-box {
  @block layout {
    @apply col gap:3;
    padding: $space.5;
  }
  @block surface {
    background: $color.surface;
    border: 2px solid $color.primary;
    border-radius: $radius.2xl;
  }
}

@template frosted-box extends base-box {
  @block surface {
    ${useParentDirective ? '@parent;' : '// @parent omitted: replaces base-box surface completely!'}
    background: $color.primary | alpha(14%);
    backdrop-filter: blur(14px);
  }

  @variant spotlight {
    border: 2px solid $color.accent;
    box-shadow: 0 0 32px ($color.accent | alpha(30%));
  }
}`;

    const attrParts = ['frosted-box'];
    if (enableVariant) attrParts.push('spotlight');
    const inlineTweaks: string[] = [];
    if (enableUtilityPad) inlineTweaks.push('pad:10');
    if (enableForceRadius) inlineTweaks.push('!radius:none');

    const fullAttr =
      inlineTweaks.length > 0
        ? `${attrParts.join(' ')} | ${inlineTweaks.join(' ')}`
        : attrParts.join(' ');

    attrCodeEl.textContent = `data-sf="${fullAttr}"`;
    sfCodeEl.innerHTML = highlightStarfallCode(sfSource);

    const html = `
      <div data-sf="p:6 bg:bg">
        <div data-sf="${fullAttr}">
          <div data-sf="hstack between gap:3">
            <strong data-sf="text:lg bold">Inherited Component Specimen</strong>
            <span data-sf="text:xs mono text:muted">
              ${useParentDirective ? '@parent active' : '@block replaced'}
            </span>
          </div>
          <p data-sf="m:0 text:sm text:muted leading:relaxed">
            Try toggling <code>@parent;</code> off: notice how <code>base-box</code>'s 2px border and 2xl rounded corners vanish unless re-added by a higher layer!
          </p>
        </div>
      </div>
    `;

    const compiled = compileStarfall(sfSource, { content: [html] });
    previewHost.setAttribute('data-theme', mode);
    shadow.innerHTML = `
      <style>${compiled.css}</style>
      <div id="viz-shadow-wrap" data-theme="${mode}" style="color: var(--sf-color-fg);">${html}</div>
    `;

    const rows: Array<{ prop: string; winner: string; value: string }> = [
      {
        prop: 'padding',
        winner: enableUtilityPad ? 'sf.utilities' : 'sf.templates (base-box)',
        value: enableUtilityPad ? '2.5rem (pad:10)' : '1.25rem ($space.5)',
      },
      {
        prop: 'background',
        winner: 'sf.templates (frosted-box)',
        value: '$color.primary | alpha(14%)',
      },
      {
        prop: 'border-color',
        winner: enableVariant
          ? 'sf.variants (spotlight)'
          : useParentDirective
            ? 'sf.templates (@parent)'
            : 'none (replaced)',
        value: enableVariant
          ? '$color.accent'
          : useParentDirective
            ? '$color.primary'
            : 'not set',
      },
      {
        prop: 'border-radius',
        winner: enableForceRadius
          ? 'sf.overrides (!radius:none)'
          : useParentDirective
            ? 'sf.templates (@parent)'
            : 'none (replaced)',
        value: enableForceRadius ? '0px' : useParentDirective ? '1.5rem ($radius.2xl)' : '0px',
      },
    ];

    ownershipEl.innerHTML = rows
      .map(
        (r) => `
        <div data-sf="row wrap between center gap:2 px:3 py:2 radius:lg bg:surface-2">
          <span data-sf="font:bold text:fg">${r.prop}</span>
          <span data-sf="text:muted">${r.value}</span>
          <span data-sf="badge accent | !px:2 !py:0.5">${r.winner}</span>
        </div>
      `
      )
      .join('');
  };

  parentToggle.addEventListener('change', () => {
    useParentDirective = parentToggle.checked;
    render();
  });
  variantToggle.addEventListener('change', () => {
    enableVariant = variantToggle.checked;
    render();
  });
  padToggle.addEventListener('change', () => {
    enableUtilityPad = padToggle.checked;
    render();
  });
  overrideToggle.addEventListener('change', () => {
    enableForceRadius = overrideToggle.checked;
    render();
  });

  render();

  return {
    syncTheme(nextMode) {
      mode = nextMode;
      previewHost.setAttribute('data-theme', nextMode);
      shadow.querySelector('#viz-shadow-wrap')?.setAttribute('data-theme', nextMode);
    },
  };
}
