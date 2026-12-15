export { AgentRefusalKind, agentRefusalOf, type AgentRefusal, type AgentRefusalMatch } from "./agent-refusal.ts"
export {
  agentApprovalGate,
  AgentExpectationError,
  expectAgentAllowed,
  expectAgentCanSee,
  expectAgentNeedsApproval,
  expectAgentRefused,
  findAgentEntry,
  readAgentSnapshot,
  runAgentSteps,
  type AgentActResult,
  type AgentApprovalGate,
  type AgentApprovalOptions,
  type AgentDriver,
  type AgentEntry,
  type AgentSnapshotOptions,
  type AgentStep,
  type AgentStepFailure,
  type AgentSteps,
} from "./agent-testing.ts"
export {
  browserHarness,
  CaptureFormat,
  type BrowserAppearance,
  type BrowserHarness,
  type BrowserHarnessOptions,
  type BrowserHarnessStatus,
  type FastCaptureOptions,
  type HarnessCdpSession,
  type HarnessPage,
  type HarnessPageCall,
} from "./browser-harness.ts"
export { bytesEqual, comparePng, PngDiffKind, type PngDiffOptions, type PngDiffResult } from "./png-diff.ts"
export {
  appearanceVariants,
  runVisualMatrix,
  type AppearanceAxes,
  type VisualBaselineStore,
  type VisualCaptureResult,
  type VisualMatrixOptions,
  type VisualMatrixReport,
  type VisualScreen,
  type VisualTabHandle,
  type VisualVariant,
} from "./visual-matrix.ts"
export {
  pageAgent,
  provideModelContext,
  type AgentPage,
  type AgentPageCall,
  type PageAgentOptions,
} from "./page-agent.ts"
