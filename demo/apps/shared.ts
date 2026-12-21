import { highlightStarfallCode } from '../app/highlight.js';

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

/**
 * Wires shared StarfallCSS sub-app inspection chrome (theme polarity toggle, X-Ray `data-sf`
 * overlay with ESC exit, and syntax-highlighted `.sf.css` `<dialog>` source viewer).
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

  const setXray = (on: boolean): void => {
    htmlEl.setAttribute('data-xray', on ? 'on' : 'off');
    opts.xrayBtn.setAttribute('aria-pressed', String(on));
    opts.xrayBtn.setAttribute('data-sf', on ? opts.xrayActiveAttr : opts.xrayIdleAttr);
    opts.xrayBtn.textContent = on ? 'X-Ray: ON' : 'X-Ray';
  };

  opts.xrayBtn.addEventListener('click', () => {
    setXray(htmlEl.getAttribute('data-xray') !== 'on');
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && htmlEl.getAttribute('data-xray') === 'on' && !opts.sourceDialog.open) {
      setXray(false);
    }
  });

  const lineCount = opts.rawCss.trim().split('\n').length;
  const tplCount = (opts.rawCss.match(/^@template\s+/gm) ?? []).length;
  const slotCount = (opts.rawCss.match(/^\s*@slot\s+/gm) ?? []).length;
  opts.sourceStatsEl.textContent = `${lineCount} lines · ${tplCount} @templates · ${slotCount} donut @slots · 0 utility class soup`;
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
