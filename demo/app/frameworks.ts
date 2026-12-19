import { highlightStarfallCode } from './highlight.js';

export interface FrameworkGuide {
  id: string;
  name: string;
  badge: string;
  summary: string;
  filename: string;
  code: string;
}

const FRAMEWORK_GUIDES: FrameworkGuide[] = [
  {
    id: 'html-cdn',
    name: 'HTML / CDN (Zero-Build)',
    badge: 'Instant setup',
    summary:
      'Drop one script into plain HTML, HTMX, WordPress, or CodePen. Write @template blocks inside <style type="text/starfall"> and style elements with data-sf immediately.',
    filename: 'index.html',
    code: `<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <script type="module" src="https://unpkg.com/starfallcss/dist-lib/runtime/global.js"></script>
  <style type="text/starfall">
    @template card {
      @apply col gap:3 p:6 radius:2xl glass;
    }
  </style>
</head>
<body data-sf="middle min-h:screen p:6">
  <div data-sf="card | max-w:md lift">
    <h1 data-sf="m:0 text:2xl font:bold">Hello, Starfall!</h1>
    <p data-sf="m:0 text:sm text:muted">Zero build tools required.</p>
  </div>
</body>
</html>`,
  },
  {
    id: 'react',
    name: 'React / Next.js',
    badge: 'Zero className friction',
    summary:
      'Standard data-sf works in JSX and TypeScript with zero custom type stubs. Use the 300-byte sf() helper for clean conditional flags and live dynamic values in one attribute.',
    filename: 'DeployCard.tsx',
    code: `import { sf } from 'starfallcss/helper';
import './styles.sf.css';

export function DeployCard({ isPinned, isSaving, progress }: Props) {
  return (
    <article data-sf={sf('glass-card | pad:6', { featured: isPinned })}>
      <h3 data-sf="m:0 text:lg font:bold">Production Cluster</h3>

      {/* Dynamic runtime values live in the exact same single attribute */}
      <div data-sf="w:full h:2 pill bg:surface-2 overflow:hidden">
        <div data-sf={sf('h:full pill bg:primary transition', { w: \`\${progress}%\` })} />
      </div>

      {/* Native aria-busy triggers @state busy automatically */}
      <button data-sf="btn primary | w:full" aria-busy={isSaving}>
        {isSaving ? 'Deploying...' : 'Trigger Rollout'}
      </button>
    </article>
  );
}`,
  },
  {
    id: 'vue',
    name: 'Vue 3 / Nuxt',
    badge: 'Vite HMR native',
    summary:
      'Bind :data-sf with sf() or plain template strings. Scoped variants and @layer precedence keep reusable SFCs clean and predictable.',
    filename: 'MetricTile.vue',
    code: `<script setup lang="ts">
import { sf } from 'starfallcss/helper';

defineProps<{ active?: boolean; cols?: number }>();
</script>

<template>
  <section :data-sf="sf('grid gap:4', { cols: cols ?? 3 })">
    <div :data-sf="sf('glass-card | pad:5 lift', { 'ring:primary': active })">
      <header>
        <span data-sf="text:xs uppercase font:bold text:accent">Throughput</span>
      </header>
      <strong data-sf="text:3xl font:extrabold">99.98%</strong>
    </div>
  </section>
</template>`,
  },
  {
    id: 'svelte',
    name: 'Svelte 5 / SvelteKit',
    badge: '0 KB static CSS',
    summary:
      'Svelte runes and reactive state flow naturally into data-sf through sf() while the Vite plugin extracts static rules at build time.',
    filename: 'CounterPanel.svelte',
    code: `<script lang="ts">
  import { sf } from 'starfallcss/helper';
  let count = $state(0);
  let highlighted = $derived(count >= 5);
</script>

<div data-sf={sf('glass-card | pad:6 max-w:sm', { highlighted })}>
  <span data-sf="text:sm text:muted">Clicks recorded</span>
  <strong data-sf="text:4xl font:extrabold text:primary">{count}</strong>

  <button
    data-sf="btn primary | w:full hover:lift"
    onclick={() => count++}
  >
    Increment
  </button>
</div>`,
  },
  {
    id: 'twig-astro',
    name: 'Twig / Blade / Astro',
    badge: 'Server-first',
    summary:
      'Feels right at home in Symfony Twig, Laravel Blade, Rails ERB, HTMX, and Astro components: style architecture lives in portable .sf.css templates, not locked inside JS.',
    filename: 'card.html.twig',
    code: `{# Symfony / Craft / Shopware Twig template using StarfallCSS #}
<article data-sf="glass-card {{ plan.featured ? 'featured' }} | pad:7">
  <header>
    <h3 data-sf="m:0 text:xl font:bold">{{ plan.title }}</h3>
    <span data-sf="badge accent">{{ plan.badge }}</span>
  </header>

  <p data-sf="text:sm text:muted leading:relaxed">
    {{ plan.summary }}
  </p>

  <a href="{{ plan.ctaUrl }}" data-sf="btn primary | w:full">
    Choose {{ plan.title }}
  </a>
</article>`,
  },
  {
    id: 'vite-cli',
    name: 'Vite & CLI Build',
    badge: 'Production ready',
    summary:
      'Use the zero-config Vite plugin for instant HMR or run the standalone CLI in any stack to compile .sf.css templates and markup tokens into a single standard stylesheet.',
    filename: 'vite.config.ts + CLI',
    code: `// 1. Vite Plugin (vite.config.ts)
import { defineConfig } from 'vite';
import { starfallVite } from 'starfallcss/vite';

export default defineConfig({
  plugins: [
    starfallVite({
      templates: ['src/styles/design-system.sf.css'],
      scanDirs: ['src'],
    }),
  ],
});

// 2. Or run the standalone CLI in any language stack:
// npx starfall build --templates styles.sf.css --content src --out public/starfall.css`,
  },
];

