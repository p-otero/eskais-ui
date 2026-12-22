import { ConflictChoice } from "../concurrency/concurrency.ts"
import type { ErrorReason, JobState } from "./constants.ts"
import type { actionEn } from "../i18n/catalog-en-parts.ts"
import {
  boardLabelsEn,
  boardLabelsEs,
  dashboardLabelsEn,
  dashboardLabelsEs,
  type BoardLabels,
  type DashboardLabels,
} from "./board-labels.ts"
import {
  consentLabelsEn,
  consentLabelsEs,
  flowLabelsEn,
  flowLabelsEs,
  type ConsentLabels,
  type FlowLabels,
} from "./flow-labels.ts"
import { governanceLabelsEn, governanceLabelsEs, type GovernanceLabels } from "./governance-labels.ts"
import { historyLabelsEn, historyLabelsEs, type HistoryLabels } from "./history-labels.ts"
import { linesLabelsEn, linesLabelsEs, type LinesLabels } from "./lines-labels.ts"
import { scheduleLabelsEn, scheduleLabelsEs, type ScheduleLabels } from "./schedule-labels.ts"
import { seriesLabelsEn, seriesLabelsEs, type SeriesLabels } from "./series-labels.ts"
import { threadLabelsEn, threadLabelsEs, type ThreadLabels } from "./thread-labels.ts"
import {
  assigneeLabelsEn,
  assigneeLabelsEs,
  workflowLabelsEn,
  workflowLabelsEs,
  type AssigneeLabels,
  type WorkflowLabels,
} from "./workflow-labels.ts"
import { notificationsLabelsEn, notificationsLabelsEs, type NotificationsScreenLabels } from "./notifications-labels.ts"
import { appearanceLabelsEn, appearanceLabelsEs, type AppearanceScreenLabels } from "./appearance-labels.ts"
import { paletteLabelsEn, paletteLabelsEs, type PaletteLabels } from "./palette-labels.ts"

export type ImportCounts = { created: number; updated: number; failed: number; cancelled: boolean }

export type ControlLabels = {
  refreshing: string
  filters: {
    chip: (field: string, summary: string) => string
    selected: (count: number, locale?: string) => string
    any: string
    from: string
    to: string
    min: string
    max: string
    value: string
    comparison: string
    operators: { eq: string; neq: string; lt: string; lte: string; gt: string; gte: string; between: string }
  }
  combobox: {
    trigger: string
    clear: string
    remove: (label: string) => string
    error: string
    empty: (query: string) => string
    count: (count: number, hasMore: boolean, locale?: string) => string
  }
  files: { list: string; remove: (name: string) => string; rejected: (name: string) => string }
  date: { clear: string; previousMonth: string; nextMonth: string; start: string; end: string }
  time: string
  colorValue: string
}

export type WorkLabels = {
  pollTimedOut: string
  liveReconnecting: string
  jobs: string
  /** "Background jobs, 2 running". */
  jobsRunning: (count: number, locale?: string) => string
  noJobs: string
  jobStates: Readonly<Record<JobState, string>>
  /** "3 of 10". */
  jobProgress: (done: number, total: number, locale?: string) => string
  cancelJob: (label: string) => string
  dismissJob: (label: string) => string
  download: (label: string) => string
  jobDone: (label: string) => string
  jobFailed: (label: string) => string
  cantCancel: string
  /** "Available again in 42 seconds". */
  availableIn: (seconds: number, locale?: string) => string
}

export type UploadLabels = {
  /** "Invoice uploads": the group agents reach a field's uploads through. */
  tool: (label: string) => string
  waiting: string
  uploading: (name: string) => string
  done: (name: string) => string
  cancelled: string
  cancel: (name: string) => string
  retry: (name: string) => string
  remove: (name: string) => string
  /** Beside a form's submit, held while a file is still being sent. */
  busy: string
  issues: {
    type: (name: string) => string
    /** `max` is already formatted: "5 MB". */
    size: (name: string, max: string) => string
    count: (name: string, max: number, locale?: string) => string
    invalid: (name: string) => string
  }
}

/** `field` is its form path (`lines.2.quantity`), for a sentence the catalog has for that field alone. */
export type IssueText = {
  code: string
  params: Record<string, unknown>
  field?: string
  label?: string
  message?: string
}

export type RowRange = {
  from: number
  to: number
  total?: number | undefined
  estimate?: boolean | undefined
  /** The page shown, 1-based. */
  page?: number | undefined
  /** How many pages there are, when the total is exact. */
  pageCount?: number | undefined
}

