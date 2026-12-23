/**
 * For Eskais UI's registry blocks: the React plumbing they share. No stability guarantee across minors; an app imports
 * from `@eskais/app-sdk/react` and its feature entries.
 */

export {
  type ActionOverrides,
  type ConfirmWords,
  type NoticeLayer,
  type NoticeRun,
  runsAtOnce,
} from "../action-notice.ts"
export { type NewRowsCountState, type UseNewRowsCountOptions, useNewRowsCount } from "../hooks/use-new-rows-count.ts"
export { type NewRowsState, useHeldSource, useNewRows } from "../hooks/use-new-rows.ts"
export {
  activeSessionOf,
  type ResourceTableQuery,
  resourceDetailKey,
  resourceRecordKey,
  resourceSourceKey,
} from "../keys.ts"
export {
  type ResourceOptionsController,
  type ResourceOptionsControllerActions,
  type ResourceOptionsControllerOptions,
  type ResourceOptionsSnapshot,
  resourceOptionsQuery,
} from "../options-controller.ts"
export { relationContext } from "../relation-context.ts"
export { type RunActionOptions, runAction } from "../run-action.ts"
