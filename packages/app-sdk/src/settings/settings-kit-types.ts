import type { AppError } from "../errors/define-errors.ts"
import type { MessageValues } from "../i18n/define-locale.ts"
import type { StandardIssue } from "../resource/schema.ts"

/**
 * What settings word and classify with: the package's catalog and error policy, or, in a light entry, a stand-in that
 * loads them the first time they're asked for.
 */
export type SettingsKit = {
  text(key: string, values?: MessageValues): string
  issues(issues: readonly StandardIssue[]): string
  classify(error: unknown): AppError | Promise<AppError>
  isEditConflict(error: AppError): boolean
  /** The kit with every text at hand. */
  ready(): SettingsKit | Promise<SettingsKit>
}