/** `one` and `other` are the resource's label in the singular and the plural. */
export type DataLabels = {
  create: (one: string) => string
  /** A form's submit button for a new record: "Create product". */
  createRecord: (one: string) => string
  /** A form's submit button for a record that exists. */
  saveChanges: string
  edit: string
  editRecord: (title: string) => string
  /** A record's state with how long it has been in it: "Paid for 3 days". */
  inStateFor: (state: string, duration: string) => string
  remove: string
  restore: string
  save: string
  cancel: string
  undo: string
  /** An action's success notice when it says nothing of its own. */
  done: string
  open: string
  back: string
  retry: string
  records: (other: string) => string
  listTool: (other: string) => string
  removeRecords: (other: string) => string
  rowActions: (title: string) => string
  /** A row's selection checkbox: "Select Acme". */
  selectRow: (title: string) => string
  /** The header checkbox that selects every row on the page. */
  selectPage: string
  /** "Quick create country": the group agents create a record through from a combobox. */
  quickCreate: (one: string) => string
  createOption: (text: string) => string
  creatingOption: (text: string) => string
  empty: (other: string) => string
  /** The live status of a list with no rows, beside `empty`: "0 results". */
  noResults: string
  errorTitle: (other: string) => string
  /** A record that couldn't be read, with a retry. */
  errorTitleOne: (one: string) => string
  notFound: (one: string) => string
  forbidden: (one: string) => string
  notAllowed: string
  /** Why an action whose `visible` is false for a record refuses an agent's call on it. */
  actionNotOffered: string
  /** Why every check waits while the app's `me()` hasn't answered: who acts isn't known yet. */
  whoUnknown: string
  /** Why every check waits once the app's `me()` failed: who acts couldn't be read. */
  whoFailed: string
  /** Why a check waits when its `can` threw. */
  checkFailed: string
  forbiddenPage: string
  /** The heading of a path no screen has. */
  notFoundPage: string
  /**
   * The sentence an agent's step or the calling code reads when an action doesn't run. `reason` comes without its
   * full stop, in the app's language when it comes from a permission rule: "orders.markPaid isn't available: …".
   */
  refusal: {
    unavailable: (action: string, reason: string) => string
    /** "start was refused." */
    refused: (action: string) => string
    /** "update was refused: the record changed since it was read." */
    refusedBecause: (action: string, reason: string) => string
  }
  newRows: (count: number, locale?: string) => string
  /** Confirm's yes and alert's button. */
  confirm: string
  ok: string
  range: (range: RowRange, locale?: string) => string
  /** "Page 2 of 16", or "Page 2" without an exact total: a table's footer with `footer={ServerDataTableFooter.page}`. */
  pageOf: (range: RowRange, locale?: string) => string
  loading: string
  search: (other: string) => string
  filters: (other: string) => string
  pageSize: string
  addFilter: string
  resetFilters: string
  applyFilters: string
  removeFilter: (field: string) => string
  previousPage: string
  nextPage: string
  /** A page link's name; `pageCount` lets it say "Page 2 of 16". */
  page: (page: number, pageCount?: number) => string
  pagination: (other: string) => string
  loadMore: string
  showDeleted: string
  columns: string
  selected: (count: number, locale?: string) => string
  selectAllMatching: (count: number, other: string, locale?: string) => string
  allMatchingSelected: (count: number, other: string, locale?: string) => string
  clearSelection: string
  exportCsv: string
  importCsv: string
  next: string
  close: string
  stop: string
  exportTooLarge: (count: number, limit: number, locale?: string) => string
  /** `count` is how many records it deletes: 1 for one record. */
  confirmRemove: (target: string, count?: number) => string
  confirmRemoveDescription: string
  /** The confirmation's button, when it isn't `remove`: "Yes, delete it". */
  confirmRemoveButton?: string
  removeAgentConfirm: (target: string) => string
  removed: (count: number, other: string, locale?: string) => string
  removedOne: (title: string) => string
  created: (title: string) => string
  saved: (title: string) => string
  restored: (count: number, locale?: string) => string
  failed: string
  unsavedChanges: string
  discard: string
  keepEditing: string
  draftFound: (date: Date, locale?: string) => string
  draft: (title: string) => string
  /** Why a draft can't be restored. */
  noDraft: string
  restoreDraft: string
  discardDraft: string
  favorites: string
  recents: string
  pin: (label: string) => string
  unpin: (label: string) => string
  goTo: string
  pages: string
  actions: string
  moreActions: string
  breadcrumb: string
  audit: { createdAt: string; createdBy: string; updatedAt: string; updatedBy: string }
  yes: string
  no: string
  notSet: string
  /** Beside an amount being typed whose currency isn't known yet. */
  currencyUnknown: string
  /** An amount whose currency the record doesn't say: "12.34, unknown currency". */
  unknownCurrency: (amount: string) => string
  /** The same for one stored in minor units, whose decimals aren't known either. */
  unknownMinorUnits: (amount: string) => string
  dropFile: string
  browseFiles: string
  /** Under an import's drop zone, the columns it can fill: "Columns: Name, Email". */
  fileColumns: (names: string) => string
  /** Under an upload's drop zone, after the types it takes: "up to 5 MB". */
  fileUpTo: (size: string) => string
  /** `image/*` in words, under an upload's drop zone. */
  imageFiles: string
  controls: ControlLabels
  /** `undefined` keeps the form's own English text. */
  issues: (issue: IssueText) => string | undefined
  missingRecord: (id: string) => string
  addRow: string
  removeRow: (row: number) => string
  invalidDuration: string
  errors: Readonly<Record<ErrorReason, string>>
  /** "3 done, 2 failed". */
  bulkResult: (succeeded: number, failed: number, locale?: string) => string
  retryFailed: (count: number, locale?: string) => string
  /** Why a resource refuses a use it doesn't offer, as an agent or a disabled control reads it. */
  refusals: {
    readOnly: string
    noSoftDelete: string
    noHistory: string
    /** A file an import doesn't read: "this import takes csv, xlsx files". */
    importFormats: (formats: string) => string
    /** A format an export doesn't write: "this export takes csv, xlsx files". */
    exportFormats: (formats: string) => string
    exportTooLarge: (count: number, limit: number, locale?: string) => string
    /** A board column that holds as many cards as its WIP limit. */
    columnFull: (column: string, limit: number) => string
    noSelection: string
    nothingSelected: string
    /** "the record has no invoice". */
    recordLacks: (name: string) => string
    noExport: string
    emptyText: string
    stillLoading: string
    alreadyRunning: string
    /** An action that asks first, pressed where no `NavDialogs` can ask. */
    confirmHost: string
    fieldReadOnly: string
    /** Said of a field its rule leaves out, to an agent that gave it. */
    fieldHidden: string
    recordChanged: string
    noRecordPage: string
    nothingToRetry: string
  }
  /** The import button when it takes more than CSV. */
  importFile: string
  exportXlsx: string
  /** The export menu's button, when it offers more than one format. */
  exportFile: string
  exportJson: string
  /** A large export that went to a background job. */
  exportStarted: string
  /** Read by screen readers on a table's editable cell: how to start editing. */
  editCell: string
  /** The first cell of a table's totals row. */
  totals: string
  /** When an optimistic change failed and was put back. */
  reverted: string
}

/** A list's saved views. */
export type ViewLabels = {
  views: (other: string) => string
  allRows: string
  /** The view picker's first option: the list as it starts, with no saved view applied. */
  standardView: string
  saveView: string
  viewName: string
  removeView: (label: string) => string
  removeViews: (other: string) => string
  confirmRemoveView: (label: string) => string
  viewOptions: (label: string) => string
  viewModified: string
  saveViewChanges: string
  renameView: string
  defaultView: string
  setDefaultView: string
  unsetDefaultView: string
  onlyThisBrowser: string
}

/** Importing records from a file. */
export type ImportLabels = {
  importTitle: (other: string) => string
  /** The group agents import rows through. */
  importTool: (other: string) => string
  importNoRows: string
  columnField: (column: string) => string
  skipColumn: string
  importReady: (valid: number, invalid: number, locale?: string) => string
  /** After a server's dry run: "2 to create, 1 to update". */
  importPlanned: (created: number, updated: number, locale?: string) => string
  importRows: (count: number, locale?: string) => string
  downloadErrors: string
  importing: (done: number, total: number, locale?: string) => string
  importSummary: (counts: ImportCounts, locale?: string) => string
  /** The values a rule leaves out of their rows: "2 values left out". */
  importLeftOut: (count: number, locale?: string) => string
  /** The same for one field, with its rows: "3, 5". */
  importLeftOutOf: (field: string, count: number, lines: string, locale?: string) => string
  line: string
  errorColumn: string
  importUnreadable: string
  sheet: string
}

/** What running an action, asking first and telling how it went say: a part of `DataLabels`, from `actionLabelsOf`. */
export type ActionLabels = Pick<DataLabels, Exclude<keyof typeof actionEn, "refusals">> & {
  refusals: Pick<DataLabels["refusals"], keyof typeof actionEn.refusals>
}

export type SessionLabels = {
  idleTitle: string
  /** `time` is what's left: "0:42". */
  idleCountdown: (time: string) => string
  staySignedIn: string
  signOut: string
  signIn: string
  email: string
  password: string
  emailRequired: string
  passwordRequired: string
  unknownAccount: string
  wrongCredentials: string
}

/** What `resourceHandler` answers a request it refuses or fails, in the request's language. */
export type HandlerLabels = {
  /** A path deeper than one id. */
  noPath: string
  noRecord: string
  signedOut: string
  notAllowed: string
  notJson: string
  idChanged: string
  /** An update that moves a route param or the scope's key. */
  keyChanged: (key: string) => string
  notAFilter: (key: string) => string
  changed: string
  updateNeedsId: string
  createOnCollection: string
  removeById: string
  /** An unexpected error, whose own message stays on the server. */
  failed: string
}

/** The language switcher's name, and why a language can't be chosen. */
export type LanguageLabels = {
  label: string
  unsupported: (code: string) => string
  onServer: string
}

