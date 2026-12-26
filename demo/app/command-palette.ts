import { sf } from '../../src/helper/sf.js';
import { escapeHtml } from './highlight.js';

export interface PaletteCommand {
  id: string;
  group: 'Navigate' | 'Live Sub-Apps' | 'Theme & Tools' | 'Copy Syntax';
  title: string;
  subtitle: string;
  badge: string;
  run(): void;
}

export interface CommandPaletteController {
  open(): void;
  close(): void;
}

export function mountCommandPalette(commands: PaletteCommand[]): CommandPaletteController {
  let isOpen = false;
  let query = '';
  let activeIndex = 0;
  let filtered: PaletteCommand[] = [...commands];
  let previousFocus: HTMLElement | null = null;

  const backdrop = document.createElement('div');
  backdrop.id = 'sf-cmd-backdrop';
  backdrop.setAttribute(
    'data-sf',
    'fixed inset:0 z:modal hidden middle p:4 bg:black/60 backdrop:md'
  );
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.setAttribute('aria-label', 'StarfallCSS Command Palette');

  backdrop.innerHTML = `
    <div id="sf-cmd-modal" data-sf="panel | !p:0 !bg:surface shadow:xl w:full max-w:xl overflow:hidden animate:pop">
      <div data-sf="row center gap:3 px:4 py:3.5 border-b bg:surface-2">
        <span data-sf="mono text:xs bold text:accent" aria-hidden="true">&gt;_</span>
        <input
          id="sf-cmd-input"
          type="text"
          aria-label="Search commands and syntax"
          placeholder="Jump to lab, switch mood, or search syntax (@slot, fluid, dts, spring)..."
          data-sf="w:full bg:transparent border:0 outline:none text:sm text:fg"
          autocomplete="off"
        />
        <kbd data-sf="px:2 py:0.5 radius:sm bg:surface-3 border mono text:xs text:muted">ESC</kbd>
      </div>

      <div id="sf-cmd-list" data-sf="col gap:1 p:2 overflow-y:auto max-h:340px"></div>

      <div data-sf="row between center px:4 py:2.5 border-t bg:surface-2 text:xs text:muted">
        <span>Arrow keys to navigate, Enter to run</span>
        <span data-sf="mono">Starfall Studio v1.2</span>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const inputEl = backdrop.querySelector<HTMLInputElement>('#sf-cmd-input')!;
  const listEl = backdrop.querySelector<HTMLElement>('#sf-cmd-list')!;
  const modalEl = backdrop.querySelector<HTMLElement>('#sf-cmd-modal')!;

  const rowClassFor = (active: boolean) =>
    `row between center gap:3 w:full px:3.5 py:2.5 radius:lg align:left pointer border transition ${
      active
        ? 'bg:primary/18 border:primary/45 text:fg'
        : 'bg:transparent border:transparent text:fg'
    }`;

  const syncActiveRow = (scrollIntoView: boolean) => {
    const rows = listEl.querySelectorAll<HTMLButtonElement>('button[data-cmd-idx]');
    rows.forEach((btn, idx) => {
      const active = idx === activeIndex;
      const nextAttr = rowClassFor(active);
      if (btn.getAttribute('data-sf') !== nextAttr) {
        btn.setAttribute('data-sf', nextAttr);
      }
      if (active && scrollIntoView) {
        btn.scrollIntoView({ block: 'nearest' });
      }
    });
  };

  const renderList = () => {
    const q = query.trim().toLowerCase();
    filtered = q
      ? commands.filter(
          (c) =>
            c.title.toLowerCase().includes(q) ||
            c.subtitle.toLowerCase().includes(q) ||
            c.group.toLowerCase().includes(q)
        )
      : [...commands];

    if (activeIndex >= filtered.length) {
      activeIndex = Math.max(0, filtered.length - 1);
    }

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div data-sf="middle py:8 text:xs text:muted">
          No commands or syntax matched "${escapeHtml(query)}".
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered
      .map((cmd, idx) => {
        const badgeAttr = sf(
          'badge',
          {
            accent: cmd.group === 'Copy Syntax',
            success: cmd.group === 'Live Sub-Apps',
            primary: cmd.group !== 'Copy Syntax' && cmd.group !== 'Live Sub-Apps',
          },
          '| shrink:0 !px:2.5 !py:0.5'
        );
        return `
        <button
          type="button"
          data-cmd-idx="${idx}"
          data-sf="${rowClassFor(idx === activeIndex)}"
        >
          <div data-sf="col gap:0.5 overflow:hidden">
            <span data-sf="text:xs semibold text:fg truncate">${escapeHtml(cmd.title)}</span>
            <span data-sf="text:xs text:muted mono truncate">${escapeHtml(cmd.subtitle)}</span>
          </div>
          <span data-sf="${badgeAttr}">
            ${escapeHtml(cmd.badge)}
          </span>
        </button>
      `;
      })
      .join('');
  };

  listEl.addEventListener('mouseover', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      'button[data-cmd-idx]'
    );
    if (!btn) return;
    const nextIdx = Number(btn.dataset.cmdIdx);
    if (nextIdx !== activeIndex) {
      activeIndex = nextIdx;
      syncActiveRow(false);
    }
  });

  listEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      'button[data-cmd-idx]'
    );
    if (!btn) return;
    const targetCmd = filtered[Number(btn.dataset.cmdIdx)];
    if (targetCmd) {
      close(false);
      targetCmd.run();
    }
  });

  const open = () => {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    isOpen = true;
    query = '';
    activeIndex = 0;
    inputEl.value = '';
    backdrop.setAttribute('aria-hidden', 'false');
    backdrop.setAttribute('data-sf', 'fixed inset:0 z:modal middle p:4 bg:black/60 backdrop:md');
    renderList();
    window.setTimeout(() => inputEl.focus(), 15);
  };

  const close = (restoreFocus: boolean = true) => {
    if (!isOpen) return;
    isOpen = false;
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.setAttribute(
      'data-sf',
      'fixed inset:0 z:modal hidden middle p:4 bg:black/60 backdrop:md'
    );
    if (restoreFocus && previousFocus?.isConnected) {
      previousFocus.focus();
    }
    previousFocus = null;
  };

  backdrop.addEventListener('click', (e) => {
    if (!modalEl.contains(e.target as Node)) {
      close();
    }
  });

  inputEl.addEventListener('input', () => {
    query = inputEl.value;
    activeIndex = 0;
    renderList();
  });

  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (isOpen) close();
      else open();
      return;
    }

    if (!isOpen) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filtered.length > 0) {
        activeIndex = (activeIndex + 1) % filtered.length;
        syncActiveRow(true);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filtered.length > 0) {
        activeIndex = (activeIndex - 1 + filtered.length) % filtered.length;
        syncActiveRow(true);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = filtered[activeIndex];
      if (chosen) {
        close(false);
        chosen.run();
      }
    }
  });

  return { open, close };
}
