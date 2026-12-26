export {
  planRenameSymbol,
  type RefactorFileChange,
  type StarfallRefactorKind,
  type StarfallRefactorResult,
} from './agent/refactor.js';
export {
  analyzeSymbolImpact,
  type ImpactMarkupReference,
  type ImpactTemplateConsumer,
  type StarfallImpactResult,
} from './agent/impact.js';
export {
  computeResolvedStyles,
  extractElementContextAtLine,
  type ComputedPropertyEntry,
  type StarfallComputedExplainResult,
} from './agent/computed.js';
export { generateCompactAgentContext, type StarfallContextResult } from './agent/context.js';