/** The tenant switcher's name, and why a tenant can't be switched to or created. */
export type TenantLabels = {
  label: string
  current: (name: string) => string
  create: string
  loading: string
  unknown: (name: string) => string
  cantSwitch: (name: string) => string
  cantCreate: string
  noCreate: string
  none: string
  failed: string
}

/** A saved view's sharing: who sees it, and why it can't be shared or changed. */
export type ViewSharingLabels = {
  share: string
  shareView: (label: string) => string
  audience: string
  onlyYou: string
  everyone: string
  role: (name: string) => string
  team: (name: string) => string
  shared: string
  sharedWith: (names: string) => string
  notOwner: (label: string) => string
  cantShare: string
  cantShareWith: (name: string) => string
  signedOut: string
  noView: (id: string) => string
  localOnly: string
}

/** Each settings' own texts go under `settings.<key>` in the catalog: `title`, `fields`, `values`. */
export type SettingsScreenLabels = {
  title: string
  saved: string
  reset: string
  /** A versioned save over a newer version. */
  changed: string
}

export type EditConflictLabels = {
  title: (title: string) => string
  description: string
  field: string
  yours: string
  theirs: string
  original: string
  keepMine: string
  takeTheirs: string
  merge: string
  choice: (field: string) => string
  /** The alert over a stale save: "This product was changed by someone else." */
  changed: (one: string) => string
  /** What Reload does to the edit. */
  changedDescription: string
  reload: string
  saveAnyway: string
  /** Why a save has no record to write. */
  noRecord: string
  /** Why Save anyway has nothing to settle. */
  noConflict: string
  /** Why a conflict can't be settled while it saves. */
  saving: string
  /** Why a field can't be chosen: none by that key differs. */
  noField: (field: string) => string
  /** Why a side can't be chosen: it's `mine` or `theirs`. */
  noSide: (side: string) => string
}

const count = (value: number, locale?: string) => new Intl.NumberFormat(locale).format(value)
const day = (date: Date, locale?: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date)

