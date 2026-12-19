/**
 * Built-in Starfall Standard UI Template Kit (`@import "starfall:ui";`).
 * Every template exposes clean `@block` boundaries (`layout`, `surface`, `motion`)
 * so applications can `extends ui-card` or `extends ui-btn` with zero boilerplate.
 */
export const STARFALL_UI_STDLIB = `
@template ui-focus {
  &:focus-visible {
    outline: 2px solid $color.primary;
    outline-offset: 2px;
  }
}

@template ui-btn {
  @use ui-focus;

  @block layout {
    @apply inline-row middle gap:2 px:4 py:2.5 radius:lg text:sm font:semibold select:none no-underline nowrap-text shrink:0;
    cursor: pointer;
    line-height: 1.2;
  }

  @block surface {
    background: $color.surface-2;
    color: $color.fg;
    border: 1px solid $color.border-strong;
  }

  @block motion {
    transition: all 170ms $ease.out;
  }

  @state hover {
    background: $color.surface-3;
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
    opacity: 0.75;
    cursor: progress;
  }

  @variant primary {
    background: linear-gradient(135deg, ($color.primary | darken(30%)), ($color.secondary | darken(34%)));
    color: #e8eeff;
    border-color: $color.primary | alpha(52%);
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

  @variant danger {
    background: $color.danger | darken(24%);
    color: #f8e8ea;
    border-color: $color.danger | alpha(55%);
  }

  @variant sm {
    @apply px:3 py:1.5 text:xs radius:md;
  }

  @variant lg {
    @apply px:6 py:3 text:base radius:xl;
  }
}

@template ui-card(pad: 6, radius: 2xl) {
  @block layout {
    @apply col gap:4;
    padding: $space(pad);
  }

  @block surface {
    background: $color.surface;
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
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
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
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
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
`;
