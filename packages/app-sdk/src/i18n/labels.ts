import { refusalLabelsOf } from "./refusal-labels.ts"
import { tenantLabelsOf } from "./tenant-labels.ts"
import { paletteLabelsOf } from "./palette-messages.ts"
import { boardLabelsOf, dashboardLabelsOf } from "./board-messages.ts"
import { handlerLabelsOf } from "./handler-messages.ts"
import { viewSharingLabelsOf } from "./view-sharing-labels.ts"
import { governanceLabelsOf } from "../core/governance-labels.ts"
import { ConflictChoice } from "../concurrency/concurrency.ts"
import { ErrorReason, JobState } from "../core/constants.ts"
import type { ControlLabels, DataLabels, UploadLabels, WorkLabels } from "../core/data-labels.ts"
import { Gender } from "./messages.ts"
import { lookup, type Locale } from "./locale.ts"
import {
  consentLabelsOf,
  flowLabelsOf,
  historyLabelsOf,
  linesLabelsOf,
  scheduleLabelsOf,
  seriesLabelsOf,
  threadLabelsOf,
} from "./flow-messages.ts"
import { assigneeLabelsOf, workflowLabelsOf } from "./workflow-messages.ts"
import { notificationsLabelsOf } from "./notifications-messages.ts"
import { appearanceLabelsOf } from "./appearance-messages.ts"
import type { MessageValues } from "./format.ts"

const Flag = { yes: "yes", no: "no" } as const
const RangeShape = { partial: "partial", estimate: "estimate", exact: "exact" } as const
const NoGender = "other"

const flag = (value: boolean) => (value ? Flag.yes : Flag.no)

function controlsOf(t: (key: string, values?: MessageValues) => string): ControlLabels {
  const c = (key: string, values?: MessageValues) => t(`controls.${key}`, values)
  return {
    refreshing: c("refreshing"),
    filters: {
      chip: (field, summary) => c("filters.chip", { field, summary, empty: flag(summary === "") }),
      selected: (count) => c("filters.selected", { count }),
      any: c("filters.any"),
      from: c("filters.from"),
      to: c("filters.to"),
      min: c("filters.min"),
      max: c("filters.max"),
      value: c("filters.value"),
      comparison: c("filters.comparison"),
      operators: {
        eq: c("filters.operators.eq"),
        neq: c("filters.operators.neq"),
        lt: c("filters.operators.lt"),
        lte: c("filters.operators.lte"),
        gt: c("filters.operators.gt"),
        gte: c("filters.operators.gte"),
        between: c("filters.operators.between"),
      },
    },
    combobox: {
      trigger: c("combobox.trigger"),
      clear: c("combobox.clear"),
      remove: (label) => c("combobox.remove", { label }),
      error: c("combobox.error"),
      empty: (query) => c("combobox.empty", { query, empty: flag(query === "") }),
      count: (count, hasMore) => c("combobox.count", { count, more: flag(hasMore) }),
    },
    files: {
      list: c("files.list"),
      remove: (name) => c("files.remove", { name }),
      rejected: (name) => c("files.rejected", { name }),
    },
    date: {
      clear: c("date.clear"),
      previousMonth: c("date.previousMonth"),
      nextMonth: c("date.nextMonth"),
      start: c("date.start"),
      end: c("date.end"),
    },
    time: c("time"),
    colorValue: c("colorValue"),
  }
}

function uploadOf(t: (key: string, values?: MessageValues) => string): UploadLabels {
  const u = (key: string, values?: MessageValues) => t(`upload.${key}`, values)
  return {
    tool: (label) => u("tool", { label }),
    waiting: u("waiting"),
    uploading: (name) => u("uploading", { name }),
    done: (name) => u("done", { name }),
    cancelled: u("cancelled"),
    cancel: (name) => u("cancel", { name }),
    retry: (name) => u("retry", { name }),
    remove: (name) => u("remove", { name }),
    busy: u("busy"),
    issues: {
      type: (name) => u("issues.type", { name }),
      size: (name, max) => u("issues.size", { name, max }),
      count: (name, max) => u("issues.count", { name, max }),
      invalid: (name) => u("issues.invalid", { name }),
    },
  }
}