export const dataLabelsEn: DataLabels & ViewLabels & ImportLabels = {
  create: (one) => `New ${one.toLocaleLowerCase()}`,
  createRecord: (one) => `Create ${one.toLocaleLowerCase()}`,
  saveChanges: "Save changes",
  edit: "Edit",
  editRecord: (title) => `Edit ${title}`,
  inStateFor: (state, duration) => `${state} for ${duration}`,
  remove: "Delete",
  restore: "Restore",
  save: "Save",
  cancel: "Cancel",
  undo: "Undo",
  done: "Done",
  open: "Open",
  back: "Back",
  retry: "Try again",
  records: (other) => `${other} records`,
  listTool: (other) => `${other} list`,
  removeRecords: (other) => `Remove ${other.toLocaleLowerCase()}`,
  rowActions: (title) => `Actions for ${title}`,
  selectRow: (title) => `Select ${title}`,
  selectPage: "Select all rows on this page",
  quickCreate: (one) => `Quick create ${one.toLocaleLowerCase()}`,
  createOption: (text) => `Create “${text}”`,
  creatingOption: (text) => `Creating “${text}”…`,
  empty: (other) => `No ${other.toLocaleLowerCase()}`,
  noResults: "0 results",
  errorTitle: (other) => `Couldn't load ${other.toLocaleLowerCase()}`,
  errorTitleOne: (one) => `Couldn't load this ${one.toLocaleLowerCase()}`,
  notFound: (one) => `This ${one.toLocaleLowerCase()} doesn't exist.`,
  forbidden: (one) => `You can't see this ${one.toLocaleLowerCase()}.`,
  notAllowed: "You don't have permission",
  actionNotOffered: "This action doesn't apply to this record",
  whoUnknown: "Still checking who's signed in",
  whoFailed: "Couldn't check who's signed in",
  checkFailed: "This couldn't be checked",
  forbiddenPage: "You don't have access to this page.",
  notFoundPage: "Page not found",
  refusal: {
    unavailable: (action, reason) => `${action} isn't available: ${reason}.`,
    refused: (action) => `${action} was refused.`,
    refusedBecause: (action, reason) => `${action} was refused: ${reason}.`,
  },
  newRows: (value, locale) => `Show ${count(value, locale)} new ${value === 1 ? "row" : "rows"}`,
  confirm: "Confirm",
  ok: "OK",
  range: ({ from, to, total, estimate }, locale) => {
    const shown = `Showing ${count(from, locale)}–${count(to, locale)}`
    if (total === undefined) return shown
    return `${shown} of ${estimate === true ? "about " : ""}${count(total, locale)}`
  },
  pageOf: ({ page = 1, pageCount }, locale) =>
    pageCount === undefined
      ? `Page ${count(page, locale)}`
      : `Page ${count(page, locale)} of ${count(pageCount, locale)}`,
  loading: "Loading…",
  search: (other) => `Search ${other.toLocaleLowerCase()}`,
  filters: (other) => `${other} filters`,
  pageSize: "Rows per page",
  addFilter: "Add filter",
  resetFilters: "Reset filters",
  applyFilters: "Apply filters",
  removeFilter: (field) => `Remove ${field} filter`,
  previousPage: "Previous page",
  nextPage: "Next page",
  page: (page) => `Page ${String(page)}`,
  pagination: (other) => `${other} pages`,
  loadMore: "Load more",
  showDeleted: "Show deleted",
  columns: "Columns",
  views: (other) => `${other} views`,
  allRows: "All",
  standardView: "Default view",
  saveView: "Save view",
  viewName: "View name",
  removeView: (label) => `Delete view ${label}`,
  removeViews: (other) => `Delete ${other.toLocaleLowerCase()} views`,
  confirmRemoveView: (label) => `Delete the view ${label}?`,
  viewOptions: (label) => `Options for view ${label}`,
  viewModified: "Modified",
  saveViewChanges: "Save changes",
  renameView: "Rename",
  defaultView: "Default",
  setDefaultView: "Make default",
  unsetDefaultView: "Stop using as default",
  onlyThisBrowser: "Only in this browser",
  selected: (value, locale) => `${count(value, locale)} selected`,
  selectAllMatching: (value, other, locale) => `Select all ${count(value, locale)} ${other.toLocaleLowerCase()}`,
  allMatchingSelected: (value, other, locale) =>
    `All ${count(value, locale)} ${other.toLocaleLowerCase()} that match are selected`,
  clearSelection: "Clear selection",
  exportCsv: "Export CSV",
  importCsv: "Import CSV",
  importTitle: (other) => `Import ${other.toLocaleLowerCase()}`,
  importTool: (other) => `${other} import`,
  importNoRows: "The file has no rows under its header.",
  columnField: (column) => `Field for ${column}`,
  skipColumn: "Don't import",
  next: "Next",
  close: "Close",
  importReady: (valid, invalid, locale) =>
    `${count(valid, locale)} ${valid === 1 ? "row" : "rows"} ready, ${count(invalid, locale)} with errors`,
  importPlanned: (created, updated, locale) =>
    `${count(created, locale)} to create, ${count(updated, locale)} to update`,
  importRows: (value, locale) => `Import ${count(value, locale)} ${value === 1 ? "row" : "rows"}`,
  downloadErrors: "Download rows with errors",
  importing: (done, total, locale) => `Imported ${count(done, locale)} of ${count(total, locale)}`,
  stop: "Stop",
  importSummary: ({ created, updated, failed, cancelled }, locale) =>
    `${cancelled ? "Stopped. " : ""}${count(created, locale)} created, ${count(updated, locale)} updated, ${count(failed, locale)} failed.`,
  importLeftOut: (value, locale) => `${count(value, locale)} ${value === 1 ? "value" : "values"} left out`,
  importLeftOutOf: (field, value, lines, locale) =>
    `${field}: ${count(value, locale)} ${value === 1 ? "value" : "values"} left out, since the rest of the row hides the field. Rows: ${lines}`,
  line: "Row",
  errorColumn: "Error",
  exportTooLarge: (value, limit, locale) =>
    `${count(value, locale)} rows exceed the ${count(limit, locale)}-row limit of a browser export`,
  confirmRemove: (target) => `Delete ${target}?`,
  confirmRemoveDescription: "This can't be undone.",
  removeAgentConfirm: (target) => `Deletes ${target}`,
  removed: (value, other, locale) => `${count(value, locale)} ${other.toLocaleLowerCase()} deleted`,
  removedOne: (title) => `${title} deleted`,
  created: (title) => `${title} created`,
  saved: (title) => `${title} saved`,
  restored: (value, locale) => `${count(value, locale)} restored`,
  failed: "Something went wrong",
  unsavedChanges: "Discard your unsaved changes?",
  discard: "Discard",
  keepEditing: "Keep editing",
  draftFound: (date, locale) => `You have unsaved changes from ${day(date, locale)}.`,
  draft: (title) => `${title} draft`,
  noDraft: "There's no draft to restore.",
  restoreDraft: "Restore",
  discardDraft: "Discard",
  favorites: "Favorites",
  recents: "Recent",
  pin: (label) => `Pin ${label}`,
  unpin: (label) => `Unpin ${label}`,
  goTo: "Go to",
  pages: "Pages",
  actions: "Actions",
  moreActions: "More actions",
  breadcrumb: "Breadcrumb",
  audit: { createdAt: "Created", createdBy: "Created by", updatedAt: "Updated", updatedBy: "Updated by" },
  yes: "Yes",
  no: "No",
  notSet: "Not set",
  currencyUnknown: "unknown currency",
  unknownCurrency: (amount) => `${amount}, unknown currency`,
  unknownMinorUnits: (amount) => `${amount} in minor units, unknown currency`,
  dropFile: "Drop a file here",
  browseFiles: "Browse files",
  fileColumns: (names) => `Columns: ${names}`,
  fileUpTo: (size) => `up to ${size}`,
  imageFiles: "images",
  controls: {
    refreshing: "Refreshing",
    filters: {
      chip: (field, summary) => (summary === "" ? field : `${field}: ${summary}`),
      selected: (value, locale) => `${count(value, locale)} selected`,
      any: "Any",
      from: "From",
      to: "To",
      min: "Minimum",
      max: "Maximum",
      value: "Value",
      comparison: "Comparison",
      operators: {
        eq: "Equals",
        neq: "Is not",
        lt: "Less than",
        lte: "At most",
        gt: "More than",
        gte: "At least",
        between: "Between",
      },
    },
    combobox: {
      trigger: "Show options",
      clear: "Clear",
      remove: (label) => `Remove ${label}`,
      error: "Couldn't load options",
      empty: (query) => (query === "" ? "No options" : `Nothing matches “${query}”`),
      count: (value, hasMore, locale) =>
        `${count(value, locale)}${hasMore ? "+" : ""} ${value === 1 ? "option" : "options"}`,
    },
    files: { list: "Files", remove: (name) => `Remove ${name}`, rejected: (name) => `${name} can't be added` },
    date: {
      clear: "Clear date",
      previousMonth: "Previous month",
      nextMonth: "Next month",
      start: "Start date",
      end: "End date",
    },
    time: "Time",
    colorValue: "Colour value",
  },
  issues: () => undefined,
  missingRecord: (id) => `No record with the id ${id}`,
  addRow: "Add row",
  removeRow: (row) => `Remove row ${String(row)}`,
  invalidDuration: "Enter a duration, like 1:30",
  errors: {
    network: "Couldn't reach the server. Check your connection and try again.",
    timeout: "The server took too long to answer. Try again.",
    unauthorized: "Sign in to continue.",
    "session-expired": "Your session has expired. Sign in again.",
    forbidden: "You don't have permission to do this.",
    "not-found": "It doesn't exist anymore.",
    conflict: "Someone changed this in the meantime. Review it and try again.",
    "edit-conflict": "Someone saved a newer version while you were editing.",
    validation: "Check the highlighted fields.",
    "rate-limited": "Too many requests. Wait a moment and try again.",
    server: "The server ran into a problem. Try again later.",
    unknown: "Something went wrong.",
    aborted: "Cancelled.",
  },
  bulkResult: (succeeded, failed, locale) => `${count(succeeded, locale)} done, ${count(failed, locale)} failed`,
  retryFailed: (value, locale) => `Retry failed (${count(value, locale)})`,
  reverted: "The change was undone.",
  importFile: "Import file",
  importUnreadable: "This file can't be read. Choose a CSV or Excel (.xlsx) file.",
  sheet: "Sheet",
  exportXlsx: "Export Excel",
  exportFile: "Export",
  exportJson: "Export JSON",
  exportStarted: "Export started",
  editCell: "Press Enter or F2 to edit",
  totals: "Total",
  refusals: {
    readOnly: "this resource is read-only",
    noSoftDelete: "this resource has no soft delete",
    noHistory: "this resource keeps no history",
    importFormats: (formats) => `this import takes ${formats} files`,
    exportFormats: (formats) => `this export takes ${formats} files`,
    exportTooLarge: (value, limit, locale) =>
      `${count(value, locale)} rows exceed this export's limit of ${count(limit, locale)}`,
    columnFull: (column, limit) => `${column} is at its limit of ${String(limit)}`,
    noSelection: "there is no selection here",
    nothingSelected: "nothing is selected",
    recordLacks: (name) => `the record has no ${name}`,
    noExport: "this list offers no export",
    emptyText: "the text is empty",
    stillLoading: "it's still loading; ask again in a moment",
    alreadyRunning: "it's already running",
    confirmHost: "it asks before it runs, and this page can't ask",
    fieldReadOnly: "the field is read-only",
    fieldHidden: "the field isn't asked for with these values",
    recordChanged: "the record changed since it was read",
    noRecordPage: "these records have no page of their own",
    nothingToRetry: "there's nothing to retry",
  },
}

const several = (value: unknown, one: string, other: string) => (value === 1 ? one : other)

function issueTextEs({ code, params }: IssueText): string | undefined {
  switch (code) {
    case "required":
      return "Este campo es obligatorio."
    case "minLength":
      return `Escribe al menos ${String(params.min)} ${several(params.min, "carácter", "caracteres")}.`
    case "maxLength":
      return `Escribe como máximo ${String(params.max)} ${several(params.max, "carácter", "caracteres")}.`
    case "minItems":
      return `Elige al menos ${String(params.min)}.`
    case "maxItems":
      return `Elige como máximo ${String(params.max)}.`
    case "min":
      return `Introduce ${String(params.min)} o más.`
    case "max":
      return `Introduce ${String(params.max)} o menos.`
    case "multipleOf":
      return `Introduce un múltiplo de ${String(params.multipleOf)}.`
    case "decimals":
      return params.max === 0
        ? "Introduce un número entero."
        : `Usa como máximo ${String(params.max)} ${several(params.max, "decimal", "decimales")}.`
    case "email":
      return "Introduce un correo electrónico válido."
    case "url":
      return "Introduce una URL válida."
    case "pattern":
      return "Usa el formato indicado."
    case "invalid":
      return "Este valor no es válido."
    case "mismatch":
      return "Los dos valores no coinciden."
    case "currency":
      return `No se conoce su moneda: falta ${String(params.field)}.`
    default:
      return undefined
  }
}

