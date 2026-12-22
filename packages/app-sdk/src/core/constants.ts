export const SortDirection = { asc: "asc", desc: "desc" } as const
export type SortDirection = (typeof SortDirection)[keyof typeof SortDirection]

export const CursorDirection = { forward: "forward", backward: "backward" } as const
export type CursorDirection = (typeof CursorDirection)[keyof typeof CursorDirection]

export const PagePositionKind = { page: "page", cursor: "cursor" } as const
export type PagePositionKind = (typeof PagePositionKind)[keyof typeof PagePositionKind]

export const TotalKind = { exact: "exact", estimate: "estimate", none: "none" } as const
export type TotalKind = (typeof TotalKind)[keyof typeof TotalKind]

export const ServiceErrorKind = {
  validation: "validation",
  conflict: "conflict",
  forbidden: "forbidden",
  notFound: "not-found",
  network: "network",
  server: "server",
  aborted: "aborted",
} as const
export type ServiceErrorKind = (typeof ServiceErrorKind)[keyof typeof ServiceErrorKind]

/** What a call acts on: nothing, a row, rows, rows by id (a service's write), or every row a query matches. */
export const TargetKind = { none: "none", row: "row", rows: "rows", ids: "ids", query: "query" } as const
export type TargetKind = (typeof TargetKind)[keyof typeof TargetKind]

export const ResourceAction = {
  list: "list",
  get: "get",
  create: "create",
  update: "update",
  remove: "remove",
  restore: "restore",
  export: "export",
  import: "import",
  history: "history",
} as const
export type ResourceAction = (typeof ResourceAction)[keyof typeof ResourceAction]

export const ColumnKind = {
  text: "text",
  number: "number",
  currency: "currency",
  date: "date",
  datetime: "datetime",
  relativeTime: "relativeTime",
  boolean: "boolean",
  status: "status",
  badge: "badge",
  avatar: "avatar",
  link: "link",
  tags: "tags",
} as const
export type ColumnKind = (typeof ColumnKind)[keyof typeof ColumnKind]

export const FieldKind = {
  text: "text",
  textarea: "textarea",
  email: "email",
  password: "password",
  number: "number",
  currency: "currency",
  date: "date",
  datetime: "datetime",
  time: "time",
  duration: "duration",
  select: "select",
  radio: "radio",
  checkbox: "checkbox",
  switch: "switch",
  tags: "tags",
  color: "color",
  file: "file",
  image: "image",
  markdown: "markdown",
  resource: "resource",
  rows: "rows",
  object: "object",
  recurrence: "recurrence",
} as const
export type FieldKind = (typeof FieldKind)[keyof typeof FieldKind]

export const FilterKind = {
  select: "select",
  multiSelect: "multiSelect",
  resource: "resource",
  dateRange: "dateRange",
  numberRange: "numberRange",
  boolean: "boolean",
  search: "search",
  checkbox: "checkbox",
} as const
export type FilterKind = (typeof FilterKind)[keyof typeof FilterKind]

export const Align = { start: "start", end: "end" } as const
export type Align = (typeof Align)[keyof typeof Align]

export const MobileSlot = { title: "title", description: "description", meta: "meta" } as const
export type MobileSlot = (typeof MobileSlot)[keyof typeof MobileSlot]

export const FormStage = { create: "create", edit: "edit" } as const
export type FormStage = (typeof FormStage)[keyof typeof FormStage]

export const ActionScope = { row: "row", global: "global" } as const
export type ActionScope = (typeof ActionScope)[keyof typeof ActionScope]

export const Concurrency = { block: "block", switch: "switch", queue: "queue" } as const
export type Concurrency = (typeof Concurrency)[keyof typeof Concurrency]

export const SelectionMode = { none: "none", single: "single", multiple: "multiple" } as const
export type SelectionMode = (typeof SelectionMode)[keyof typeof SelectionMode]

export const SelectionKind = { ids: "ids", query: "query" } as const
export type SelectionKind = (typeof SelectionKind)[keyof typeof SelectionKind]

export const DraftPersist = { memory: "memory", local: "local" } as const
export type DraftPersist = (typeof DraftPersist)[keyof typeof DraftPersist]