function errorsOf(t: (key: string) => string): DataLabels["errors"] {
  const e = (reason: ErrorReason) => t(`errors.${reason}`)
  return {
    [ErrorReason.network]: e(ErrorReason.network),
    [ErrorReason.timeout]: e(ErrorReason.timeout),
    [ErrorReason.unauthorized]: e(ErrorReason.unauthorized),
    [ErrorReason.sessionExpired]: e(ErrorReason.sessionExpired),
    [ErrorReason.forbidden]: e(ErrorReason.forbidden),
    [ErrorReason.notFound]: e(ErrorReason.notFound),
    [ErrorReason.conflict]: e(ErrorReason.conflict),
    [ErrorReason.editConflict]: e(ErrorReason.editConflict),
    [ErrorReason.validation]: e(ErrorReason.validation),
    [ErrorReason.rateLimited]: e(ErrorReason.rateLimited),
    [ErrorReason.server]: e(ErrorReason.server),
    [ErrorReason.unknown]: e(ErrorReason.unknown),
    [ErrorReason.aborted]: e(ErrorReason.aborted),
  }
}

function workOf(t: (key: string, values?: MessageValues) => string): WorkLabels {
  const w = (key: string, values?: MessageValues) => t(`work.${key}`, values)
  const state = (value: JobState) => w(`jobStates.${value}`)
  return {
    pollTimedOut: w("pollTimedOut"),
    liveReconnecting: w("liveReconnecting"),
    jobs: w("jobs"),
    jobsRunning: (count) => w("jobsRunning", { count }),
    noJobs: w("noJobs"),
    jobStates: {
      [JobState.queued]: state(JobState.queued),
      [JobState.running]: state(JobState.running),
      [JobState.done]: state(JobState.done),
      [JobState.failed]: state(JobState.failed),
      [JobState.cancelled]: state(JobState.cancelled),
    },
    jobProgress: (done, total) => w("jobProgress", { done, total }),
    cancelJob: (label) => w("cancelJob", { label }),
    dismissJob: (label) => w("dismissJob", { label }),
    download: (label) => w("download", { label }),
    jobDone: (label) => w("jobDone", { label }),
    jobFailed: (label) => w("jobFailed", { label }),
    cantCancel: w("cantCancel"),
    availableIn: (seconds) => w("availableIn", { seconds }),
  }
}

function scopedTo(locale: Locale, resource: string | undefined): Locale {
  if (resource === undefined) return locale
  const own = (key: string) => `resources.${resource}.${key}`
  return {
    ...locale,
    has: (key) => locale.has(own(key)) || locale.has(key),
    t: (key, values) => (locale.has(own(key)) ? locale.t(own(key), values) : locale.t(key, values)),
    source: (key) => locale.source?.(own(key)) ?? locale.source?.(key),
  }
}