export const dataLabelsEs: DataLabels & ViewLabels & ImportLabels = {
  create: (one) => `Nuevo ${one.toLocaleLowerCase()}`,
  createRecord: (one) => `Crear ${one.toLocaleLowerCase()}`,
  saveChanges: "Guardar cambios",
  edit: "Editar",
  editRecord: (title) => `Editar ${title}`,
  inStateFor: (state, duration) => `${state} desde hace ${duration}`,
  remove: "Eliminar",
  restore: "Restaurar",
  save: "Guardar",
  cancel: "Cancelar",
  undo: "Deshacer",
  done: "Hecho",
  open: "Abrir",
  back: "Volver",
  retry: "Reintentar",
  records: (other) => `Registros de ${other.toLocaleLowerCase()}`,
  listTool: (other) => `Lista de ${other.toLocaleLowerCase()}`,
  removeRecords: (other) => `Borrar ${other.toLocaleLowerCase()}`,
  rowActions: (title) => `Acciones de ${title}`,
  selectRow: (title) => `Seleccionar ${title}`,
  selectPage: "Seleccionar todas las filas de esta página",
  quickCreate: (one) => `Alta rápida de ${one.toLocaleLowerCase()}`,
  createOption: (text) => `Crear «${text}»`,
  creatingOption: (text) => `Creando «${text}»…`,
  empty: (other) => `No hay ${other.toLocaleLowerCase()}`,
  noResults: "0 resultados",
  errorTitle: (other) => `No se han podido cargar los ${other.toLocaleLowerCase()}`,
  errorTitleOne: (one) => `No se ha podido cargar este ${one.toLocaleLowerCase()}`,
  notFound: (one) => `Este ${one.toLocaleLowerCase()} no existe.`,
  forbidden: (one) => `No tienes permiso para ver este ${one.toLocaleLowerCase()}.`,
  notAllowed: "No tienes permiso",
  actionNotOffered: "Esta acción no se aplica a este registro",
  whoUnknown: "Aún se está comprobando quién ha iniciado sesión",
  whoFailed: "No se pudo comprobar quién ha iniciado sesión",
  checkFailed: "No se pudo comprobar",
  forbiddenPage: "No tienes acceso a esta página.",
  notFoundPage: "Página no encontrada",
  refusal: {
    unavailable: (action, reason) => `${action} no está disponible: ${reason}.`,
    refused: (action) => `Se ha rechazado ${action}.`,
    refusedBecause: (action, reason) => `Se ha rechazado ${action}: ${reason}.`,
  },
  newRows: (value, locale) => `Mostrar ${count(value, locale)} ${value === 1 ? "fila nueva" : "filas nuevas"}`,
  confirm: "Confirmar",
  ok: "Aceptar",
  range: ({ from, to, total, estimate }, locale) => {
    const shown = `Mostrando ${count(from, locale)}–${count(to, locale)}`
    if (total === undefined) return shown
    return `${shown} de ${estimate === true ? "unos " : ""}${count(total, locale)}`
  },
  pageOf: ({ page = 1, pageCount }, locale) =>
    pageCount === undefined
      ? `Página ${count(page, locale)}`
      : `Página ${count(page, locale)} de ${count(pageCount, locale)}`,
  loading: "Cargando…",
  search: (other) => `Buscar ${other.toLocaleLowerCase()}`,
  filters: (other) => `Filtros de ${other.toLocaleLowerCase()}`,
  pageSize: "Filas por página",
  addFilter: "Añadir filtro",
  resetFilters: "Quitar filtros",
  applyFilters: "Aplicar filtros",
  removeFilter: (field) => `Quitar el filtro ${field}`,
  previousPage: "Página anterior",
  nextPage: "Página siguiente",
  page: (page) => `Página ${String(page)}`,
  pagination: (other) => `Páginas de ${other.toLocaleLowerCase()}`,
  loadMore: "Cargar más",
  showDeleted: "Ver eliminados",
  columns: "Columnas",
  views: (other) => `Vistas de ${other.toLocaleLowerCase()}`,
  allRows: "Todos",
  standardView: "Vista predeterminada",
  saveView: "Guardar vista",
  viewName: "Nombre de la vista",
  removeView: (label) => `Eliminar la vista ${label}`,
  removeViews: (other) => `Eliminar vistas de ${other.toLocaleLowerCase()}`,
  confirmRemoveView: (label) => `¿Eliminar la vista ${label}?`,
  viewOptions: (label) => `Opciones de la vista ${label}`,
  viewModified: "Modificada",
  saveViewChanges: "Guardar cambios",
  renameView: "Cambiar nombre",
  defaultView: "Por defecto",
  setDefaultView: "Usar por defecto",
  unsetDefaultView: "Dejar de usar por defecto",
  onlyThisBrowser: "Solo en este navegador",
  selected: (value, locale) => `${count(value, locale)} seleccionados`,
  selectAllMatching: (value, other, locale) => `Seleccionar los ${count(value, locale)} ${other.toLocaleLowerCase()}`,
  allMatchingSelected: (value, other, locale) =>
    `Seleccionados los ${count(value, locale)} ${other.toLocaleLowerCase()} que cumplen el filtro`,
  clearSelection: "Quitar la selección",
  exportCsv: "Exportar CSV",
  importCsv: "Importar CSV",
  importTitle: (other) => `Importar ${other.toLocaleLowerCase()}`,
  importTool: (other) => `Importación de ${other.toLocaleLowerCase()}`,
  importNoRows: "El fichero no tiene filas bajo la cabecera.",
  columnField: (column) => `Campo para ${column}`,
  skipColumn: "No importar",
  next: "Siguiente",
  close: "Cerrar",
  importReady: (valid, invalid, locale) =>
    `${count(valid, locale)} ${valid === 1 ? "fila lista" : "filas listas"}, ${count(invalid, locale)} con errores`,
  importPlanned: (created, updated, locale) =>
    `${count(created, locale)} para crear, ${count(updated, locale)} para actualizar`,
  importRows: (value, locale) => `Importar ${count(value, locale)} ${value === 1 ? "fila" : "filas"}`,
  downloadErrors: "Descargar las filas con errores",
  importing: (done, total, locale) => `Importadas ${count(done, locale)} de ${count(total, locale)}`,
  stop: "Detener",
  importSummary: ({ created, updated, failed, cancelled }, locale) =>
    `${cancelled ? "Detenida. " : ""}${count(created, locale)} creadas, ${count(updated, locale)} actualizadas, ${count(failed, locale)} con error.`,
  importLeftOut: (value, locale) => `${count(value, locale)} ${value === 1 ? "valor omitido" : "valores omitidos"}`,
  importLeftOutOf: (field, value, lines, locale) =>
    `${field}: ${count(value, locale)} ${value === 1 ? "valor omitido" : "valores omitidos"}, porque el resto de la fila oculta el campo. Filas: ${lines}`,
  line: "Fila",
  errorColumn: "Error",
  exportTooLarge: (value, limit, locale) =>
    `${count(value, locale)} filas superan el límite de ${count(limit, locale)} de una exportación en el navegador`,
  confirmRemove: (target) => `¿Eliminar ${target}?`,
  confirmRemoveDescription: "No se puede deshacer.",
  removeAgentConfirm: (target) => `Elimina ${target}`,
  removed: (value, other, locale) => `${count(value, locale)} ${other.toLocaleLowerCase()} eliminados`,
  removedOne: (title) => `${title} eliminado`,
  created: (title) => `${title} creado`,
  saved: (title) => `${title} guardado`,
  restored: (value, locale) => `${count(value, locale)} restaurados`,
  failed: "Algo ha fallado",
  unsavedChanges: "¿Descartar los cambios sin guardar?",
  discard: "Descartar",
  keepEditing: "Seguir editando",
  draftFound: (date, locale) => `Tienes cambios sin guardar del ${day(date, locale)}.`,
  draft: (title) => `Borrador de ${title.toLocaleLowerCase()}`,
  noDraft: "No hay ningún borrador que restaurar.",
  restoreDraft: "Recuperar",
  discardDraft: "Descartar",
  favorites: "Favoritos",
  recents: "Recientes",
  pin: (label) => `Fijar ${label}`,
  unpin: (label) => `Quitar ${label} de favoritos`,
  goTo: "Ir a",
  pages: "Páginas",
  actions: "Acciones",
  moreActions: "Más acciones",
  breadcrumb: "Migas de pan",
  audit: { createdAt: "Alta", createdBy: "Creado por", updatedAt: "Modificado", updatedBy: "Modificado por" },
  yes: "Sí",
  no: "No",
  notSet: "Sin valor",
  currencyUnknown: "moneda desconocida",
  unknownCurrency: (amount) => `${amount}, moneda desconocida`,
  unknownMinorUnits: (amount) => `${amount} en unidades mínimas, moneda desconocida`,
  dropFile: "Suelta un archivo aquí",
  browseFiles: "Elegir archivos",
  fileColumns: (names) => `Columnas: ${names}`,
  fileUpTo: (size) => `hasta ${size}`,
  imageFiles: "imágenes",
  controls: {
    refreshing: "Actualizando",
    filters: {
      chip: (field, summary) => (summary === "" ? field : `${field}: ${summary}`),
      selected: (value, locale) => `${count(value, locale)} seleccionados`,
      any: "Cualquiera",
      from: "Desde",
      to: "Hasta",
      min: "Mínimo",
      max: "Máximo",
      value: "Valor",
      comparison: "Comparación",
      operators: {
        eq: "Igual a",
        neq: "Distinto de",
        lt: "Menos de",
        lte: "Como mucho",
        gt: "Más de",
        gte: "Como mínimo",
        between: "Entre",
      },
    },
    combobox: {
      trigger: "Mostrar opciones",
      clear: "Borrar",
      remove: (label) => `Quitar ${label}`,
      error: "No se han podido cargar las opciones",
      empty: (query) => (query === "" ? "No hay opciones" : `Nada coincide con «${query}»`),
      count: (value, hasMore, locale) =>
        `${count(value, locale)}${hasMore ? "+" : ""} ${value === 1 ? "opción" : "opciones"}`,
    },
    files: { list: "Archivos", remove: (name) => `Quitar ${name}`, rejected: (name) => `No se puede añadir ${name}` },
    date: {
      clear: "Borrar la fecha",
      previousMonth: "Mes anterior",
      nextMonth: "Mes siguiente",
      start: "Fecha de inicio",
      end: "Fecha de fin",
    },
    time: "Hora",
    colorValue: "Valor del color",
  },
  issues: issueTextEs,
  missingRecord: (id) => `No hay ningún registro con el id ${id}`,
  addRow: "Añadir fila",
  removeRow: (row) => `Quitar la fila ${String(row)}`,
  invalidDuration: "Escribe una duración, como 1:30",
  errors: {
    network: "No se ha podido conectar con el servidor. Comprueba la conexión y vuelve a intentarlo.",
    timeout: "El servidor ha tardado demasiado en responder. Vuelve a intentarlo.",
    unauthorized: "Inicia sesión para continuar.",
    "session-expired": "Tu sesión ha caducado. Vuelve a iniciar sesión.",
    forbidden: "No tienes permiso para hacer esto.",
    "not-found": "Ya no existe.",
    conflict: "Alguien lo ha cambiado mientras tanto. Revísalo y vuelve a intentarlo.",
    "edit-conflict": "Alguien ha guardado una versión más reciente mientras editabas.",
    validation: "Revisa los campos marcados.",
    "rate-limited": "Demasiadas peticiones. Espera un momento y vuelve a intentarlo.",
    server: "El servidor ha tenido un problema. Vuelve a intentarlo más tarde.",
    unknown: "Algo ha fallado.",
    aborted: "Cancelado.",
  },
  bulkResult: (succeeded, failed, locale) =>
    `${count(succeeded, locale)} correctos, ${count(failed, locale)} con error`,
  retryFailed: (value, locale) => `Reintentar los fallidos (${count(value, locale)})`,
  reverted: "El cambio se ha deshecho.",
  importFile: "Importar archivo",
  importUnreadable: "No se puede leer este archivo. Elige un CSV o un Excel (.xlsx).",
  sheet: "Hoja",
  exportXlsx: "Exportar Excel",
  exportFile: "Exportar",
  exportJson: "Exportar JSON",
  exportStarted: "Exportación iniciada",
  editCell: "Pulsa Intro o F2 para editar",
  totals: "Total",
  refusals: {
    readOnly: "este recurso es de solo lectura",
    noSoftDelete: "este recurso no guarda lo eliminado para restaurarlo",
    noHistory: "este recurso no guarda historial",
    importFormats: (formats) => `esta importación admite archivos ${formats}`,
    exportFormats: (formats) => `esta exportación admite archivos ${formats}`,
    exportTooLarge: (value, limit, locale) =>
      `${count(value, locale)} filas superan el límite de ${count(limit, locale)} de esta exportación`,
    columnFull: (column, limit) => `${column} está en su límite de ${String(limit)}`,
    noSelection: "aquí no hay selección",
    nothingSelected: "no hay nada seleccionado",
    recordLacks: (name) => `el registro no tiene ${name}`,
    noExport: "esta lista no se puede exportar",
    emptyText: "el texto está vacío",
    stillLoading: "todavía se está cargando; vuelve a preguntar en un momento",
    alreadyRunning: "ya se está ejecutando",
    confirmHost: "pregunta antes de ejecutarse, y esta página no puede preguntar",
    fieldReadOnly: "el campo es de solo lectura",
    fieldHidden: "el campo no se pide con estos valores",
    recordChanged: "el registro ha cambiado desde que se leyó",
    noRecordPage: "estos registros no tienen página propia",
    nothingToRetry: "no hay nada que reintentar",
  },
}

