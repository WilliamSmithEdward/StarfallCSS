export type {
  DuplicateBlockGroup,
  DuplicateBlockOccurrence,
  MacroMatchFinding,
  StarfallCascadeShadowRule,
  StarfallDryAuditResult,
  StarfallDuplicatesRule,
  StarfallLayoutSafetyRule,
} from './auditor/records.js';
export { applyMacroMatchFixes, auditStarfallDuplicates } from './auditor/duplicates.js';
export {
  computeSelectorSpecificity,
  lintCascadeShadowing,
  lintLayoutSafety,
} from './auditor/cascade-layout.js';
