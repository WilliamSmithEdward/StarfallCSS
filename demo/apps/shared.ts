import { explainStarfall, generateStarfallTypes } from '../../src/core/typegen.js';
import { escapeHtml, highlightStarfallCode } from '../app/highlight.js';

export interface SubAppChromeOptions {
  rawCss: string;
  themeBtn: HTMLButtonElement;
  lightLabel: string;
  darkLabel: string;
  xrayBtn: HTMLButtonElement;
  xrayIdleAttr: string;
  xrayActiveAttr: string;
  sourceDialog: HTMLDialogElement;
  sourceOpenButtons: Array<HTMLButtonElement | null>;
  sourceCloseBtn: HTMLButtonElement;
  sourceCopyBtn: HTMLButtonElement;
  sourceStatsEl: HTMLElement;
  sourceCodeEl: HTMLElement;
}

const LAYER_BADGE_COLORS: Record<string, { bg: string; fg: string; border: string }> = {
  'sf.templates': {
    bg: 'rgba(99, 102, 241, 0.24)',
    fg: '#c7d2fe',
    border: 'rgba(129, 140, 248, 0.45)',
  },
  'sf.slots': {
    bg: 'rgba(236, 72, 153, 0.22)',
    fg: '#fbcfe8',
    border: 'rgba(244, 114, 182, 0.45)',
  },
  'sf.variants': {
    bg: 'rgba(245, 158, 11, 0.22)',
    fg: '#fde68a',
    border: 'rgba(251, 191, 36, 0.45)',
  },
  'sf.utilities': {
    bg: 'rgba(6, 182, 212, 0.22)',
    fg: '#a5f3fc',
    border: 'rgba(34, 211, 238, 0.45)',
  },
  'sf.states': {
    bg: 'rgba(16, 185, 129, 0.22)',
    fg: '#a7f3d0',
    border: 'rgba(52, 211, 153, 0.45)',
  },
  'sf.overrides': {
    bg: 'rgba(244, 63, 94, 0.24)',
    fg: '#fecdd3',
    border: 'rgba(251, 113, 133, 0.45)',
  },
};

/**
 * Wires shared StarfallCSS sub-app inspection chrome (theme polarity toggle, full X-Ray `data-sf`
 * overlay + floating `@layer` breakdown HUD with click-to-copy & ESC exit, and syntax-highlighted
 * `.sf.css` `<dialog>` source viewer).
 */