/** Every feature's labels by its key in the catalog: `board.name` is `FeatureLabels["board"]["name"]`. */
export type FeatureLabels = {
  flow: FlowLabels
  consent: ConsentLabels
  palette: PaletteLabels
  upload: UploadLabels
  lines: LinesLabels
  board: BoardLabels
  dashboard: DashboardLabels
  schedule: ScheduleLabels
  history: HistoryLabels
  thread: ThreadLabels
  series: SeriesLabels
  workflow: WorkflowLabels
  assignee: AssigneeLabels
  governance: GovernanceLabels
  work: WorkLabels
  editConflict: EditConflictLabels
  session: SessionLabels
  language: LanguageLabels
  tenant: TenantLabels
  viewSharing: ViewSharingLabels
  handler: HandlerLabels
  settingsScreen: SettingsScreenLabels
  notificationsScreen: NotificationsScreenLabels
  appearanceScreen: AppearanceScreenLabels
}

export const workLabelsEn: WorkLabels = {
  pollTimedOut: "It's taking longer than expected. Check again in a moment.",
  liveReconnecting: "Live updates are paused. Reconnecting…",
  jobs: "Background jobs",
  jobsRunning: (value, locale) => `Background jobs, ${count(value, locale)} running`,
  noJobs: "No background jobs",
  jobStates: { queued: "Queued", running: "Running", done: "Done", failed: "Failed", cancelled: "Cancelled" },
  jobProgress: (done, total, locale) => `${count(done, locale)} of ${count(total, locale)}`,
  cancelJob: (label) => `Cancel ${label}`,
  dismissJob: (label) => `Dismiss ${label}`,
  download: (label) => `Download ${label}`,
  jobDone: (label) => `${label} finished`,
  jobFailed: (label) => `${label} failed`,
  cantCancel: "This job can't be cancelled",
  availableIn: (seconds, locale) =>
    `Available again in ${count(seconds, locale)} ${seconds === 1 ? "second" : "seconds"}`,
}