const FlowPersist = { url: "url", local: "local" } as const
type FlowPersist = (typeof FlowPersist)[keyof typeof FlowPersist]

export const FileFormat = { csv: "csv", xlsx: "xlsx" } as const
export type FileFormat = (typeof FileFormat)[keyof typeof FileFormat]

/** What `defineExport` writes: `FileFormat` and JSON. */
export const ExportFormat = { ...FileFormat, json: "json" } as const
export type ExportFormat = (typeof ExportFormat)[keyof typeof ExportFormat]

export const ImportMode = { create: "create", upsert: "upsert" } as const
export type ImportMode = (typeof ImportMode)[keyof typeof ImportMode]

export const JobState = {
  queued: "queued",
  running: "running",
  done: "done",
  failed: "failed",
  cancelled: "cancelled",
} as const
export type JobState = (typeof JobState)[keyof typeof JobState]

export const LiveEventType = {
  created: "created",
  updated: "updated",
  removed: "removed",
  restored: "restored",
  invalidate: "invalidate",
} as const
export type LiveEventType = (typeof LiveEventType)[keyof typeof LiveEventType]

export const NavMatch = { exact: "exact", prefix: "prefix" } as const
export type NavMatch = (typeof NavMatch)[keyof typeof NavMatch]

export const RouterKind = {
  tanstack: "tanstack",
  hash: "hash",
  history: "history",
  memory: "memory",
  react: "react",
  next: "next",
} as const
export type RouterKind = (typeof RouterKind)[keyof typeof RouterKind]

export const VersionRead = { etag: "etag", field: "field" } as const
export type VersionRead = (typeof VersionRead)[keyof typeof VersionRead]

export const VersionSend = { ifMatch: "ifMatch", field: "field" } as const
export type VersionSend = (typeof VersionSend)[keyof typeof VersionSend]

export const ResourceFormMode = { inline: "inline", dialog: "dialog", drawer: "drawer", page: "page" } as const
export type ResourceFormMode = (typeof ResourceFormMode)[keyof typeof ResourceFormMode]

export const ResourceDetailMode = { page: "page", drawer: "drawer" } as const
export type ResourceDetailMode = (typeof ResourceDetailMode)[keyof typeof ResourceDetailMode]

export const RelationKind = {
  belongsTo: "belongsTo",
  hasMany: "hasMany",
  manyToMany: "manyToMany",
  embeds: "embeds",
} as const
export type RelationKind = (typeof RelationKind)[keyof typeof RelationKind]

/** What a relation shows when the session can't read the related resource. */
export const RelationDenied = { showId: "show-id", hide: "hide" } as const
export type RelationDenied = (typeof RelationDenied)[keyof typeof RelationDenied]

export const RowsMode = { tab: "tab", section: "section", list: "list", inline: "inline" } as const
export type RowsMode = (typeof RowsMode)[keyof typeof RowsMode]

export const CreateMode = { text: "text", form: "form" } as const
export type CreateMode = (typeof CreateMode)[keyof typeof CreateMode]

/** How a list's changes reach the browser's history: pushed, so Back undoes a page, a filter or a sort. */
export const ListHistory = { push: "push", replace: "replace" } as const
export type ListHistory = (typeof ListHistory)[keyof typeof ListHistory]

export const ScreenKind = { list: "list", create: "create", detail: "detail", edit: "edit" } as const
export type ScreenKind = (typeof ScreenKind)[keyof typeof ScreenKind]

/** The record page's own tabs, each on its own path: `/contracts/7/history` for a resource with `audit.history`. */
export const ResourceTab = { history: "history" } as const
export type ResourceTab = (typeof ResourceTab)[keyof typeof ResourceTab]

export const ValueType = {
  string: "string",
  number: "number",
  boolean: "boolean",
  object: "object",
  function: "function",
  undefined: "undefined",
  bigint: "bigint",
} as const
export type ValueType = (typeof ValueType)[keyof typeof ValueType]

export const JsonType = {
  string: "string",
  number: "number",
  integer: "integer",
  boolean: "boolean",
  array: "array",
  object: "object",
  null: "null",
} as const
export type JsonType = (typeof JsonType)[keyof typeof JsonType]