function build(given: Locale, gender: string, resource: string | undefined): DataLabels {
  const locale = scopedTo(given, resource)
  const { t, code } = locale
  const lower = (text: string) => text.toLocaleLowerCase(code)
  const one = (text: string) => ({ one: lower(text), One: text, gender })
  const other = (text: string) => ({ other: lower(text), Other: text, gender })
  return {
    create: (name) => t("create", one(name)),
    edit: t("edit"),
    editRecord: (title) => t("editRecord", { title, gender }),
    remove: t("remove"),
    restore: t("restore"),
    save: t("save"),
    cancel: t("cancel"),
    undo: t("undo"),
    open: t("open"),
    back: t("back"),
    retry: t("retry"),
    records: (name) => t("records", other(name)),
    listTool: (name) => t("listTool", other(name)),
    removeRecords: (name) => t("removeRecords", other(name)),
    rowActions: (title) => t("rowActions", { title, gender }),
    selectRow: (title) => t("selectRow", { title, gender }),
    selectPage: t("selectPage"),
    quickCreate: (name) => t("quickCreate", one(name)),
    createOption: (text) => t("createOption", { text, gender }),
    creatingOption: (text) => t("creatingOption", { text, gender }),
    empty: (name) => t("empty", other(name)),
    noResults: t("noResults"),
    errorTitle: (name) => t("errorTitle", other(name)),
    notFound: (name) => t("notFound", one(name)),
    forbidden: (name) => t("forbidden", one(name)),
    notAllowed: t("notAllowed"),
    actionNotOffered: t("actionNotOffered"),
    forbiddenPage: t("forbiddenPage"),
    notFoundPage: t("notFoundPage"),
    refusal: {
      unavailable: (action, reason) => t("refusal.unavailable", { action, reason }),
      refused: (action) => t("refusal.refused", { action }),
      refusedBecause: (action, reason) => t("refusal.refusedBecause", { action, reason }),
    },
    newRows: (count) => t("newRows", { count }),
    confirm: t("confirm"),
    ok: t("ok"),
    range: ({ from, to, total, estimate }) =>
      t("range", {
        from,
        to,
        total,
        shape: total === undefined ? RangeShape.partial : estimate === true ? RangeShape.estimate : RangeShape.exact,
      }),
    pageOf: ({ page = 1, pageCount }) =>
      t("pageOf", { page, pageCount, shape: pageCount === undefined ? RangeShape.partial : RangeShape.exact }),
    loading: t("loading"),
    search: (name) => t("search", other(name)),
    filters: (name) => t("filters", other(name)),
    pageSize: t("pageSize"),
    addFilter: t("addFilter"),
    resetFilters: t("resetFilters"),
    applyFilters: t("applyFilters"),
    removeFilter: (field) => t("removeFilter", { field }),
    previousPage: t("previousPage"),
    nextPage: t("nextPage"),
    page: (page, pageCount) => t("page", { page, pageCount: pageCount ?? page }),
    pagination: (name) => t("pagination", other(name)),
    loadMore: t("loadMore"),
    showDeleted: t("showDeleted"),
    columns: t("columns"),
    views: (name) => t("views", other(name)),
    allRows: t("allRows"),
    standardView: t("standardView"),
    saveView: t("saveView"),
    viewName: t("viewName"),
    removeView: (label) => t("removeView", { label }),
    removeViews: (name) => t("removeViews", other(name)),
    confirmRemoveView: (label) => t("confirmRemoveView", { label }),
    viewOptions: (label) => t("viewOptions", { label }),
    viewModified: t("viewModified"),
    saveViewChanges: t("saveViewChanges"),
    renameView: t("renameView"),
    defaultView: t("defaultView"),
    setDefaultView: t("setDefaultView"),
    unsetDefaultView: t("unsetDefaultView"),
    onlyThisBrowser: t("onlyThisBrowser"),
    selected: (count) => t("selected", { count, gender }),
    selectAllMatching: (count, name) => t("selectAllMatching", { count, ...other(name) }),
    allMatchingSelected: (count, name) => t("allMatchingSelected", { count, ...other(name) }),
    clearSelection: t("clearSelection"),
    exportCsv: t("exportCsv"),
    importCsv: t("importCsv"),
    importTitle: (name) => t("importTitle", other(name)),
    importTool: (name) => t("importTool", other(name)),
    importNoRows: t("importNoRows"),
    columnField: (column) => t("columnField", { column }),
    skipColumn: t("skipColumn"),
    next: t("next"),
    close: t("close"),
    importReady: (valid, invalid) => t("importReady", { valid, invalid }),
    importPlanned: (created, updated) => t("importPlanned", { created, updated }),
    importRows: (count) => t("importRows", { count }),
    downloadErrors: t("downloadErrors"),
    importing: (done, total) => t("importing", { done, total }),
    stop: t("stop"),
    importSummary: ({ created, updated, failed, cancelled }) =>
      t("importSummary", { created, updated, failed, cancelled: flag(cancelled) }),
    line: t("line"),
    errorColumn: t("errorColumn"),
    exportTooLarge: (count, limit) => t("exportTooLarge", { count, limit }),
    confirmRemove: (target, count = 1) => t("confirmRemove", { target, count, gender }),
    confirmRemoveDescription: t("confirmRemoveDescription"),
    removeAgentConfirm: (target) => t("removeAgentConfirm", { target, gender }),
    removed: (count, name) => t("removed", { count, ...other(name) }),
    created: (title) => t("created", { title, gender }),
    saved: (title) => t("saved", { title, gender }),
    restored: (count) => t("restored", { count, gender }),
    failed: t("failed"),
    unsavedChanges: t("unsavedChanges"),
    discard: t("discard"),
    keepEditing: t("keepEditing"),
    draftFound: (date) => t("draftFound", { date }),
    draft: (title) => t("draft", { title: lower(title), Title: title, gender }),
    noDraft: t("noDraft"),
    restoreDraft: t("restoreDraft"),
    discardDraft: t("discardDraft"),
    flow: flowLabelsOf(t),
    consent: consentLabelsOf(t),
    favorites: t("favorites"),
    recents: t("recents"),
    pin: (label) => t("pin", { label }),
    unpin: (label) => t("unpin", { label }),
    goTo: t("goTo"),
    pages: t("pages"),
    actions: t("actions"),
    moreActions: t("moreActions"),
    breadcrumb: t("breadcrumb"),
    audit: {
      createdAt: t("audit.createdAt"),
      createdBy: t("audit.createdBy"),
      updatedAt: t("audit.updatedAt"),
      updatedBy: t("audit.updatedBy"),
    },
    yes: t("yes"),
    no: t("no"),
    notSet: t("notSet"),
    dropFile: t("dropFile"),
    browseFiles: t("browseFiles"),
    fileColumns: (names) => t("fileColumns", { names }),
    fileUpTo: (size) => t("fileUpTo", { size }),
    imageFiles: t("imageFiles"),
    controls: controlsOf(t),
    issues: ({ code: issue, params, label }) =>
      lookup(locale, `issues.${issue}`, { ...params, ...(label === undefined ? {} : { label }) }),
    missingRecord: (id) => t("missingRecord", { id }),
    addRow: t("addRow"),
    removeRow: (row) => t("removeRow", { row }),
    invalidDuration: t("invalidDuration"),
    errors: errorsOf(t),
    bulkResult: (succeeded, failed) => t("bulkResult", { succeeded, failed }),
    retryFailed: (count) => t("retryFailed", { count }),
    editConflict: {
      title: (title) => t("editConflict.title", { title, gender }),
      description: t("editConflict.description"),
      field: t("editConflict.field"),
      yours: t("editConflict.yours"),
      theirs: t("editConflict.theirs"),
      original: t("editConflict.original"),
      keepMine: t("editConflict.keepMine"),
      takeTheirs: t("editConflict.takeTheirs"),
      merge: t("editConflict.merge"),
      choice: (field) => t("editConflict.choice", { field }),
      changed: (name) => t("editConflict.changed", one(name)),
      changedDescription: t("editConflict.changedDescription"),
      reload: t("editConflict.reload"),
      saveAnyway: t("editConflict.saveAnyway"),
      noRecord: t("editConflict.noRecord"),
      noConflict: t("editConflict.noConflict"),
      saving: t("editConflict.saving"),
      noField: (field) => t("editConflict.noField", { field }),
      noSide: (side) => t("editConflict.noSide", { side, mine: ConflictChoice.mine, theirs: ConflictChoice.theirs }),
    },
    reverted: t("reverted"),
    work: workOf(t),
    importFile: t("importFile"),
    importUnreadable: t("importUnreadable"),
    sheet: t("sheet"),
    exportXlsx: t("exportXlsx"),
    exportFile: t("exportFile"),
    exportJson: t("exportJson"),
    exportStarted: t("exportStarted"),
    palette: paletteLabelsOf(t),
    upload: uploadOf(t),
    lines: linesLabelsOf(t),
    board: boardLabelsOf(t, other),
    dashboard: dashboardLabelsOf(t),
    editCell: t("editCell"),
    schedule: scheduleLabelsOf(t),
    history: historyLabelsOf(t),
    thread: threadLabelsOf(t),
    series: seriesLabelsOf(t),
    workflow: workflowLabelsOf(t),
    assignee: assigneeLabelsOf(t),
    governance: governanceLabelsOf(t),
    session: {
      idleTitle: t("session.idleTitle"),
      idleCountdown: (time) => t("session.idleCountdown", { time }),
      staySignedIn: t("session.staySignedIn"),
      signOut: t("session.signOut"),
      signIn: t("session.signIn"),
      email: t("session.email"),
      password: t("session.password"),
      emailRequired: t("session.emailRequired"),
      passwordRequired: t("session.passwordRequired"),
      unknownAccount: t("session.unknownAccount"),
      wrongCredentials: t("session.wrongCredentials"),
    },
    language: {
      label: t("language.label"),
      unsupported: (language) => t("language.unsupported", { code: language }),
      onServer: t("language.onServer"),
    },
    tenant: tenantLabelsOf(t),
    viewSharing: viewSharingLabelsOf(t),
    refusals: refusalLabelsOf(t),
    handler: handlerLabelsOf(t),
    settingsScreen: {
      title: t("settingsScreen.title"),
      saved: t("settingsScreen.saved"),
      reset: t("settingsScreen.reset"),
      changed: t("settingsScreen.changed"),
    },
    notificationsScreen: notificationsLabelsOf(t),
    appearanceScreen: appearanceLabelsOf(t),
  }
}

const built = new WeakMap<Locale, Map<string, DataLabels>>()

/**
 * Messages about a resource get its `gender`; `{one}` and `{other}` are its name in lower case, `{One}` and `{Other}`
 * as written. Given the resource's key, a text under `resources.<key>` in the catalog words it for that resource
 * (`resources.tasks.notFound`, `resources.tasks.editConflict.changed`), with the same values.
 */
export function dataLabelsOf(locale: Locale, gender: string = NoGender, resource?: string): DataLabels {
  let byGender = built.get(locale)
  if (!byGender) {
    byGender = new Map()
    built.set(locale, byGender)
  }
  const cacheKey = resource === undefined ? gender : `${gender}|${resource}`
  const known = byGender.get(cacheKey)
  if (known) return known
  const labels = build(locale, gender, resource)
  byGender.set(cacheKey, labels)
  return labels
}

export { Gender }
