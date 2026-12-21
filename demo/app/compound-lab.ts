import {
  compileStarfall,
  explainStarfall,
  fixStarfallAttribute,
  generateStarfallTypes,
} from '../../src/index.js';
import { escapeHtml, highlightStarfallCode } from './highlight.js';

export const PRODUCTION_GRID_SF_SOURCE = `@template data-grid {
  // 3-Pipe Rule: promote intermediate fluid math to named @vars
  @vars {
    $kpi-track: 118px | fluid(152px);
    $row-motion: 160ms | ease(spring);
  }

  @block frame {
    @apply col overflow:hidden;
    border-radius: $radius.xl;
    border: 1px solid $color.border;
    box-shadow: $color.primary | elevation(sm, 16%);
  }

  @block surface {
    background: $color.surface;
    color: $color.fg;
  }

  @slot toolbar {
    @apply row wrap between center gap:2.5 px:4 py:3;
    border-bottom: 1px solid $color.border;
    background: $color.surface-2 | alpha(55%);
  }

  @slot search {
    @apply px:3 py:1.5 radius:lg text:xs outline:none;
    background: $color.bg | alpha(75%);
    color: $color.fg;
    border: 1px solid $color.border;
    transition: $row-motion | for(border-color, box-shadow);
    &:focus {
      border-color: $color.primary;
      box-shadow: 0 0 0 3px ($color.primary | alpha(22%));
    }
  }

  // Non-color pipe chain: intrinsic responsive CSS Grid with mobile min(100%, ...) safety
  @slot kpi-strip {
    display: grid;
    grid-template-columns: $kpi-track | autofit;
    gap: $space.2;
    padding: $space.3 $space.4;
    border-bottom: 1px solid $color.border | alpha(70%);
  }

  @slot kpi-card {
    @apply col gap:0.5 px:3 py:2 radius:lg;
    background: $color.bg | alpha(48%);
    border: 1px solid $color.border | alpha(65%);
  }

  @slot head {
    @apply px:4 py:2.5 align:left text:xs font:bold uppercase tracking:wider;
    color: $color.muted;
    background: $color.surface-2 | alpha(45%);
    border-bottom: 1px solid $color.border;
  }

  @slot row {
    @apply pointer;
    transition: $row-motion | for(background-color, transform);
    &:hover {
      background: $color.primary | alpha(7%);
    }
    &[aria-selected="true"] {
      background: $color.primary | alpha(13%);
    }
  }

  // Slot-level @blocks let subclasses override typography OR spacing independently!
  @slot cell {
    @apply align:left;
    border-bottom: 1px solid $color.border | alpha(55%);

    @block spacing {
      @apply px:4 py:3;
    }

    @block typography {
      font-size: $text.xs;
      color: $color.fg;
    }
  }

  @slot footer {
    @apply row wrap between center gap:2 px:4 py:2.5 text:xs;
    color: $color.muted;
    background: $color.surface-2 | alpha(38%);
  }

  @variant density {
    comfortable {
      @slot cell { @apply py:3.5; }
    }
    compact {
      @slot toolbar { @apply py:2 px:3; }
      @slot kpi-strip { padding: $space.2 $space.3; }
      @slot head { @apply py:1.5 px:3; }
      @slot cell { @apply py:1.5 px:3; }
      @slot footer { @apply py:1.5 px:3; }
    }
  }

  @state busy {
    opacity: 0.62;
    pointer-events: none;
  }
}

// Generation 2 (14 lines): inherits all 8 @slots, variants, and @state busy;
// upgrades @block surface with optical pipes and switches @slot cell -> @block typography to tabular mono!
@template telemetry-ledger extends data-grid {
  @block surface {
    background: $color.surface | alpha(78%);
    backdrop-filter: 12px | fluid(18px) | blur | saturate(160%);
  }

  @slot cell {
    @block typography {
      font-family: $font.mono;
      font-size: $text.xs;
      font-variant-numeric: tabular-nums;
    }
  }
}

// Generation 3 (17 lines): extends telemetry-ledger, keeps Gen 2's tabular mono typography,
// splices @parent on @block frame, and tightens only @block spacing inside @slot cell!
@template incident-triage-grid extends telemetry-ledger {
  @block frame {
    @parent;
    border-color: $color.accent | alpha(52%);
    box-shadow: $color.accent | elevation(md, 24%) | bevel(white, 9%);
  }

  @slot toolbar {
    @parent;
    background: $color.accent | alpha(10%);
  }

  @slot cell {
    @block spacing {
      @apply px:3.5 py:2;
    }
  }
}

// Nested component inside @cell: donut @scope keeps parent table rules from bleeding in
@template health-pill {
  @apply inline-row center gap:1.5 px:2.5 py:0.5 pill font:sans text:xs font:semibold;
  background: $color.success | alpha(16%);
  color: $color.success;
  border: 1px solid $color.success | alpha(35%);

  @variant degraded {
    background: $color.warning | alpha(16%);
    color: $color.warning;
    border-color: $color.warning | alpha(38%);
  }
}`;