export const editConflictLabelsEn: EditConflictLabels = {
  title: (title) => `${title} changed while you were editing`,
  description: "Someone saved a newer version. Choose what to keep in each field that differs.",
  field: "Field",
  yours: "Yours",
  theirs: "Theirs",
  original: "Original",
  keepMine: "Keep mine",
  takeTheirs: "Take theirs",
  merge: "Save merged",
  choice: (field) => `Keep for ${field}`,
  changed: (one) => `This ${one.toLocaleLowerCase()} was changed by someone else.`,
  changedDescription: "Reload to see the latest version. Your changes here will be lost.",
  reload: "Reload",
  saveAnyway: "Save anyway",
  noRecord: "There's no record to save.",
  noConflict: "There's no conflict to settle.",
  saving: "It's saving.",
  noField: (field) => `No field named "${field}" differs.`,
  noSide: (side) => `The side is "${ConflictChoice.mine}" or "${ConflictChoice.theirs}", not "${side}".`,
}

export const uploadLabelsEn: UploadLabels = {
  tool: (label) => `${label} uploads`,
  waiting: "Waiting",
  uploading: (name) => `Uploading ${name}`,
  done: (name) => `${name} uploaded`,
  cancelled: "Cancelled",
  cancel: (name) => `Cancel uploading ${name}`,
  retry: (name) => `Retry ${name}`,
  remove: (name) => `Remove ${name}`,
  busy: "Wait for the files to finish uploading.",
  issues: {
    type: (name) => `${name} isn't a type of file this takes.`,
    size: (name, max) => `${name} is larger than ${max}.`,
    count: (name, max, locale) => `${name} wasn't added: up to ${count(max, locale)} ${max === 1 ? "file" : "files"}.`,
    invalid: (name) => `${name} can't be added.`,
  },
}

export const sessionLabelsEn: SessionLabels = {
  idleTitle: "Are you still there?",
  idleCountdown: (time) => `You'll be signed out in ${time}.`,
  staySignedIn: "Stay signed in",
  signOut: "Sign out",
  signIn: "Sign in",
  email: "Email",
  password: "Password",
  emailRequired: "Enter your email.",
  passwordRequired: "Enter your password.",
  unknownAccount: "No account with this email.",
  wrongCredentials: "The email or password isn't right.",
}

export const languageLabelsEn: LanguageLabels = {
  label: "Language",
  unsupported: (code) => `This app has no ${code} translation.`,
  onServer: "On the server, each request decides its language; switch it in the browser.",
}

export const tenantLabelsEn: TenantLabels = {
  label: "Workspace",
  current: (name) => `Workspace: ${name}`,
  create: "New workspace",
  loading: "Loading workspaces…",
  unknown: (name) => `no workspace is named ${name}`,
  cantSwitch: (name) => `you can't switch to ${name}`,
  cantCreate: "you can't create a workspace",
  noCreate: "this app doesn't create workspaces",
  none: "No workspace is active.",
  failed: "The workspaces couldn't load.",
}

export const viewSharingLabelsEn: ViewSharingLabels = {
  share: "Share",
  shareView: (label) => `Share view ${label}`,
  audience: "Who sees it",
  onlyYou: "Only you",
  everyone: "Everyone in this workspace",
  role: (name) => `Everyone with the role ${name}`,
  team: (name) => `Team ${name}`,
  shared: "Shared",
  sharedWith: (names) => `Shared with ${names}`,
  notOwner: (label) => `only whoever saved ${label} can change it`,
  cantShare: "you can't share views",
  cantShareWith: (name) => `you can't share with ${name}`,
  signedOut: "sign in to keep views on the server",
  noView: (id) => `there is no saved view named ${id}`,
  localOnly: "this view is kept only in this browser",
}

export const handlerLabelsEn: HandlerLabels = {
  noPath: "No such path.",
  noRecord: "No such record.",
  signedOut: "Not signed in.",
  notAllowed: "Not allowed.",
  notJson: "The request body isn't JSON.",
  idChanged: "The id can't change.",
  keyChanged: (key) => `"${key}" can't change.`,
  notAFilter: (key) => `"${key}" isn't a filter of this resource.`,
  changed: "The record changed since it was read.",
  updateNeedsId: "Updates need an id.",
  createOnCollection: "Create posts to the collection.",
  removeById: "This route removes by id only.",
  failed: "Something went wrong.",
}

export const settingsScreenLabelsEn: SettingsScreenLabels = {
  title: "Settings",
  saved: "Settings saved",
  changed: "These settings were changed by someone else.",
  reset: "Restore defaults",
}

export const featureLabelsEn: FeatureLabels = {
  flow: flowLabelsEn,
  consent: consentLabelsEn,
  palette: paletteLabelsEn,
  upload: uploadLabelsEn,
  lines: linesLabelsEn,
  board: boardLabelsEn,
  dashboard: dashboardLabelsEn,
  schedule: scheduleLabelsEn,
  history: historyLabelsEn,
  thread: threadLabelsEn,
  series: seriesLabelsEn,
  workflow: workflowLabelsEn,
  assignee: assigneeLabelsEn,
  governance: governanceLabelsEn,
  work: workLabelsEn,
  editConflict: editConflictLabelsEn,
  session: sessionLabelsEn,
  language: languageLabelsEn,
  tenant: tenantLabelsEn,
  viewSharing: viewSharingLabelsEn,
  handler: handlerLabelsEn,
  settingsScreen: settingsScreenLabelsEn,
  notificationsScreen: notificationsLabelsEn,
  appearanceScreen: appearanceLabelsEn,
}