export const JsonFormat = {
  email: "email",
  uri: "uri",
  url: "url",
  uuid: "uuid",
  date: "date",
  dateTime: "date-time",
  time: "time",
  duration: "duration",
  password: "password",
} as const
export type JsonFormat = (typeof JsonFormat)[keyof typeof JsonFormat]

/**
 * Why a decision denies: a rule, a `can` or the server (`refused`), the state now (`unavailable`), a person's no
 * (`declined`), or nothing known yet to decide by (`unknown`: who's signed in is loading, or no record is chosen).
 */
export const RefusalKind = {
  refused: "refused",
  unavailable: "unavailable",
  declined: "declined",
  unknown: "unknown",
} as const
export type RefusalKind = (typeof RefusalKind)[keyof typeof RefusalKind]

/** Whether who's signed in is known: the app's `me()` answered (`answered`), hasn't yet (`loading`) or failed. */
export const SessionStatus = { answered: "answered", loading: "loading", failed: "failed" } as const
export type SessionStatus = (typeof SessionStatus)[keyof typeof SessionStatus]

/** What a check answers: it may run, it may not, or someone must approve it first. */
export const DecisionKind = { allowed: "allowed", denied: "denied", needsApproval: "needs-approval" } as const
export type DecisionKind = (typeof DecisionKind)[keyof typeof DecisionKind]

/** What a `needs-approval` decision waits for: its person's yes, `confirm`. */
export const Oversight = { confirm: "confirm" } as const
export type Oversight = (typeof Oversight)[keyof typeof Oversight]

/**
 * What an agent may do with an action: `ask` its person first (a person's press opens no dialog for it), or `never`
 * (left out of the agent's tools, and refused). An action with `confirm` asks unless it says otherwise.
 */
export const AgentPolicy = { ask: "ask", never: "never" } as const
export type AgentPolicy = (typeof AgentPolicy)[keyof typeof AgentPolicy]

export const ErrorReason = {
  network: "network",
  timeout: "timeout",
  unauthorized: "unauthorized",
  sessionExpired: "session-expired",
  forbidden: "forbidden",
  notFound: "not-found",
  conflict: "conflict",
  editConflict: "edit-conflict",
  validation: "validation",
  rateLimited: "rate-limited",
  server: "server",
  unknown: "unknown",
  aborted: "aborted",
} as const
export type ErrorReason = (typeof ErrorReason)[keyof typeof ErrorReason]

/**
 * Where an action's outcome shows: `inline` beside the control that ran it (an action's error by default), `toast`
 * (its success by default), `page` in the page's `FeedbackRegion`, `dialog` for an edit conflict, `silent` nowhere.
 */
export const FeedbackPlace = {
  inline: "inline",
  toast: "toast",
  page: "page",
  dialog: "dialog",
  silent: "silent",
} as const
export type FeedbackPlace = (typeof FeedbackPlace)[keyof typeof FeedbackPlace]

/** A read retries on its own; a write only when repeating it can't do it twice. */
export const Operation = { query: "query", mutation: "mutation" } as const
export type Operation = (typeof Operation)[keyof typeof Operation]

/**
 * Whether a write may run again after a failure: `none` never retries, `idempotent` repeats safely (a PUT, a "set
 * status"), `key` sends one idempotency key for the submit, the same on every retry, so the server runs it once.
 */
export const Idempotency = { none: "none", idempotent: "idempotent", key: "key" } as const
export type Idempotency = (typeof Idempotency)[keyof typeof Idempotency]

export const ActionStatus = { idle: "idle", pending: "pending", success: "success", error: "error" } as const
export type ActionStatus = (typeof ActionStatus)[keyof typeof ActionStatus]
/** `hold` keeps rows a background reload found behind a "N new rows" banner; `show` puts them in at once. */
export const NewRows = { hold: "hold", show: "show" } as const
export type NewRows = (typeof NewRows)[keyof typeof NewRows]

export const FormLayout = { stack: "stack", grid: "grid" } as const
export type FormLayout = (typeof FormLayout)[keyof typeof FormLayout]
