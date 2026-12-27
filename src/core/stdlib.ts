/**
 * Built-in Starfall Standard UI Template Kit (`@import "starfall:ui";`).
 * Every template exposes clean `@block` boundaries (`layout`, `surface`, `motion`)
 * so applications can `extends ui-card` or `extends ui-btn` with zero boilerplate.
 */
export const STARFALL_UI_STDLIB = `
@template ui-focus {
  &:focus-visible {
    outline: 2px solid var(--sf-color-focus, $color.primary);
    outline-offset: 2px;
  }
}

@template ui-btn {
  @use ui-focus;

  @block layout {
    @apply inline-row middle gap:2 px:4 py:2.5 text:sm font:semibold select:none no-underline nowrap-text shrink:0;
    border-radius: var(--sf-btn-radius, $radius.lg);
    cursor: pointer;
    line-height: 1.2;
  }

  @block surface {
    background: $color.surface-2;
    color: $color.fg;
    border: 1px solid $color.border-strong;
  }

  @block motion {
    transition: background-color 170ms $ease.out, border-color 170ms $ease.out, color 170ms $ease.out, transform 170ms $ease.out, box-shadow 170ms $ease.out, opacity 170ms $ease.out;
  }

  @state hover {
    background: $color.surface-2 | mix($color.fg, 8%);
    transform: translateY(-1px);
  }

  @state active {
    transform: scale(0.98);
  }

  @state disabled {
    opacity: 0.45;
    pointer-events: none;
  }

  @state busy {
    cursor: progress;
  }

  @variant primary {
    background-color: $color.brand;
    background-image: linear-gradient(135deg, rgba(255, 255, 255, 0.12), rgba(0, 0, 0, 0.16));
    color: $color.on-brand;
    border-color: $color.primary | alpha(52%);

    &:hover {
      background-color: $color.brand | lighten(6%);
    }
  }

  @variant accent {
    background: $color.accent | alpha(14%);
    color: $color.accent | darken(16%);
    border-color: $color.accent | alpha(42%);

    @dark {
      color: $color.accent | lighten(16%);
    }
  }

  @variant ghost {
    background: transparent;
    border-color: transparent;
    color: $color.muted;
  }

  @variant outline {
    background: transparent;
    color: $color.primary;
    border-color: $color.primary | alpha(55%);

    &:hover {
      background: $color.primary | alpha(12%);
      border-color: $color.primary;
    }
  }

  @variant danger {
    background: $color.danger | mix($color.surface, 82%);
    color: $color.fg;
    border-color: $color.danger | alpha(55%);

    &:hover {
      background: $color.danger | mix($color.surface, 72%);
      border-color: $color.danger;
    }
  }

  @variant xs {
    @apply px:2.5 py:1 text:xs;
    border-radius: var(--sf-btn-radius, $radius.md);
  }

  @variant sm {
    @apply px:3 py:1.5 text:xs;
    border-radius: var(--sf-btn-radius, $radius.md);
  }

  @variant lg {
    @apply px:6 py:3 text:base;
    border-radius: var(--sf-btn-radius, $radius.xl);
  }

  @variant icon {
    @apply square:9 !p:0;
    border-radius: var(--sf-btn-radius, $radius.lg);
  }
}

@template ui-card(pad: 6, radius: 2xl) {
  @block layout {
    @apply col gap:4;
    padding: $space(pad);
  }

  @block surface {
    background: $color.surface;
    background-clip: padding-box;
    border: 1px solid $color.border;
    border-radius: $radius(radius);
    box-shadow: $shadow.sm;
  }

  @block motion {
    transition: transform 200ms $ease.out, border-color 200ms $ease.out, box-shadow 200ms $ease.out;
  }

  @slot header {
    @apply row between center gap:3 pb:3;
    border-bottom: 1px solid $color.border;
  }

  @slot footer {
    @apply row between center gap:3 pt:3;
    border-top: 1px solid $color.border;
  }

  @variant glass {
    background: $color.surface | alpha(75%);
    -webkit-backdrop-filter: blur(18px);
    backdrop-filter: blur(18px);
    border-color: $color.border-strong | alpha(60%);
  }

  @variant interactive {
    cursor: pointer;
    &:hover {
      transform: translateY(-3px);
      border-color: $color.primary | alpha(55%);
      box-shadow: $shadow.lg;
    }
  }
}

@template ui-badge {
  @apply inline-row center gap:1.5 px:2.5 py:0.5 pill text:xs font:semibold nowrap-text shrink:0;
  background: $color.surface-2;
  color: $color.muted;
  border: 1px solid $color.border;

  @variant primary {
    background: $color.primary | alpha(14%);
    color: $color.primary | darken(18%);
    border-color: $color.primary | alpha(36%);

    @dark {
      color: $color.primary | lighten(22%);
    }
  }

  @variant accent {
    background: $color.accent | alpha(14%);
    color: $color.accent | darken(18%);
    border-color: $color.accent | alpha(36%);

    @dark {
      color: $color.accent | lighten(18%);
    }
  }

  @variant success {
    background: $color.success | alpha(14%);
    color: $color.success | darken(18%);
    border-color: $color.success | alpha(36%);

    @dark {
      color: $color.success | lighten(18%);
    }
  }

  @variant warning {
    background: $color.warning | alpha(15%);
    color: $color.warning | darken(18%);
    border-color: $color.warning | alpha(36%);

    @dark {
      color: $color.warning | lighten(16%);
    }
  }

  @variant danger {
    background: $color.danger | alpha(14%);
    color: $color.danger | darken(18%);
    border-color: $color.danger | alpha(36%);

    @dark {
      color: $color.danger | lighten(18%);
    }
  }
}

@template ui-input {
  @use ui-focus;
  @apply w:full px:3.5 py:2.5 radius:lg text:sm transition;
  background: $color.surface-2;
  color: $color.fg;
  border: 1px solid $color.border-strong;

  @state invalid {
    border-color: $color.danger;
    background: $color.danger | alpha(9%);
  }

  @state disabled {
    opacity: 0.5;
    pointer-events: none;
  }
}

@template ui-select extends ui-input {
  -webkit-appearance: none;
  appearance: none;
  padding-right: 2.25rem;
  cursor: pointer;
  background-image: linear-gradient(45deg, transparent 50%, $color.muted 50%),
    linear-gradient(135deg, $color.muted 50%, transparent 50%);
  background-position:
    calc(100% - 16px) 50%,
    calc(100% - 11px) 50%;
  background-size:
    5px 5px,
    5px 5px;
  background-repeat: no-repeat;
}

@template ui-textarea extends ui-input {
  min-height: 5.5rem;
  line-height: 1.6;
  resize: vertical;
}

@template ui-checkbox {
  @use ui-focus;
  -webkit-appearance: none;
  appearance: none;
  width: 18px;
  height: 18px;
  margin: 0;
  border-radius: $radius.xs;
  background: $color.surface-2;
  border: 1.5px solid $color.border-strong;
  display: inline-grid;
  place-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 140ms $ease.out, border-color 140ms $ease.out;

  &::after {
    content: '';
    width: 5px;
    height: 9px;
    border-right: 2px solid $color.on-brand;
    border-bottom: 2px solid $color.on-brand;
    transform: rotate(42deg) scale(0);
    margin-bottom: 2px;
    transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  @state checked {
    background: $color.brand;
    border-color: $color.primary;

    &::after {
      transform: rotate(42deg) scale(1);
    }
  }

  @state invalid {
    border-color: $color.danger;
  }

  @state disabled {
    opacity: 0.45;
    pointer-events: none;
  }
}

@template ui-skeleton {
  @apply radius:md animate:shimmer;
  background-image: linear-gradient(
    90deg,
    $color.surface-2 0%,
    $color.surface-3 50%,
    $color.surface-2 100%
  );
  background-size: 200% 100%;
}

@template ui-spotlight extends ui-card {
  @vars {
    $mx: 50%;
    $my: 50%;
  }

  @block surface {
    @parent;
    background:
      radial-gradient(260px circle at $mx $my, ($color.accent | alpha(20%)), transparent 70%),
      radial-gradient(340px circle at $mx $my, ($color.primary | alpha(15%)), transparent 80%),
      ($color.surface | alpha(84%));
    -webkit-backdrop-filter: blur(16px);
    backdrop-filter: blur(16px);
  }
}

@template ui-kbd {
  @apply inline-row middle px:1.5 py:0.5 radius:xs mono text:xs;
  background: $color.surface-3;
  color: $color.muted;
  border: 1px solid $color.border-strong;
}

@template ui-prose {
  @apply col gap:3.5 leading:relaxed text:sm;
  color: $color.fg;

  @slot h1, h2, h3, h4 {
    @apply m:0 font:bold tracking:tight leading:tight;
  }

  @slot h1 {
    @apply text:2xl;
  }

  @slot h2 {
    @apply text:xl pt:2;
  }

  @slot h3 {
    @apply text:base pt:1;
  }

  @slot p, ul, ol, blockquote {
    @apply m:0;
    color: $color.muted;
  }

  @slot a {
    color: $color.primary;
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  @slot blockquote {
    @apply pl:4 py:1 italic;
    border-left: 3px solid $color.primary | alpha(55%);
  }

  @slot code {
    @apply px:1.5 py:0.5 radius:sm font:mono text:xs;
    background: $color.primary | alpha(12%);
    color: $color.fg;
  }
}

@template ui-accordion {
  @block layout {
    @apply col overflow:hidden radius:xl;
  }

  @block surface {
    background: $color.surface;
    border: 1px solid $color.border;
  }

  @block motion {
    transition: border-color 180ms $ease.out, box-shadow 180ms $ease.out;
  }

  @slot summary, trigger {
    @apply hstack between gap:3 w:full px:4 py:3 text:sm font:semibold pointer select:none;
    color: $color.fg;
    list-style: none;
  }

  @slot summary:focus-visible, trigger:focus-visible {
    outline: 2px solid $color.primary;
    outline-offset: -2px;
  }

  @slot summary::-webkit-details-marker {
    display: none;
  }

  @slot chevron {
    @apply inline-row middle mono text:xs shrink:0 transition;
    color: $color.primary;
  }

  @slot panel {
    @apply px:4 pb:3.5 text:xs leading:relaxed;
    color: $color.muted;
  }

  @state open {
    border-color: $color.primary | alpha(45%);

    @slot chevron {
      transform: rotate(180deg);
    }
  }
}

@template ui-tabs {
  @block layout {
    @apply col gap:3;
  }

  @slot list {
    @apply inline-row wrap center gap:1 p:1 radius:xl;
    background: $color.surface-2;
    border: 1px solid $color.border;
  }

  @slot tab {
    @apply inline-row middle gap:1.5 px:3 py:1.5 radius:lg text:xs font:semibold pointer select:none nowrap-text transition;
    color: $color.muted;
    background: transparent;
  }

  @slot tab:hover {
    color: $color.fg;
  }

  @slot tab:focus-visible {
    outline: 2px solid $color.primary;
    outline-offset: 2px;
  }

  @slot tab[aria-selected="true"], tab[data-state="active"] {
    background: $color.primary | alpha(16%);
    color: $color.fg;
    box-shadow: inset 0 0 0 1px ($color.primary | alpha(42%));
  }

  @slot panel {
    @apply p:4 radius:xl text:sm;
    background: $color.surface;
    border: 1px solid $color.border;
  }
}

@template ui-alert {
  @block layout {
    @apply row start gap:3 p:4 radius:xl text:sm;
  }

  @block surface {
    background: $color.primary | alpha(11%);
    border: 1px solid $color.primary | alpha(36%);
    color: $color.fg;
  }

  @slot icon {
    @apply inline-row middle circle:6 mono text:xs font:bold shrink:0;
    background: $color.primary | alpha(18%);
    color: $color.primary;
  }

  @slot title {
    @apply m:0 text:sm font:bold;
    color: $color.fg;
  }

  @slot body {
    @apply m:0 text:xs leading:relaxed;
    color: $color.muted;
  }

  @variant success {
    background: $color.success | alpha(12%);
    border-color: $color.success | alpha(38%);

    @slot icon {
      background: $color.success | alpha(20%);
      color: $color.success;
    }
  }

  @variant warning {
    background: $color.warning | alpha(13%);
    border-color: $color.warning | alpha(38%);

    @slot icon {
      background: $color.warning | alpha(20%);
      color: $color.warning;
    }
  }

  @variant danger {
    background: $color.danger | alpha(12%);
    border-color: $color.danger | alpha(38%);

    @slot icon {
      background: $color.danger | alpha(20%);
      color: $color.danger;
    }
  }
}

@template ui-avatar {
  @block layout {
    @apply inline-row middle circle:9 text:xs font:bold select:none overflow:hidden shrink:0;
  }

  @block surface {
    background: $color.primary | alpha(18%);
    color: $color.fg;
    border: 1px solid $color.primary | alpha(40%);
  }

  @variant sm {
    @apply circle:7 text:xs;
  }

  @variant lg {
    @apply circle:12 text:base;
  }

  @variant ring {
    box-shadow: 0 0 0 2px $color.bg, 0 0 0 4px $color.primary;
  }
}

@template ui-switch {
  @use ui-focus;
  -webkit-appearance: none;
  appearance: none;
  width: 38px;
  height: 22px;
  margin: 0;
  border-radius: 9999px;
  background: $color.surface-3;
  border: 1px solid $color.border-strong;
  position: relative;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 160ms $ease.out, border-color 160ms $ease.out;

  &::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.35);
    transition: transform 170ms $ease.spring;
  }

  @state checked {
    background: $color.brand;
    border-color: $color.primary;
  }

  &:is(:checked, [aria-checked="true"], [data-state="checked"])::after {
    transform: translateX(16px);
    background: $color.on-brand;
  }

  @state disabled {
    opacity: 0.45;
    pointer-events: none;
  }
}

@template ui-popover {
  @block layout {
    @apply p:4 radius:xl text:sm;
    max-width: 22rem;
    margin: auto;
  }

  @block surface {
    background: $color.surface;
    color: $color.fg;
    border: 1px solid $color.border-strong;
    box-shadow: $shadow.xl;
  }

  @block motion {
    transition: opacity 160ms $ease.out, transform 160ms $ease.out, display 160ms allow-discrete, overlay 160ms allow-discrete;
  }

  &:popover-open {
    opacity: 1;
    transform: translateY(0) scale(1);

    @starting {
      opacity: 0;
      transform: translateY(6px) scale(0.97);
    }
  }
}

@template ui-dialog {
  @block layout {
    @apply p:0 radius:2xl overflow:hidden;
    flex-direction: column;
    width: min(92vw, 28rem);
    max-width: 28rem;
    max-height: min(88dvh, 46rem);
    margin: auto;
  }

  @block surface {
    background: $color.surface;
    color: $color.fg;
    border: 1px solid $color.border-strong;
    box-shadow: $shadow.xl;
  }

  @block motion {
    opacity: 0;
    transform: translateY(8px) scale(0.97);
    transition: opacity 180ms $ease.out, transform 180ms $ease.out, display 180ms allow-discrete, overlay 180ms allow-discrete;
  }

  &::backdrop {
    opacity: 0;
    background: rgb(0 0 0 / 0.58);
    -webkit-backdrop-filter: blur(6px);
    backdrop-filter: blur(6px);
    transition: opacity 180ms $ease.out, display 180ms allow-discrete, overlay 180ms allow-discrete;
  }

  @slot header {
    @apply hstack between gap:3 px:5 py:3.5 border-b shrink:0;
  }

  @slot body {
    @apply col gap:3 p:5 text:sm;
    color: $color.muted;
    flex: 1 1 auto;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  @slot footer {
    @apply hstack justify:end gap:2.5 px:5 py:3.5 border-t shrink:0;
    background: $color.surface-2 | alpha(55%);
  }

  &[open] {
    display: flex;
    opacity: 1;
    transform: translateY(0) scale(1);

    @starting {
      opacity: 0;
      transform: translateY(10px) scale(0.97);
    }

    &::backdrop {
      opacity: 1;

      @starting {
        opacity: 0;
      }
    }
  }

  @state busy {
    cursor: progress;
  }

  @variant sm {
    width: min(92vw, 22rem);
    max-width: 22rem;
  }

  @variant lg {
    width: min(92vw, 38rem);
    max-width: 38rem;
  }

  @variant xl {
    width: min(94vw, 52rem);
    max-width: 52rem;
  }

  @variant full {
    width: min(96vw, 76rem);
    max-width: 76rem;
    height: min(92dvh, 56rem);
    max-height: 92dvh;
  }

  @variant drawer {
    margin: 0 0 0 auto;
    width: min(92vw, 28rem);
    max-width: 28rem;
    height: 100dvh;
    max-height: 100dvh;
    border-radius: $radius.2xl 0 0 $radius.2xl;
    transform: translateX(28px);

    &[open] {
      transform: translateX(0);

      @starting {
        opacity: 0;
        transform: translateX(28px);
      }
    }
  }

  @variant sheet {
    margin: auto 0 0 0;
    width: 100%;
    max-width: 100%;
    max-height: 85dvh;
    border-radius: $radius.2xl $radius.2xl 0 0;
    transform: translateY(28px);

    &[open] {
      transform: translateY(0);

      @starting {
        opacity: 0;
        transform: translateY(28px);
      }
    }
  }

  @variant glass {
    background: $color.surface | alpha(84%);
    -webkit-backdrop-filter: blur(22px);
    backdrop-filter: blur(22px);
    border-color: $color.border-strong | alpha(70%);
  }

  @variant danger {
    border-color: $color.danger | alpha(55%);

    @slot header {
      background: $color.danger | alpha(10%);
      border-bottom-color: $color.danger | alpha(30%);
    }
  }
}

@template ui-toast-stack {
  @apply fixed z:50 col gap:2.5 w:full max-w:sm pointer:none;
  bottom: $space.5;
  right: $space.5;

  @variant top-right {
    top: $space.5;
    bottom: auto;
    right: $space.5;
  }

  @variant top-center {
    top: $space.5;
    bottom: auto;
    left: 50%;
    right: auto;
    transform: translateX(-50%);
  }

  @variant bottom-center {
    bottom: $space.5;
    left: 50%;
    right: auto;
    transform: translateX(-50%);
  }

  @variant bottom-left {
    bottom: $space.5;
    left: $space.5;
    right: auto;
  }
}

@template ui-toast {
  @block layout {
    @apply relative row start gap:3 p:3.5 radius:xl text:sm overflow:hidden pointer:auto;
  }

  @block surface {
    background: $color.surface;
    color: $color.fg;
    border: 1px solid $color.border-strong;
    box-shadow: $shadow.xl;
  }

  @block motion {
    opacity: 1;
    transform: translateY(0) scale(1);
    transition: opacity 200ms $ease.out, transform 200ms $ease.out;

    @starting {
      opacity: 0;
      transform: translateY(10px) scale(0.96);
    }
  }

  @slot icon {
    @apply inline-row middle circle:6 mono text:xs font:bold shrink:0;
    background: $color.primary | alpha(18%);
    color: $color.primary;
  }

  @slot title {
    @apply m:0 text:xs font:bold;
    color: $color.fg;
  }

  @slot body {
    @apply m:0 text:xs leading:relaxed;
    color: $color.muted;
  }

  @slot action {
    @apply inline-row middle px:2.5 py:1 radius:md text:xs font:semibold pointer shrink:0 transition;
    background: $color.primary | alpha(16%);
    color: $color.primary;
    border: 1px solid $color.primary | alpha(35%);
  }

  @slot action:focus-visible {
    outline: 2px solid $color.primary;
    outline-offset: 2px;
  }

  @slot close {
    @apply inline-row middle px:1.5 py:0.5 radius:md text:xs pointer shrink:0 transition;
    background: transparent;
    color: $color.muted;
    border: 0;
  }

  @slot close:focus-visible {
    outline: 2px solid $color.primary;
    outline-offset: 2px;
  }

  @variant glass {
    background: $color.surface | alpha(84%);
    backdrop-filter: blur(20px);
    -webkit-backdrop-filter: blur(20px);
  }

  @variant primary {
    border-color: $color.primary | alpha(45%);
  }

  @variant success {
    border-color: $color.success | alpha(48%);

    @slot icon {
      background: $color.success | alpha(18%);
      color: $color.success;
    }
  }

  @variant warning {
    border-color: $color.warning | alpha(48%);

    @slot icon {
      background: $color.warning | alpha(18%);
      color: $color.warning;
    }
  }

  @variant danger {
    border-color: $color.danger | alpha(48%);

    @slot icon {
      background: $color.danger | alpha(18%);
      color: $color.danger;
    }
  }

  &[data-closing="true"] {
    opacity: 0;
    transform: translateY(6px) scale(0.96);
  }
}

@template ui-tooltip {
  position: relative;

  &::after {
    content: attr(data-tooltip);
    position: absolute;
    left: 50%;
    bottom: calc(100% + 8px);
    transform: translate(-50%, 4px) scale(0.96);
    padding: 0.35rem 0.65rem;
    border-radius: $radius.md;
    background: $color.surface-3;
    color: $color.fg;
    border: 1px solid $color.border-strong;
    box-shadow: $shadow.lg;
    font-size: $text.xs;
    font-weight: 600;
    line-height: 1.3;
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    z-index: 50;
    transition: opacity 150ms $ease.out, transform 150ms $ease.out;
  }

  &:not([data-tooltip])::after,
  &[data-tooltip=""]::after {
    display: none;
  }

  &:is(:hover, :focus-visible, [data-tooltip-open="true"])::after {
    opacity: 1;
    transform: translate(-50%, 0) scale(1);
  }

  &[data-tooltip-tone="accent"]::after {
    background: $color.brand;
    color: $color.on-brand;
    border-color: $color.primary | alpha(55%);
  }

  @variant bottom {
    &::after {
      top: calc(100% + 8px);
      bottom: auto;
      transform: translate(-50%, -4px) scale(0.96);
    }

    &:is(:hover, :focus-visible, [data-tooltip-open="true"])::after {
      transform: translate(-50%, 0) scale(1);
    }
  }

  @variant left {
    &::after {
      top: 50%;
      right: calc(100% + 8px);
      bottom: auto;
      left: auto;
      transform: translate(4px, -50%) scale(0.96);
    }

    &:is(:hover, :focus-visible, [data-tooltip-open="true"])::after {
      transform: translate(0, -50%) scale(1);
    }
  }

  @variant right {
    &::after {
      top: 50%;
      left: calc(100% + 8px);
      bottom: auto;
      transform: translate(-4px, -50%) scale(0.96);
    }

    &:is(:hover, :focus-visible, [data-tooltip-open="true"])::after {
      transform: translate(0, -50%) scale(1);
    }
  }

  @variant tip-accent {
    &::after {
      background: $color.brand;
      color: $color.on-brand;
      border-color: $color.primary | alpha(55%);
    }
  }

  @variant rich {
    &::after {
      white-space: normal;
      width: max-content;
      max-width: 16rem;
      text-align: left;
    }
  }
}

@template ui-table {
  @block layout {
    @apply w:full text:sm;
    border-collapse: collapse;
  }

  @slot th {
    @apply px:4 py:2.5 text:xs font:bold uppercase tracking:wider align:left;
    color: $color.muted;
    background: $color.surface-2;
    border-bottom: 1px solid $color.border-strong;
  }

  @slot td {
    @apply px:4 py:3;
    color: $color.fg;
    border-bottom: 1px solid $color.border;
  }

  @slot tbody tr:hover td {
    background: $color.primary | alpha(7%);
  }

  @variant striped {
    @slot tbody tr:nth-child(even) td {
      background: $color.surface-2 | alpha(55%);
    }
  }

  @variant compact {
    @slot th {
      @apply px:3 py:1.5;
    }
    @slot td {
      @apply px:3 py:2 text:xs;
    }
  }
}

@template ui-progress {
  @vars {
    $value: 50%;
  }

  @block layout {
    @apply w:full h:2.5 pill overflow:hidden;
  }

  @block surface {
    background: $color.surface-3;
  }

  @slot bar {
    height: 100%;
    width: $value;
    border-radius: 9999px;
    background: linear-gradient(90deg, $color.primary, $color.accent);
    transition: width 380ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  @variant sm {
    @apply h:1.5;
  }

  @variant lg {
    @apply h:4;
  }

  @variant success {
    @slot bar {
      background: $color.success;
    }
  }

  @variant warning {
    @slot bar {
      background: $color.warning;
    }
  }

  @variant danger {
    @slot bar {
      background: $color.danger;
    }
  }
}
`;
