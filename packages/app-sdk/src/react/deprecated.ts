import type { UseActionDialogOptions } from "./hooks/use-action-dialog.ts"
import type { UseActionFormOptions } from "./hooks/use-action-form.ts"
import type { UseCapabilityOptions } from "./hooks/use-capability.ts"
import type { UseEditConflictOptions } from "./hooks/use-edit-conflict.ts"
import type { UseIdleHoldOptions } from "./hooks/use-idle-timeout.ts"
import type { UseJobsOptions } from "./hooks/use-job.ts"
import type { UseDocumentTitleOptions } from "./hooks/use-nav.ts"
import type { UseNewRowsCountOptions } from "./hooks/use-new-rows-count.ts"
import type { UseNotificationsOptions } from "./hooks/use-notifications.ts"
import type { UsePollUntilOptions } from "./hooks/use-poll-until.ts"
import type { UseResourceListOptions } from "./hooks/use-resource.ts"
import type { UseResourceCountOptions } from "./hooks/use-resource-count.ts"
import type { UseResourceFeedOptions } from "./hooks/use-resource-feed.ts"
import type { UseResourceHistoryOptions } from "./hooks/use-resource-history.ts"
import type { UseResourceOptionsOptions } from "./hooks/use-resource-options.ts"
import type { UseThreadOptions } from "./hooks/use-thread.ts"

/** @deprecated Use `UseActionDialogOptions`. */
export type ActionDialogOptions<R> = UseActionDialogOptions<R>
/** @deprecated Use `UseActionFormOptions`. */
export type ActionFormOptions<R> = UseActionFormOptions<R>
/** @deprecated Use `UseCapabilityOptions`. */
export type CapabilityHookOptions = UseCapabilityOptions
/** @deprecated Use `UseEditConflictOptions`. */
export type EditConflictOptions<T> = UseEditConflictOptions<T>
/** @deprecated Use `UseIdleHoldOptions`. */
export type IdleHoldOptions = UseIdleHoldOptions
/** @deprecated Use `UseJobsOptions`. */
export type JobsOptions = UseJobsOptions
/** @deprecated Use `UseDocumentTitleOptions`. */
export type DocumentTitleOptions = UseDocumentTitleOptions
/** @deprecated Use `UseNewRowsCountOptions`. */
export type NewRowsCountOptions = UseNewRowsCountOptions
/** @deprecated Use `UseNotificationsOptions`. */
export type NotificationsHookOptions<Kind extends string> = UseNotificationsOptions<Kind>
/** @deprecated Use `UsePollUntilOptions`. */
export type UsePollOptions = UsePollUntilOptions
/** @deprecated Use `UseResourceCountOptions`. */
export type ResourceCountOptions<F = Record<string, unknown>> = UseResourceCountOptions<F>
/** @deprecated Use `UseResourceFeedOptions`. */
export type ResourceFeedOptions<F> = UseResourceFeedOptions<F>
/** @deprecated Use `UseResourceHistoryOptions`. */
export type ResourceHistoryOptions<T> = UseResourceHistoryOptions<T>
/** @deprecated Use `UseResourceOptionsOptions`. */
export type ResourceOptionsRead<T, F> = UseResourceOptionsOptions<T, F>
/** @deprecated Use `UseResourceListOptions`. */
export type ResourceListOptions<T, F, Id> = UseResourceListOptions<T, F, Id>
/** @deprecated Use `UseThreadOptions`. */
export type ThreadHookOptions<P> = UseThreadOptions<P>