const SIDEBAR_SF_SOURCE = `@template app-sidebar {
  @block layout {
    @apply col justify:between p:3 shrink:0;
    width: 224px;
    transition: 180ms | ease(spring) | for(width, background-color, border-color);
  }

  @block surface {
    background: $color.surface;
    border-right: 1px solid $color.border;
  }

  @slot brand {
    @apply row center gap:2.5 px:2.5 py:2 mb:1;
  }

  @slot nav-item {
    @apply row center gap:2.5 w:full px:2.5 py:2 radius:lg text:xs font:semibold pointer;
    color: $color.muted;
    background: transparent;
    transition: 140ms | ease(out) | for(background-color, color);
  }

  @slot nav-item:hover {
    background: $color.surface-2;
    color: $color.fg;
  }

  @slot icon {
    @apply inline-row middle size:6 radius:md mono text:xs font:bold shrink:0;
    background: $color.surface-3;
    color: $color.primary;
  }

  @slot label {
    @apply truncate align:left grow;
  }

  @slot count {
    @apply px:1.5 py:0.5 pill mono text:xs;
    background: $color.primary | alpha(16%);
    color: $color.primary;
  }

  @variant collapsed {
    width: 68px;
    @slot brand { @apply justify:center px:0; }
    @slot nav-item { @apply justify:center px:0; }
    @slot label { @apply hidden; }
    @slot count { @apply hidden; }
  }
}

@template glass-sidebar extends app-sidebar {
  @block surface {
    background: $color.primary | alpha(10%);
    backdrop-filter: 14px | fluid(20px) | blur | saturate(165%);
    border-right: 1px solid $color.primary | alpha(38%);
    box-shadow: $color.primary | elevation(md) | bevel(white, 8%);
  }
}

@template disclosure-card {
  @apply col radius:xl;
  background: $color.surface;
  border: 1px solid $color.border;

  @slot trigger {
    @apply row between center w:full px:4 py:3 text:xs font:bold pointer;
    color: $color.fg;
  }

  @slot chevron {
    @apply mono text:xs transition;
    color: $color.accent;
  }

  @slot panel {
    @apply hidden px:4 pb:3.5 text:xs leading:relaxed;
    color: $color.muted;
  }

  @state open {
    border-color: $color.accent | alpha(48%);
    @slot chevron { transform: rotate(180deg); }
    @slot panel { @apply block; }
  }
}`;

const FULL_COMPOUND_SOURCE = `${PRODUCTION_GRID_SF_SOURCE}\n\n${SIDEBAR_SF_SOURCE}`;

interface GridRowData {
  id: string;
  service: string;
  region: string;
  p99: string;
  rps: string;
  status: 'Healthy' | 'Elevated';
}

const GRID_ROWS: GridRowData[] = [
  { id: 'iad', service: 'edge-router-iad', region: 'us-east-1', p99: '11.4 ms', rps: '18,420/s', status: 'Healthy' },
  { id: 'fra', service: 'billing-worker-fra', region: 'eu-central-1', p99: '19.8 ms', rps: '6,910/s', status: 'Healthy' },
  { id: 'hnd', service: 'ingest-stream-hnd', region: 'ap-northeast-1', p99: '46.2 ms', rps: '12,085/s', status: 'Elevated' },
];

interface NavRoute {
  id: string;
  icon: string;
  label: string;
  count: string;
}

const NAV_ROUTES: NavRoute[] = [
  { id: 'overview', icon: '01', label: 'Cluster Overview', count: '12' },
  { id: 'pipelines', icon: '02', label: 'Edge Pipelines', count: '4' },
  { id: 'schemas', icon: '03', label: 'Token Registry', count: '38' },
];

type GridGeneration = 'data-grid' | 'telemetry-ledger' | 'incident-triage-grid';

const GENERATION_NOTES: Record<GridGeneration, { badge: string; summary: string }> = {
  'data-grid': {
    badge: 'Gen 1: Base System Primitive',
    summary:
      'Defines 8 donut-scoped @slots (@toolbar, @search, @kpi-strip, @kpi-card, @head, @row, @cell, @footer), root @blocks, slot-level @blocks (@block spacing + @block typography), @variant density, and @state busy.',
  },
  'telemetry-ledger': {
    badge: 'Gen 2: 14-Line Subclass',
    summary:
      'telemetry-ledger extends data-grid: overrides only @block surface (with fluid optical blur/saturate pipes) and @slot cell -> @block typography (tabular monospace) while inheriting all 8 @slots and @block spacing intact.',
  },
  'incident-triage-grid': {
    badge: 'Gen 3: 17-Line Sub-Subclass',
    summary:
      'incident-triage-grid extends telemetry-ledger: calls @parent on @block frame + @slot toolbar (adding elevation | bevel depth) and tightens @slot cell -> @block spacing while keeping Gen 2 tabular mono typography.',
  },
};

