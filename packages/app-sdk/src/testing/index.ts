export {
  CaptureFormat,
  type BrowserAppearance,
  type BrowserHarnessOptions,
  type FastCaptureOptions,
  type HarnessCdpSession,
  type HarnessPage,
  type HarnessPageCall,
  type SettleAnimationsOptions,
} from "./browser-harness.ts"
export type { PngDiffOptions, PngDiffResult } from "./png-diff.ts"
export {
  VisualMode,
  VisualOutcome,
  type AppearanceAxes,
  type VisualBaselineStore,
  type VisualCaptureResult,
  type VisualMatrixReport,
  type VisualScreen,
  type VisualTabHandle,
  type VisualVariant,
} from "./visual-matrix.ts"
export {
  createE2E,
  playwrightTabOpener,
  visualMatrix,
  type CreateE2EOptions,
  type E2ERunner,
  type E2EVisualInput,
  type PlaywrightBrowserLike,
  type PlaywrightContextLike,
  type PlaywrightCookie,
  type PlaywrightTabOpenerOptions,
  type PlaywrightTabProfileOptions,
  type VisualBaselines,
  type VisualMatrixInput,
} from "./e2e-helpers.ts"
export type {
  BrowserFlow,
  BrowserFlowContext,
  BrowserFlowResult,
  BrowserSuiteReport,
  BrowserSuiteTabHandle,
  SuiteConsoleMessage,
  SuitePage,
  SuitePageListener,
} from "./e2e-suite.ts"
export {
  createAppTest,
  type AppTest,
  type AppTestActor,
  type AppTestAsOptions,
  type AppTestOptions,
} from "../react/app-test.ts"
export {
  backendContract,
  type BackendContractOptions,
  type ContractActor,
  type ContractCase,
  type ContractFetch,
} from "./backend-contract.ts"
export { dataLabelsEn, dataLabelsEs, featureLabelsEn, featureLabelsEs } from "../core/data-labels.ts"