export function mountSubAppChrome(opts: SubAppChromeOptions): void {
  const htmlEl = document.documentElement;

  const syncThemeBtn = (): void => {
    const isDark = htmlEl.getAttribute('data-theme') === 'dark';
    opts.themeBtn.textContent = isDark ? opts.darkLabel : opts.lightLabel;
    opts.themeBtn.setAttribute(
      'aria-label',
      isDark ? `Switch to ${opts.lightLabel} mode` : `Switch to ${opts.darkLabel} mode`
    );
  };
  syncThemeBtn();

  opts.themeBtn.addEventListener('click', () => {
    const next = htmlEl.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    htmlEl.setAttribute('data-theme', next);
    syncThemeBtn();
  });

  // Lazy-compiled schema for live X-Ray `@layer` breakdown HUD (parity with main StarfallCSS demo)
  let appSchema: ReturnType<typeof generateStarfallTypes> | null = null;
  const getAppSchema = () => {
    if (!appSchema) {
      appSchema = generateStarfallTypes(opts.rawCss);
    }
    return appSchema;
  };

  const xrayHud = document.createElement('aside');
  xrayHud.id = 'sf-xray-hud';
  xrayHud.setAttribute('aria-label', 'X-Ray layer inspector');
  xrayHud.setAttribute('aria-live', 'polite');
  xrayHud.style.cssText =
    'position:fixed;bottom:1rem;left:1rem;z-index:9999;display:none;flex-direction:column;width:min(26rem,calc(100vw - 2rem));background:#070b17;color:#dce5f4;border:1px solid #2b3c63;border-radius:0.85rem;box-shadow:0 22px 48px -12px rgba(2,6,18,0.78);overflow:hidden;font-family:"Inter",system-ui,-apple-system,sans-serif;font-size:12px;line-height:1.45;';
  xrayHud.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;padding:0.55rem 0.85rem;background:#0d152b;border-bottom:1px solid #1e2d4f;">
      <span id="sf-xray-tag" style="font-family:'JetBrains Mono',ui-monospace,monospace;font-size:12px;font-weight:700;color:#38d9f0;">X-Ray @layer Inspector</span>
      <button id="sf-xray-close" type="button" style="appearance:none;background:rgba(148,163,184,0.16);color:#cbd5e1;border:1px solid rgba(148,163,184,0.35);border-radius:0.4rem;padding:0.15rem 0.5rem;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:11px;cursor:pointer;">ESC &times;</button>
    </div>
    <div id="sf-xray-body" style="display:flex;flex-direction:column;gap:0.5rem;padding:0.75rem 0.85rem;">
      <span style="color:#a9bbd6;">Hover or focus any element to inspect its live <code style="color:#38d9f0;">data-sf</code> attribute and <code style="color:#c7d2fe;">@layer</code> tiers. Click an element to copy its recipe.</span>
    </div>
    <div id="sf-xray-status" style="padding:0.4rem 0.85rem;background:#0a1021;border-top:1px solid #18233e;color:#93a5c2;font-size:11px;font-family:'JetBrains Mono',ui-monospace,monospace;">Click any outlined element to copy data-sf</div>
  `;
  document.body.appendChild(xrayHud);

  const xrayTagEl = xrayHud.querySelector<HTMLElement>('#sf-xray-tag')!;
  const xrayBodyEl = xrayHud.querySelector<HTMLElement>('#sf-xray-body')!;
  const xrayStatusEl = xrayHud.querySelector<HTMLElement>('#sf-xray-status')!;
  const xrayCloseBtn = xrayHud.querySelector<HTMLButtonElement>('#sf-xray-close')!;

  let lastXrayTarget: Element | null = null;
  let lastXrayAttr = '';
  let xrayStatusTimer = 0;

  const inspectElement = (target: Element | null): void => {
    if (htmlEl.getAttribute('data-xray') !== 'on') return;
    const sfEl = target?.closest?.('[data-sf]');
    if (!sfEl || sfEl === xrayHud || xrayHud.contains(sfEl)) return;
    const rawAttr = sfEl.getAttribute('data-sf') ?? '';
    if (sfEl === lastXrayTarget && rawAttr === lastXrayAttr) return;
    lastXrayTarget = sfEl;
    lastXrayAttr = rawAttr;

    const explained = explainStarfall(rawAttr, getAppSchema());
    xrayTagEl.textContent = `<${sfEl.tagName.toLowerCase()}>`;

    const groupedByLayer = new Map<string, string[]>();
    for (const item of explained) {
      if (item.layer === 'marker') continue;
      const list = groupedByLayer.get(item.layer) ?? [];
      list.push(item.token);
      groupedByLayer.set(item.layer, list);
    }

    const layerRows = [...groupedByLayer.entries()]
      .map(([layer, toks]) => {
        const badge = LAYER_BADGE_COLORS[layer] ?? {
          bg: 'rgba(148, 163, 184, 0.2)',
          fg: '#e2e8f0',
          border: 'rgba(148, 163, 184, 0.4)',
        };
        return `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.6rem;">
            <span style="flex-shrink:0;padding:0.1rem 0.45rem;border-radius:999px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:10.5px;font-weight:600;background:${badge.bg};color:${badge.fg};border:1px solid ${badge.border};">${escapeHtml(layer)}</span>
            <code style="font-family:'JetBrains Mono',ui-monospace,monospace;font-size:11px;color:#e2eaf7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(toks.join(' '))}</code>
          </div>
        `;
      })
      .join('');

    xrayBodyEl.innerHTML = `
      <code style="display:block;padding:0.45rem 0.6rem;border-radius:0.5rem;background:#040712;border:1px solid #1e2d4f;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:11px;color:#38d9f0;word-break:break-word;">data-sf="${escapeHtml(rawAttr)}"</code>
      <div style="display:flex;flex-direction:column;gap:0.35rem;">${layerRows}</div>
    `;
  };

  const setXray = (on: boolean): void => {
    htmlEl.setAttribute('data-xray', on ? 'on' : 'off');
    opts.xrayBtn.setAttribute('aria-pressed', String(on));
    opts.xrayBtn.setAttribute('data-sf', on ? opts.xrayActiveAttr : opts.xrayIdleAttr);
    opts.xrayBtn.textContent = on ? 'X-Ray: ON' : 'X-Ray';
    lastXrayTarget = null;
    lastXrayAttr = '';
    xrayHud.style.display = on ? 'flex' : 'none';
    if (on) {
      getAppSchema();
    }
  };

  opts.xrayBtn.addEventListener('click', () => {
    setXray(htmlEl.getAttribute('data-xray') !== 'on');
  });
  xrayCloseBtn.addEventListener('click', () => setXray(false));

  document.addEventListener('mouseover', (e) => {
    inspectElement(e.target as Element | null);
  });
  document.addEventListener('focusin', (e) => {
    inspectElement(e.target as Element | null);
  });

  document.addEventListener(
    'click',
    (e) => {
      if (htmlEl.getAttribute('data-xray') !== 'on') return;
      const el = e.target as Element | null;
      if (!el || el === opts.xrayBtn || opts.xrayBtn.contains(el) || xrayHud.contains(el)) return;
      const sfTarget = el.closest('[data-sf]');
      if (!sfTarget || sfTarget === document.body) return;
      const attrVal = sfTarget.getAttribute('data-sf') ?? '';
      const snippet = `data-sf="${attrVal}"`;
      void navigator.clipboard?.writeText(snippet).catch(() => {});
      xrayStatusEl.textContent = `Copied <${sfTarget.tagName.toLowerCase()}> ${snippet.slice(0, 42)}${snippet.length > 42 ? '…' : ''}`;
      xrayStatusEl.style.color = '#5ee292';
      window.clearTimeout(xrayStatusTimer);
      xrayStatusTimer = window.setTimeout(() => {
        xrayStatusEl.textContent = 'Click any outlined element to copy data-sf';
        xrayStatusEl.style.color = '#93a5c2';
      }, 2000);
    },
    true
  );

  document.addEventListener('keydown', (e) => {
    if (
      e.key === 'Escape' &&
      htmlEl.getAttribute('data-xray') === 'on' &&
      !opts.sourceDialog.open
    ) {
      setXray(false);
    }
  });

  const lineCount = opts.rawCss.trim().split('\n').length;
  const ifaceCount = (opts.rawCss.match(/^@interface\s+/gm) ?? []).length;
  const absCount = (opts.rawCss.match(/^@abstract\s+template\s+/gm) ?? []).length;
  const tplCount = (opts.rawCss.match(/^@template\s+/gm) ?? []).length;
  const slotCount = (opts.rawCss.match(/^\s*@slot\s+/gm) ?? []).length;
  opts.sourceStatsEl.textContent = `${lineCount} lines · ${ifaceCount} @interface · ${absCount} @abstract · ${tplCount} @templates · ${slotCount} @slots`;
  opts.sourceCodeEl.innerHTML = highlightStarfallCode(opts.rawCss);

  const openDialog = () => {
    if (!opts.sourceDialog.open) opts.sourceDialog.showModal();
  };
  for (const btn of opts.sourceOpenButtons) {
    btn?.addEventListener('click', openDialog);
  }
  opts.sourceCloseBtn.addEventListener('click', () => opts.sourceDialog.close());
  opts.sourceDialog.addEventListener('click', (e) => {
    if (e.target === opts.sourceDialog) opts.sourceDialog.close();
  });

  let copyTimer = 0;
  opts.sourceCopyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(opts.rawCss);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
    opts.sourceCopyBtn.textContent = 'Copied!';
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      opts.sourceCopyBtn.textContent = 'Copy Source';
    }, 1800);
  });
}