export function mountCompoundLab(
  container: HTMLElement,
  onCopy: (text: string, label: string) => void,
  onLoadInPlayground?: (sfSource: string, htmlSource: string) => void
): { syncTheme(mode: 'dark' | 'light'): void } {
  let mode: 'dark' | 'light' =
    document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';

  let specimenMode: 'grid' | 'sidebar' = 'grid';

  // Specimen 1 (3-Tier Production Data Grid) state
  let gridGen: GridGeneration = 'telemetry-ledger';
  let isCompact = false;
  let isBusy = false;
  let selectedRowId = 'iad';
  let filterQuery = '';

  // Specimen 2 (Collapsible Sidebar Shell) state
  let isCollapsed = false;
  let useGlassChild = false;
  let useInlineSlotOverride = false;
  let activeRouteId = 'overview';
  let openAccordionIdx = 0;

  let inspectorTab: 'source' | 'ide' | 'dts' = 'source';
  let kindFilter: 'all' | 'template' | 'variant' | 'slot' | 'utility' = 'all';
  let ideInputValue = 'incident-triage-grid density:compact | shadow:lg';

  const typegen = generateStarfallTypes(FULL_COMPOUND_SOURCE);

  container.innerHTML = `
    <div data-sf="grid cols:1 @lg:cols:12 gap:5">
      <div data-sf="col gap:4 @lg:span:7 min-w:0">
        <div data-sf="glass-panel | gap:3.5">
          <div data-sf="row wrap between center gap:2">
            <div id="cl-specimen-switcher" data-sf="row wrap gap:1.5" role="tablist" aria-label="Compound component specimens"></div>
            <button id="cl-open-pg" type="button" data-sf="btn xs accent">
              Open in Playground -&gt;
            </button>
          </div>

          <div id="cl-controls" data-sf="col gap:2"></div>

          <div
            id="cl-shadow-host"
            data-theme="${mode}"
            data-sf="w:full radius:xl overflow:hidden border border:border"
          ></div>

          <div id="cl-lineage-note" data-sf="p:3 radius:xl bg:surface-2/65 border text:xs leading:relaxed"></div>

          <div data-sf="col gap:1.5 p:3 radius:xl bg:bg/65 border">
            <div data-sf="row wrap between center gap:2">
              <span data-sf="text:xs font:semibold text:muted">Root Component Attribute:</span>
              <code id="cl-root-attr" data-sf="mono text:xs text:primary break-words min-w:0 max-w:full"></code>
            </div>
            <div data-sf="row wrap between center gap:2">
              <span data-sf="text:xs font:semibold text:muted">Scoped Inner Slot Attribute:</span>
              <code id="cl-slot-attr" data-sf="mono text:xs text:accent break-words min-w:0 max-w:full"></code>
            </div>
          </div>
        </div>
      </div>

      <div data-sf="col gap:4 @lg:span:5 min-w:0">
        <div data-sf="code-window | h:full">
          <header>
            <div id="cl-tabs" data-sf="row wrap center gap:1 min-w:0 max-w:full" role="tablist" aria-label="Typegen and source views"></div>
            <button id="cl-copy-btn" type="button" data-sf="btn xs ghost | shrink:0">Copy .sf.css</button>
          </header>

          <div id="cl-tab-body" data-sf="p:4 col gap:3.5"></div>
        </div>
      </div>
    </div>
  `;

  const switcherEl = container.querySelector<HTMLElement>('#cl-specimen-switcher')!;
  const openPgBtn = container.querySelector<HTMLButtonElement>('#cl-open-pg')!;
  const controlsEl = container.querySelector<HTMLElement>('#cl-controls')!;
  const shadowHost = container.querySelector<HTMLElement>('#cl-shadow-host')!;
  const lineageNoteEl = container.querySelector<HTMLElement>('#cl-lineage-note')!;
  const rootAttrEl = container.querySelector<HTMLElement>('#cl-root-attr')!;
  const slotAttrEl = container.querySelector<HTMLElement>('#cl-slot-attr')!;
  const tabsEl = container.querySelector<HTMLElement>('#cl-tabs')!;
  const copyBtn = container.querySelector<HTMLButtonElement>('#cl-copy-btn')!;
  const tabBodyEl = container.querySelector<HTMLElement>('#cl-tab-body')!;

  const shadow = shadowHost.attachShadow({ mode: 'open' });

  const renderGridRowsHtml = () => {
    const q = filterQuery.toLowerCase();
    const visibleRows = GRID_ROWS.filter(
      (r) => !q || r.service.toLowerCase().includes(q) || r.region.toLowerCase().includes(q)
    );
    const rowsHtml =
      visibleRows.length > 0
        ? visibleRows
            .map((r) => {
              const selected = r.id === selectedRowId;
              const pillAttr = r.status === 'Elevated' ? 'health-pill degraded' : 'health-pill';
              return `
                <tr data-row-id="${r.id}" data-sf="@row" aria-selected="${selected}">
                  <td data-sf="@cell | font:semibold">${r.service}</td>
                  <td data-sf="@cell | text:muted">${r.region}</td>
                  <td data-sf="@cell">${r.p99}</td>
                  <td data-sf="@cell">${r.rps}</td>
                  <td data-sf="@cell"><span data-sf="${pillAttr}">${r.status}</span></td>
                </tr>
              `;
            })
            .join('')
        : `
          <tr>
            <td colspan="5" data-sf="@cell | text:muted align:center">
              No services match "${escapeHtml(filterQuery)}"
            </td>
          </tr>
        `;
    return { rowsHtml, activeCount: visibleRows.length };
  };

  const buildGridMarkup = () => {
    const rootTokens = [gridGen, isCompact ? 'density:compact' : ''].filter(Boolean).join(' ');
    const { rowsHtml, activeCount } = renderGridRowsHtml();

    const html = `<div data-theme="${mode}" data-sf="p:3.5 bg:bg text:fg font:sans">
  <section data-sf="${rootTokens}" aria-busy="${isBusy}">
    <div data-sf="@toolbar">
      <div data-sf="row center gap:2">
        <strong data-sf="text:xs font:extrabold tracking:tight">Edge Fleet Telemetry</strong>
        <span id="cl-grid-active-count" data-sf="health-pill">${activeCount} active</span>
      </div>
      <input
        id="cl-grid-search"
        type="text"
        value="${escapeHtml(filterQuery)}"
        placeholder="Filter service or region..."
        data-sf="@search"
        aria-label="Filter telemetry services"
      />
    </div>

    <div data-sf="@kpi-strip">
      <div data-sf="@kpi-card">
        <span data-sf="text:xs text:muted">Global Throughput</span>
        <strong data-sf="text:sm font:extrabold mono tabular-nums">37,415/s</strong>
      </div>
      <div data-sf="@kpi-card">
        <span data-sf="text:xs text:muted">Median Latency</span>
        <strong data-sf="text:sm font:extrabold mono tabular-nums text:accent">14.2 ms</strong>
      </div>
      <div data-sf="@kpi-card">
        <span data-sf="text:xs text:muted">Inherited @slots</span>
        <strong data-sf="text:sm font:extrabold mono tabular-nums text:primary">8 / 8</strong>
      </div>
    </div>

    <div data-sf="w:full overflow-x:auto">
      <table data-sf="w:full border-collapse">
        <thead>
          <tr>
            <th data-sf="@head">Service</th>
            <th data-sf="@head">Region</th>
            <th data-sf="@head">P99</th>
            <th data-sf="@head">Throughput</th>
            <th data-sf="@head">Health</th>
          </tr>
        </thead>
        <tbody id="cl-grid-tbody">${rowsHtml}</tbody>
      </table>
    </div>

    <div data-sf="@footer">
      <span>Click any row to inspect ARIA selection; nested <code>health-pill</code> stays isolated via donut <code>@scope</code>.</span>
      <code data-sf="mono text:xs text:primary">${gridGen}</code>
    </div>
  </section>
</div>`;

    return {
      html,
      rootTokens: `<section data-sf="${rootTokens}" aria-busy="${isBusy}">`,
      slotTokens: `<td data-sf="@cell | font:semibold"> (@block spacing + @block typography)`,
    };
  };

  const buildSidebarMarkup = () => {
    const rootTpl = useGlassChild ? 'glass-sidebar' : 'app-sidebar';
    const rootTokens = [rootTpl, isCollapsed ? 'collapsed' : ''].filter(Boolean).join(' ');
    const activeChildSlot = useInlineSlotOverride
      ? '@nav-item | bg:primary/18 text:fg ring:accent'
      : '@nav-item | bg:primary/15 text:fg';

    const navHtml = NAV_ROUTES.map((r) => {
      const isActive = r.id === activeRouteId;
      const itemSf = isActive ? activeChildSlot : '@nav-item';
      return `
        <button type="button" data-route="${r.id}" data-sf="${itemSf}" title="${r.label}">
          <span data-sf="@icon">${r.icon}</span>
          <span data-sf="@label">${r.label}</span>
          <span data-sf="@count">${r.count}</span>
        </button>
      `;
    }).join('');

    const accordions = [
      {
        title: 'How @variant collapsed restyles inner @slots',
        body: 'Toggling collapsed on <aside> triggers donut-scoped @scope rules in @layer sf.variants, hiding @label and @count without touching nested components.',
      },
      {
        title: 'Chained optical & spring-motion pipe filters',
        body: 'glass-sidebar chains 14px | fluid(20px) | blur | saturate(165%) and 180ms | ease(spring) | for(width, background-color, border-color) at 0 KB JS.',
      },
    ];

    const accHtml = accordions
      .map((acc, idx) => {
        const isOpen = openAccordionIdx === idx;
        return `
          <div data-sf="disclosure-card" aria-expanded="${isOpen}" data-state="${isOpen ? 'open' : 'closed'}">
            <button type="button" data-acc="${idx}" data-sf="@trigger">
              <span>${acc.title}</span>
              <span data-sf="@chevron">v</span>
            </button>
            <div data-sf="@panel">${acc.body}</div>
          </div>
        `;
      })
      .join('');

    const activeRoute = NAV_ROUTES.find((r) => r.id === activeRouteId) ?? NAV_ROUTES[0];

    const html = `<div data-theme="${mode}" data-sf="row min-h:72 bg:bg text:fg font:sans">
  <aside data-sf="${rootTokens}">
    <div data-sf="col gap:1.5">
      <div data-sf="@brand">
        <span data-sf="@icon">*</span>
        <strong data-sf="@label | text:xs font:extrabold tracking:tight">Starfall Shell</strong>
      </div>
      ${navHtml}
    </div>

    <div data-sf="pt:3 border-t">
      <div data-sf="@nav-item">
        <span data-sf="@icon">TS</span>
        <span data-sf="@label | text:xs text:muted">Typed .d.ts Ready</span>
      </div>
    </div>
  </aside>

  <div data-sf="col gap:3 p:4 grow min-w:0">
    <div data-sf="row wrap between center gap:2">
      <div data-sf="col gap:0.5">
        <span data-sf="mono text:xs text:accent">Active Route: ${activeRoute.icon}</span>
        <h4 data-sf="m:0 font:extrabold fluid-text:0.95rem:1.15rem">${activeRoute.label}</h4>
      </div>
      <span data-sf="px:2.5 py:1 pill mono text:xs bg:primary/15 text:primary border border:primary/35">
        ${activeRoute.count} nodes
      </span>
    </div>

    <div data-sf="col gap:2">${accHtml}</div>
  </div>
</div>`;

    return {
      html,
      rootTokens: `<aside data-sf="${rootTokens}">`,
      slotTokens: `<button data-sf="${activeChildSlot}">`,
    };
  };

  const activeSourceForTab = () =>
    specimenMode === 'grid' ? PRODUCTION_GRID_SF_SOURCE : SIDEBAR_SF_SOURCE;

  let cachedGridCss: string | null = null;
  let cachedSidebarCss: string | null = null;

  const getGridCss = (sampleHtml: string) => {
    if (!cachedGridCss) {
      cachedGridCss = compileStarfall(PRODUCTION_GRID_SF_SOURCE, {
        content: [sampleHtml, 'align:center'],
        includeReset: true,
      }).css;
    }
    return cachedGridCss;
  };

  const getSidebarCss = (sampleHtml: string) => {
    if (!cachedSidebarCss) {
      cachedSidebarCss = compileStarfall(SIDEBAR_SF_SOURCE, {
        content: [sampleHtml, 'bg:primary/18 ring:accent'],
        includeReset: true,
      }).css;
    }
    return cachedSidebarCss;
  };

  const renderSpecimen = () => {
    switcherEl.innerHTML = `
      <button
        type="button"
        role="tab"
        data-spec="grid"
        data-sf="tab-pill"
        aria-selected="${specimenMode === 'grid'}"
      >
        1. 3-Tier Production Data Grid (8 @slots)
      </button>
      <button
        type="button"
        role="tab"
        data-spec="sidebar"
        data-sf="tab-pill"
        aria-selected="${specimenMode === 'sidebar'}"
      >
        2. Collapsible App Shell + Disclosure
      </button>
    `;

    switcherEl.querySelectorAll<HTMLButtonElement>('button[data-spec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        specimenMode = btn.dataset.spec as 'grid' | 'sidebar';
        renderSpecimen();
        if (inspectorTab === 'source') renderInspector();
      });
    });

    if (specimenMode === 'grid') {
      const gens: Array<{ id: GridGeneration; label: string }> = [
        { id: 'data-grid', label: 'Gen 1: data-grid' },
        { id: 'telemetry-ledger', label: 'Gen 2: extends -> telemetry-ledger' },
        { id: 'incident-triage-grid', label: 'Gen 3: extends -> incident-triage-grid' },
      ];

      controlsEl.innerHTML = `
        <div data-sf="row wrap gap:1.5">
          ${gens
            .map(
              (g) => `
                <button
                  type="button"
                  data-gen="${g.id}"
                  data-sf="tab-pill | !text:xs"
                  aria-selected="${gridGen === g.id}"
                >
                  ${g.label}
                </button>
              `
            )
            .join('')}
        </div>
        <div data-sf="row wrap gap:1.5">
          <button
            type="button"
            id="cl-grid-compact"
            data-sf="tab-pill | !text:xs"
            aria-selected="${isCompact}"
          >
            ${isCompact ? '[x]' : '[ ]'} density:compact
          </button>
          <button
            type="button"
            id="cl-grid-busy"
            data-sf="tab-pill | !text:xs"
            aria-selected="${isBusy}"
          >
            ${isBusy ? '[x]' : '[ ]'} aria-busy (@state busy)
          </button>
        </div>
      `;

      controlsEl.querySelectorAll<HTMLButtonElement>('button[data-gen]').forEach((btn) => {
        btn.addEventListener('click', () => {
          gridGen = btn.dataset.gen as GridGeneration;
          renderSpecimen();
        });
      });
      controlsEl.querySelector('#cl-grid-compact')?.addEventListener('click', () => {
        isCompact = !isCompact;
        renderSpecimen();
      });
      controlsEl.querySelector('#cl-grid-busy')?.addEventListener('click', () => {
        isBusy = !isBusy;
        renderSpecimen();
      });

      const { html, rootTokens, slotTokens } = buildGridMarkup();
      const gridCss = getGridCss(html);

      const info = GENERATION_NOTES[gridGen];
      lineageNoteEl.innerHTML = `
        <div data-sf="row wrap center gap:2 mb:1">
          <span data-sf="badge primary | mono">${escapeHtml(info.badge)}</span>
          <span data-sf="text:xs text:muted">Surgical slot-level <code>@block</code> inheritance</span>
        </div>
        <p data-sf="m:0 text:xs text:fg">${escapeHtml(info.summary)}</p>
      `;

      rootAttrEl.textContent = rootTokens;
      slotAttrEl.textContent = slotTokens;
      shadow.innerHTML = `<style>${gridCss}</style>${html}`;

      const tbodyEl = shadow.querySelector<HTMLElement>('#cl-grid-tbody');
      const countBadgeEl = shadow.querySelector<HTMLElement>('#cl-grid-active-count');
      const syncRowsInPlace = () => {
        if (!tbodyEl) return;
        const { rowsHtml, activeCount } = renderGridRowsHtml();
        tbodyEl.innerHTML = rowsHtml;
        if (countBadgeEl) countBadgeEl.textContent = `${activeCount} active`;
      };

      tbodyEl?.addEventListener('click', (e) => {
        const tr = (e.target as Element | null)?.closest<HTMLTableRowElement>('tr[data-row-id]');
        if (tr?.dataset.rowId) {
          selectedRowId = tr.dataset.rowId;
          syncRowsInPlace();
        }
      });

      const searchInput = shadow.querySelector<HTMLInputElement>('#cl-grid-search');
      searchInput?.addEventListener('input', () => {
        filterQuery = searchInput.value;
        syncRowsInPlace();
      });
      return;
    }

    // Specimen 2: Collapsible Sidebar Shell
    controlsEl.innerHTML = `
      <div data-sf="row wrap gap:1.5">
        <button
          type="button"
          id="cl-btn-collapse"
          data-sf="tab-pill | !text:xs"
          aria-selected="${isCollapsed}"
        >
          ${isCollapsed ? '[x]' : '[ ]'} @variant collapsed
        </button>
        <button
          type="button"
          id="cl-btn-glass"
          data-sf="tab-pill | !text:xs"
          aria-selected="${useGlassChild}"
        >
          ${useGlassChild ? '[x]' : '[ ]'} extends app-sidebar
        </button>
        <button
          type="button"
          id="cl-btn-override"
          data-sf="tab-pill | !text:xs"
          aria-selected="${useInlineSlotOverride}"
        >
          ${useInlineSlotOverride ? '[x]' : '[ ]'} @nav-item | ring:accent
        </button>
      </div>
    `;

    controlsEl.querySelector('#cl-btn-collapse')?.addEventListener('click', () => {
      isCollapsed = !isCollapsed;
      renderSpecimen();
    });
    controlsEl.querySelector('#cl-btn-glass')?.addEventListener('click', () => {
      useGlassChild = !useGlassChild;
      renderSpecimen();
    });
    controlsEl.querySelector('#cl-btn-override')?.addEventListener('click', () => {
      useInlineSlotOverride = !useInlineSlotOverride;
      renderSpecimen();
    });

    const { html, rootTokens, slotTokens } = buildSidebarMarkup();
    const sidebarCss = getSidebarCss(html);

    lineageNoteEl.innerHTML = `
      <div data-sf="row wrap center gap:2 mb:1">
        <span data-sf="badge accent | mono">Donut @scope Shell</span>
        <span data-sf="text:xs text:muted">Parent <code>@variant collapsed</code> &amp; <code>@state open</code> restyle inner <code>@slot</code>s</span>
      </div>
      <p data-sf="m:0 text:xs text:fg">Toggling <code>glass-sidebar</code> overrides only <code>@block surface</code> while inheriting every sidebar slot and collapsed variant rule.</p>
    `;

    rootAttrEl.textContent = rootTokens;
    slotAttrEl.textContent = slotTokens;
    shadow.innerHTML = `<style>${sidebarCss}</style>${html}`;

    shadow.querySelectorAll<HTMLButtonElement>('button[data-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.route) {
          activeRouteId = btn.dataset.route;
          renderSpecimen();
        }
      });
    });

    shadow.querySelectorAll<HTMLButtonElement>('button[data-acc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.acc);
        openAccordionIdx = openAccordionIdx === idx ? -1 : idx;
        renderSpecimen();
      });
    });
  };

  openPgBtn.addEventListener('click', () => {
    if (!onLoadInPlayground) return;
    if (specimenMode === 'grid') {
      onLoadInPlayground(PRODUCTION_GRID_SF_SOURCE, buildGridMarkup().html);
    } else {
      onLoadInPlayground(SIDEBAR_SF_SOURCE, buildSidebarMarkup().html);
    }
  });

  const renderIdeCompletions = (listEl: HTMLElement, diagEl: HTMLElement) => {
    const unknownItems = explainStarfall(ideInputValue, typegen).filter(
      (item) => item.layer === 'unknown'
    );

    if (unknownItems.length === 0) {
      diagEl.innerHTML = `
        <span data-sf="badge success | mono">0 warnings</span>
        <span data-sf="text:xs text:muted">Every token resolves cleanly in StarfallTemplateRegistry.</span>
      `;
    } else {
      const hasFixable = unknownItems.some((u) => Boolean(u.suggestion));
      diagEl.innerHTML = `
        ${unknownItems
          .map(
            (u) => `
              <div data-sf="row wrap center gap:2 text:xs">
                <span data-sf="badge warning | mono">Typo Guard</span>
                <span data-sf="text:fg">${escapeHtml(u.detail)}</span>
              </div>
            `
          )
          .join('')}
        ${
          hasFixable
            ? `<button type="button" id="cl-autofix-btn" data-sf="btn xs primary | mono !py:0.5 !px:2.5">Auto-Fix Typos</button>`
            : ''
        }
      `;
      diagEl.querySelector('#cl-autofix-btn')?.addEventListener('click', () => {
        ideInputValue = fixStarfallAttribute(ideInputValue, typegen).fixed;
        const inputEl = tabBodyEl.querySelector<HTMLInputElement>('#cl-ide-input');
        if (inputEl) {
          inputEl.value = ideInputValue;
          inputEl.focus();
        }
        renderIdeCompletions(listEl, diagEl);
      });
    }

    const segments = ideInputValue.split(/[\s|]+/);
    const lastToken = (segments[segments.length - 1] ?? '').toLowerCase();

    const filtered = typegen.completionItems
      .filter((item) => (kindFilter === 'all' ? true : item.kind === kindFilter))
      .filter((item) =>
        !lastToken
          ? true
          : item.token.toLowerCase().includes(lastToken) ||
            item.detail.toLowerCase().includes(lastToken)
      )
      .slice(0, 14);

    const badgeTone = (kind: string) => {
      if (kind === 'template') return 'badge primary | mono';
      if (kind === 'variant') return 'badge accent | mono';
      if (kind === 'slot') return 'badge success | mono';
      return 'badge | mono';
    };

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div data-sf="p:3 radius:lg bg:bg/50 border text:xs text:muted">
          No matching schema tokens for <code>${escapeHtml(lastToken)}</code>. Try typing
          <code>@</code>, <code>ledger</code>, <code>density</code>, or a typo like <code>triage-grd</code>!
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered
      .map(
        (item) => `
          <button
            type="button"
            data-insert-token="${escapeHtml(item.token)}"
            data-sf="row between center gap:2 w:full px:3 py:2 radius:lg bg:bg/55 border hover:border:primary/55 pointer transition align:left"
          >
            <div data-sf="row center gap:2 min-w:0">
              <span data-sf="${badgeTone(item.kind)}">${item.kind}</span>
              <code data-sf="mono text:xs font:bold text:fg truncate">${escapeHtml(item.token)}</code>
            </div>
            <span data-sf="text:xs text:muted truncate">${escapeHtml(item.detail)}</span>
          </button>
        `
      )
      .join('');

    listEl.querySelectorAll<HTMLButtonElement>('button[data-insert-token]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tok = btn.getAttribute('data-insert-token') ?? '';
        const trimmed = ideInputValue.trimEnd();
        ideInputValue = trimmed ? `${trimmed} ${tok}` : tok;
        const inputEl = tabBodyEl.querySelector<HTMLInputElement>('#cl-ide-input');
        if (inputEl) {
          inputEl.value = ideInputValue;
          inputEl.focus();
        }
        renderIdeCompletions(listEl, diagEl);
      });
    });
  };

  const renderInspector = () => {
    const tabDefs: Array<{ id: typeof inspectorTab; label: string }> = [
      { id: 'source', label: '3-Tier .sf.css' },
      { id: 'ide', label: 'IDE Autocomplete' },
      { id: 'dts', label: 'starfall-env.d.ts' },
    ];

    tabsEl.innerHTML = tabDefs
      .map(
        (t) => `
          <button
            type="button"
            role="tab"
            data-tab="${t.id}"
            data-sf="tab-pill | !px:2.5 !py:1"
            aria-selected="${inspectorTab === t.id}"
          >
            ${t.label}
          </button>
        `
      )
      .join('');

    tabsEl.querySelectorAll<HTMLButtonElement>('button[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        inspectorTab = btn.dataset.tab as typeof inspectorTab;
        renderInspector();
      });
    });

    copyBtn.textContent =
      inspectorTab === 'source'
        ? 'Copy .sf.css'
        : inspectorTab === 'ide'
          ? 'Copy data-sf'
          : 'Copy .d.ts';

    if (inspectorTab === 'dts') {
      tabBodyEl.innerHTML = `
        <div data-sf="row wrap between center gap:2 text:xs text:muted">
          <span>Auto-emitted via <code>starfallVite({ dts: 'src/starfall-env.d.ts' })</code> across all inherited tiers</span>
          <span data-sf="badge primary | mono">${typegen.schema.length} templates indexed</span>
        </div>
        <pre data-sf="m:0 p:3.5 overflow:auto font:mono text:xs leading:relaxed radius:xl bg:#050812 border border:#1c2844 text:#cbd5e1 max-h:480px"><code>${highlightStarfallCode(typegen.dts)}</code></pre>
      `;
      return;
    }

    if (inspectorTab === 'source') {
      const src = activeSourceForTab();
      tabBodyEl.innerHTML = `
        <div data-sf="row wrap between center gap:2 text:xs text:muted">
          <span>Slot-level <code>@block</code> overrides + non-color <code>autofit</code> / <code>for()</code> / <code>blur</code> pipes</span>
          <span data-sf="badge accent | mono">0.0 KB JS</span>
        </div>
        <pre data-sf="m:0 p:3.5 overflow:auto font:mono text:xs leading:relaxed radius:xl bg:#050812 border border:#1c2844 text:#cbd5e1 max-h:480px"><code>${highlightStarfallCode(src)}</code></pre>
      `;
      return;
    }

    const filterKinds: Array<{ id: typeof kindFilter; label: string }> = [
      { id: 'all', label: `All (${typegen.completionItems.length})` },
      { id: 'template', label: 'Templates' },
      { id: 'variant', label: 'Variants' },
      { id: 'slot', label: '@slots' },
      { id: 'utility', label: 'Utilities' },
    ];

    tabBodyEl.innerHTML = `
      <div data-sf="col gap:2">
        <label for="cl-ide-input" data-sf="text:xs text:muted">
          Type a token (e.g. <code>@</code>, <code>ledger</code>, <code>density</code>) or test a typo like <code>incident-triage-grd</code>:
        </label>
        <div data-sf="row center gap:1.5 px:3 py:2 radius:xl bg:#050812 border border:primary/45 mono text:xs">
          <span data-sf="text:muted shrink:0">&lt;section data-sf=&quot;</span>
          <input
            id="cl-ide-input"
            type="text"
            value="${escapeHtml(ideInputValue)}"
            spellcheck="false"
            autocomplete="off"
            data-sf="w:full bg:transparent border:0 text:#38d9f0 mono text:xs outline:none"
            aria-label="Simulated JSX data-sf attribute autocomplete input"
          />
          <span data-sf="text:muted shrink:0">&quot;&gt;</span>
        </div>
        <div id="cl-ide-diag" data-sf="row wrap center gap:2 min-h:6"></div>
      </div>

      <div id="cl-kind-filters" data-sf="row wrap gap:1.5">
        ${filterKinds
          .map(
            (fk) => `
              <button
                type="button"
                data-kind="${fk.id}"
                data-sf="tab-pill | !text:xs !px:2.5 !py:1"
                aria-selected="${kindFilter === fk.id}"
              >
                ${fk.label}
              </button>
            `
          )
          .join('')}
      </div>

      <div id="cl-ide-list" data-sf="col gap:1.5 overflow-y:auto pr:1 max-h:330px"></div>
    `;

    const inputEl = tabBodyEl.querySelector<HTMLInputElement>('#cl-ide-input')!;
    const listEl = tabBodyEl.querySelector<HTMLElement>('#cl-ide-list')!;
    const diagEl = tabBodyEl.querySelector<HTMLElement>('#cl-ide-diag')!;

    inputEl.addEventListener('input', () => {
      ideInputValue = inputEl.value;
      renderIdeCompletions(listEl, diagEl);
    });

    const kindBtns = Array.from(tabBodyEl.querySelectorAll<HTMLButtonElement>('button[data-kind]'));
    kindBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        kindFilter = btn.dataset.kind as typeof kindFilter;
        kindBtns.forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
        renderIdeCompletions(listEl, diagEl);
      });
    });

    renderIdeCompletions(listEl, diagEl);
  };

  copyBtn.addEventListener('click', () => {
    if (inspectorTab === 'source') {
      onCopy(activeSourceForTab(), 'compound .sf.css');
    } else if (inspectorTab === 'ide') {
      onCopy(`data-sf="${ideInputValue}"`, 'IDE data-sf attribute');
    } else {
      onCopy(typegen.dts, 'generated starfall-env.d.ts');
    }
  });

  renderSpecimen();
  renderInspector();

  return {
    syncTheme(nextMode: 'dark' | 'light') {
      mode = nextMode;
      shadowHost.setAttribute('data-theme', nextMode);
      shadow.querySelector('[data-theme]')?.setAttribute('data-theme', nextMode);
    },
  };
}
