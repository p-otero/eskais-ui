export const ProblemSeverity = { error: "error", warning: "warning" } as const
export type ProblemSeverity = (typeof ProblemSeverity)[keyof typeof ProblemSeverity]

export const AppProblemCode = {
  actionLabel: "action-label",
  untranslatedLabel: "untranslated-label",
  unusedTranslation: "unused-translation",
  wordModules: "word-modules",
  navMissingResource: "nav-missing-resource",
  destructiveWithoutConfirm: "destructive-without-confirm",
  actionRequest: "action-request",
  shortcut: "shortcut",
  fieldLabel: "field-label",
  resourceName: "resource-name",
  protectedTitle: "protected-title",
  uncheckedId: "unchecked-id",
  rawFetch: "raw-fetch",
  tenantTransport: "tenant-transport",
  tenantField: "tenant-field",
  tenantUndeclared: "tenant-undeclared",
  appModule: "app-module",
} as const
export type AppProblemCode = (typeof AppProblemCode)[keyof typeof AppProblemCode]

export type AppProblem = {
  severity: ProblemSeverity
  code: AppProblemCode
  message: string
  resource?: string
  action?: string
  /** A nav item's id. */
  item?: string
  key?: string
  locales?: readonly string[]
  file?: string
  line?: number
  suggestion?: string
}