export function mountFrameworkHub(
  container: HTMLElement,
  onCopy: (text: string, label: string) => void
): void {
  let active = FRAMEWORK_GUIDES[0];

  container.innerHTML = `
    <div data-sf="col gap:4">
      <div id="fw-tabs" data-sf="row wrap gap:2" role="tablist" aria-label="Framework integration examples"></div>

      <div data-sf="grid cols:1 @lg:cols:12 gap:5">
        <div data-sf="glass-panel | justify:between @lg:span:4">
          <div data-sf="col gap:3">
            <span id="fw-badge" data-sf="badge primary | w:fit"></span>
            <h3 id="fw-title" data-sf="m:0 text:xl font:bold"></h3>
            <p id="fw-summary" data-sf="m:0 text:sm text:muted leading:relaxed"></p>
          </div>

          <div data-sf="col gap:2 pt:3 border-t text:xs text:muted">
            <div data-sf="row between">
              <span>W3C HTML5 Valid</span>
              <strong data-sf="text:success">Yes (data-sf)</strong>
            </div>
            <div data-sf="row between">
              <span>Custom Attribute Alias</span>
              <strong data-sf="font:mono text:fg">attribute: 'sf'</strong>
            </div>
            <div data-sf="row between">
              <span>Web Components / Shadow DOM</span>
              <strong data-sf="text:success">:host ready</strong>
            </div>
          </div>
        </div>

        <div data-sf="code-window | @lg:span:8">
          <header>
            <span id="fw-filename"></span>
            <button id="fw-copy" type="button" data-sf="btn xs accent">Copy Snippet</button>
          </header>
          <pre id="fw-code" data-sf="m:0 p:4 font:mono text:xs leading:relaxed overflow:auto text:#c7d3e6"></pre>
        </div>
      </div>
    </div>
  `;

  const tabsEl = container.querySelector<HTMLElement>('#fw-tabs')!;
  const badgeEl = container.querySelector<HTMLElement>('#fw-badge')!;
  const titleEl = container.querySelector<HTMLElement>('#fw-title')!;
  const summaryEl = container.querySelector<HTMLElement>('#fw-summary')!;
  const fileEl = container.querySelector<HTMLElement>('#fw-filename')!;
  const codeEl = container.querySelector<HTMLElement>('#fw-code')!;
  const copyBtn = container.querySelector<HTMLButtonElement>('#fw-copy')!;

  const render = () => {
    tabsEl.innerHTML = FRAMEWORK_GUIDES.map(
      (g) => `
        <button
          type="button"
          role="tab"
          data-fw="${g.id}"
          data-sf="tab-pill"
          aria-selected="${g.id === active.id}"
        >
          ${g.name}
        </button>
      `
    ).join('');

    tabsEl.querySelectorAll<HTMLButtonElement>('button[data-fw]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = FRAMEWORK_GUIDES.find((g) => g.id === btn.dataset.fw);
        if (found) {
          active = found;
          render();
        }
      });
    });

    badgeEl.textContent = active.badge;
    titleEl.textContent = active.name;
    summaryEl.textContent = active.summary;
    fileEl.textContent = active.filename;
    codeEl.innerHTML = highlightStarfallCode(active.code);
  };

  copyBtn.addEventListener('click', () => {
    onCopy(active.code, `${active.name} snippet`);
  });

  render();
}
