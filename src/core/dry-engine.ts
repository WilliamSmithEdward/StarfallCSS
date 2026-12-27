export {
  auditFuzzyDuplicates,
  auditMarkupDuplicates,
  auditZIndexStacking,
  findMatchingAbstractions,
  type AbstractionMatch,
  type FuzzyDryAuditResult,
  type FuzzyDuplicateCluster,
  type MarkupDryAuditResult,
  type MarkupDuplicateGroup,
  type MarkupDuplicateOccurrence,
  type StarfallFindResult,
  type ZIndexAuditEntry,
  type ZIndexAuditResult,
} from './dry/audits.js';
export {
  applyTokenizationFixes,
  auditTokenization,
  type TokenAuditCategory,
  type TokenAuditOptions,
  type TokenAuditResult,
  type TokenMatchFinding,
} from './dry/tokens.js';
