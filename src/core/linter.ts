export { lintNoInlineStyles } from './linter/inline-styles.js';
export {
  lintDeadClasses,
  lintMarkupForbiddenClasses,
  lintTemplateSlotContracts,
} from './linter/markup.js';
export {
  rewriteColorMixAlphaToPipe,
  rewriteColorMixToPipe,
  rewritePhysicalToLogicalProperties,
} from './linter/rewriters.js';
export {
  collectDefinedCssClasses,
  collectDomQueryClasses,
  matchesAllowFilePattern,
  type StarfallForbidClassesRule,
  type StarfallForbidVarPrefixesRule,
  type StarfallLintConfig,
  type StarfallLintRuleToggle,
  type StarfallMaxFileLinesRule,
  type StarfallNoContainerOpacityRule,
  type StarfallNoDeadClassesRule,
  type StarfallNoInlineStylesRule,
  type StarfallPreferAlphaPipeRule,
  type StarfallPreferLogicalRule,
  type StarfallSlotContractsRule,
  type StarfallUnusedCssSelectorsRule,
} from './linter/shared.js';
export { lintStarfallSource } from './linter/source.js';
export {
  findUnusedStarfallSymbols,
  lintContainerOpacity,
  lintUnusedCssSelectors,
  removeUnusedThemeTokens,
  type FindUnusedSymbolsOptions,
  type UnusedSymbolsReport,
} from './linter/unused.js';
