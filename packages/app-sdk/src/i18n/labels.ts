import { checkLabelsOf } from "./check-labels.ts"
import { refusalLabelsOf } from "./refusal-labels.ts"
import { ErrorReason } from "../core/constants.ts"
import type { ActionLabels, ControlLabels, DataLabels } from "../core/data-labels.ts"
import { catalogEn } from "./catalog-en.ts"
import { actionEn } from "./catalog-en-parts.ts"
import { defineLabels, type LabelWords, type LabelsOf } from "./define-labels.ts"
import { flag } from "./flag.ts"
import { Gender } from "./messages.ts"
import { issuesOf } from "./field-error-key.ts"
import type { MessageValues } from "./format.ts"

const RangeShape = { partial: "partial", estimate: "estimate", exact: "exact" } as const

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

function actionWords({ t }: LabelWords): ActionLabels {
  return {
    confirm: t("confirm"),
    save: t("save"),
    ok: t("ok"),
    cancel: t("cancel"),
    undo: t("undo"),
    done: t("done"),
    retry: t("retry"),
    failed: t("failed"),
    reverted: t("reverted"),
    bulkResult: (succeeded, failed) => t("bulkResult", { succeeded, failed }),
    retryFailed: (count) => t("retryFailed", { count }),
    ...checkLabelsOf(t),
    refusal: {
      unavailable: (action, reason) => t("refusal.unavailable", { action, reason }),
      refused: (action) => t("refusal.refused", { action }),
      refusedBecause: (action, reason) => t("refusal.refusedBecause", { action, reason }),
    },
    errors: errorsOf(t),
    refusals: { alreadyRunning: t("refusals.alreadyRunning"), confirmHost: t("refusals.confirmHost") },
  }
}

/** What running an action, asking first and telling how it went say: the part of `dataLabelsOf` an action needs. */
export const actionLabelsOf: LabelsOf<ActionLabels> = /* @__PURE__ */ defineLabels(actionEn, actionWords)

function recordWords(words: LabelWords): DataLabels {
  const { t, gender, lower, one, other } = words
  return {
    ...actionWords(words),
    create: (name) => t("create", one(name)),
    createRecord: (name) => t("createRecord", one(name)),
    saveChanges: t("saveChanges"),
    edit: t("edit"),
    editRecord: (title) => t("editRecord", { title, gender }),
    inStateFor: (state, duration) => t("inStateFor", { state, duration }),
    remove: t("remove"),
    restore: t("restore"),
    open: t("open"),
    back: t("back"),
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
    errorTitleOne: (name) => t("errorTitleOne", one(name)),
    notFound: (name) => t("notFound", one(name)),
    forbidden: (name) => t("forbidden", one(name)),
    forbiddenPage: t("forbiddenPage"),
    notFoundPage: t("notFoundPage"),
    newRows: (count) => t("newRows", { count }),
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
    selected: (count) => t("selected", { count, gender }),
    selectAllMatching: (count, name) => t("selectAllMatching", { count, ...other(name) }),
    allMatchingSelected: (count, name) => t("allMatchingSelected", { count, ...other(name) }),
    clearSelection: t("clearSelection"),
    exportCsv: t("exportCsv"),
    importCsv: t("importCsv"),
    next: t("next"),
    close: t("close"),
    stop: t("stop"),
    exportTooLarge: (count, limit) => t("exportTooLarge", { count, limit }),
    confirmRemove: (target, count = 1) => t("confirmRemove", { target, count, gender }),
    confirmRemoveDescription: t("confirmRemoveDescription"),
    ...(words.scoped.has("confirmRemoveButton") ? { confirmRemoveButton: t("confirmRemoveButton") } : {}),
    removeAgentConfirm: (target) => t("removeAgentConfirm", { target, gender }),
    removed: (count, name) => t("removed", { count, ...other(name) }),
    removedOne: (title) => t("removedOne", { title, gender }),
    created: (title) => t("created", { title, gender }),
    saved: (title) => t("saved", { title, gender }),
    restored: (count) => t("restored", { count, gender }),
    unsavedChanges: t("unsavedChanges"),
    discard: t("discard"),
    keepEditing: t("keepEditing"),
    draftFound: (date) => t("draftFound", { date }),
    draft: (title) => t("draft", { title: lower(title), Title: title, gender }),
    noDraft: t("noDraft"),
    restoreDraft: t("restoreDraft"),
    discardDraft: t("discardDraft"),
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
    currencyUnknown: t("currencyUnknown"),
    unknownCurrency: (amount) => t("unknownCurrency", { amount }),
    unknownMinorUnits: (amount) => t("unknownMinorUnits", { amount }),
    dropFile: t("dropFile"),
    browseFiles: t("browseFiles"),
    fileColumns: (names) => t("fileColumns", { names }),
    fileUpTo: (size) => t("fileUpTo", { size }),
    imageFiles: t("imageFiles"),
    controls: controlsOf(t),
    issues: issuesOf(words.given, words.scoped, words.resource),
    missingRecord: (id) => t("missingRecord", { id }),
    addRow: t("addRow"),
    removeRow: (row) => t("removeRow", { row }),
    invalidDuration: t("invalidDuration"),
    importFile: t("importFile"),
    exportXlsx: t("exportXlsx"),
    exportFile: t("exportFile"),
    exportJson: t("exportJson"),
    exportStarted: t("exportStarted"),
    editCell: t("editCell"),
    totals: t("totals"),
    refusals: refusalLabelsOf(t),
  }
}

/**
 * The records' texts: lists, tables, forms, exports and drafts, with `actionLabelsOf`'s. `{one}` and
 * `{other}` are the resource's name in lower case, `{One}` and `{Other}` as written; a text under
 * `resources.<key>` in the catalog words it for that resource (`resources.tasks.notFound`), with the same values.
 */
export const dataLabelsOf: LabelsOf<DataLabels> = /* @__PURE__ */ defineLabels(catalogEn, recordWords)

export { Gender }