export const workLabelsEs: WorkLabels = {
  pollTimedOut: "Está tardando más de lo previsto. Vuelve a comprobarlo en un momento.",
  liveReconnecting: "Las actualizaciones en directo están en pausa. Reconectando…",
  jobs: "Tareas en segundo plano",
  jobsRunning: (value, locale) => `Tareas en segundo plano, ${count(value, locale)} en curso`,
  noJobs: "No hay tareas en segundo plano",
  jobStates: {
    queued: "En cola",
    running: "En curso",
    done: "Terminada",
    failed: "Fallida",
    cancelled: "Cancelada",
  },
  jobProgress: (done, total, locale) => `${count(done, locale)} de ${count(total, locale)}`,
  cancelJob: (label) => `Cancelar ${label}`,
  dismissJob: (label) => `Descartar ${label}`,
  download: (label) => `Descargar ${label}`,
  jobDone: (label) => `${label} ha terminado`,
  jobFailed: (label) => `${label} ha fallado`,
  cantCancel: "Esta tarea no se puede cancelar",
  availableIn: (seconds, locale) =>
    `Disponible de nuevo en ${count(seconds, locale)} ${seconds === 1 ? "segundo" : "segundos"}`,
}

export const editConflictLabelsEs: EditConflictLabels = {
  title: (title) => `${title} ha cambiado mientras editabas`,
  description: "Alguien ha guardado una versión más reciente. Elige qué conservar en cada campo que difiere.",
  field: "Campo",
  yours: "Tuyo",
  theirs: "Suyo",
  original: "Original",
  keepMine: "Mantener lo mío",
  takeTheirs: "Usar lo suyo",
  merge: "Guardar combinado",
  choice: (field) => `Conservar en ${field}`,
  changed: (one) => `Otra persona ha cambiado este ${one.toLocaleLowerCase()}.`,
  changedDescription: "Recarga para ver la última versión. Perderás los cambios que has hecho aquí.",
  reload: "Recargar",
  saveAnyway: "Guardar igualmente",
  noRecord: "No hay ningún registro que guardar.",
  noConflict: "No hay ningún conflicto que resolver.",
  saving: "Se está guardando.",
  noField: (field) => `Ningún campo llamado "${field}" difiere.`,
  noSide: (side) => `El lado es "${ConflictChoice.mine}" o "${ConflictChoice.theirs}", no "${side}".`,
}

export const uploadLabelsEs: UploadLabels = {
  tool: (label) => `Subidas de ${label}`,
  waiting: "En espera",
  uploading: (name) => `Subiendo ${name}`,
  done: (name) => `${name} subido`,
  cancelled: "Cancelada",
  cancel: (name) => `Cancelar la subida de ${name}`,
  retry: (name) => `Reintentar ${name}`,
  remove: (name) => `Quitar ${name}`,
  busy: "Espera a que terminen de subirse los archivos.",
  issues: {
    type: (name) => `${name} no es un tipo de archivo admitido.`,
    size: (name, max) => `${name} ocupa más de ${max}.`,
    count: (name, max, locale) =>
      `${name} no se ha añadido: como máximo ${count(max, locale)} ${max === 1 ? "archivo" : "archivos"}.`,
    invalid: (name) => `${name} no se puede añadir.`,
  },
}

export const sessionLabelsEs: SessionLabels = {
  idleTitle: "¿Sigues ahí?",
  idleCountdown: (time) => `Se cerrará tu sesión en ${time}.`,
  staySignedIn: "Seguir conectado",
  signOut: "Cerrar sesión",
  signIn: "Iniciar sesión",
  email: "Correo electrónico",
  password: "Contraseña",
  emailRequired: "Escribe tu correo electrónico.",
  passwordRequired: "Escribe tu contraseña.",
  unknownAccount: "No hay ninguna cuenta con este correo.",
  wrongCredentials: "El correo o la contraseña no son correctos.",
}

export const languageLabelsEs: LanguageLabels = {
  label: "Idioma",
  unsupported: (code) => `Esta aplicación no tiene traducción para ${code}.`,
  onServer: "En el servidor, cada petición decide su idioma; cámbialo en el navegador.",
}

export const tenantLabelsEs: TenantLabels = {
  label: "Espacio de trabajo",
  current: (name) => `Espacio de trabajo: ${name}`,
  create: "Nuevo espacio de trabajo",
  loading: "Cargando espacios de trabajo…",
  unknown: (name) => `ningún espacio de trabajo se llama ${name}`,
  cantSwitch: (name) => `no puedes cambiar a ${name}`,
  cantCreate: "no puedes crear un espacio de trabajo",
  noCreate: "esta aplicación no crea espacios de trabajo",
  none: "No hay ningún espacio de trabajo activo.",
  failed: "No se pudieron cargar los espacios de trabajo.",
}

export const viewSharingLabelsEs: ViewSharingLabels = {
  share: "Compartir",
  shareView: (label) => `Compartir la vista ${label}`,
  audience: "Quién la ve",
  onlyYou: "Solo tú",
  everyone: "Todo el espacio de trabajo",
  role: (name) => `Quienes tienen el rol ${name}`,
  team: (name) => `Equipo ${name}`,
  shared: "Compartida",
  sharedWith: (names) => `Compartida con ${names}`,
  notOwner: (label) => `solo quien guardó ${label} puede cambiarla`,
  cantShare: "no puedes compartir vistas",
  cantShareWith: (name) => `no puedes compartir con ${name}`,
  signedOut: "inicia sesión para guardar vistas en el servidor",
  noView: (id) => `no hay ninguna vista guardada llamada ${id}`,
  localOnly: "esta vista solo se guarda en este navegador",
}

export const handlerLabelsEs: HandlerLabels = {
  noPath: "Esa ruta no existe.",
  noRecord: "Ese registro no existe.",
  signedOut: "No has iniciado sesión.",
  notAllowed: "No está permitido.",
  notJson: "El cuerpo de la petición no es JSON.",
  idChanged: "El id no puede cambiar.",
  keyChanged: (key) => `"${key}" no puede cambiar.`,
  notAFilter: (key) => `"${key}" no es un filtro de este recurso.`,
  changed: "El registro ha cambiado desde que se leyó.",
  updateNeedsId: "Para actualizar hace falta un id.",
  createOnCollection: "Para crear, envía un POST a la colección.",
  removeById: "Esta ruta solo elimina por id.",
  failed: "Algo ha salido mal.",
}

export const settingsScreenLabelsEs: SettingsScreenLabels = {
  title: "Ajustes",
  saved: "Ajustes guardados",
  changed: "Otra persona ha cambiado estos ajustes.",
  reset: "Restaurar los valores predeterminados",
}

export const featureLabelsEs: FeatureLabels = {
  flow: flowLabelsEs,
  consent: consentLabelsEs,
  palette: paletteLabelsEs,
  upload: uploadLabelsEs,
  lines: linesLabelsEs,
  board: boardLabelsEs,
  dashboard: dashboardLabelsEs,
  schedule: scheduleLabelsEs,
  history: historyLabelsEs,
  thread: threadLabelsEs,
  series: seriesLabelsEs,
  workflow: workflowLabelsEs,
  assignee: assigneeLabelsEs,
  governance: governanceLabelsEs,
  work: workLabelsEs,
  editConflict: editConflictLabelsEs,
  session: sessionLabelsEs,
  language: languageLabelsEs,
  tenant: tenantLabelsEs,
  viewSharing: viewSharingLabelsEs,
  handler: handlerLabelsEs,
  settingsScreen: settingsScreenLabelsEs,
  notificationsScreen: notificationsLabelsEs,
  appearanceScreen: appearanceLabelsEs,
}
