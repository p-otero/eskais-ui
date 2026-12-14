import type { ConsentLabels, FlowLabels } from "../core/flow-labels.ts"
import type { HistoryLabels } from "../core/history-labels.ts"
import type { LinesLabels } from "../core/lines-labels.ts"
import type { ScheduleCellText, ScheduleLabels } from "../core/schedule-labels.ts"
import type { SeriesLabels } from "../core/series-labels.ts"
import type { ThreadLabels } from "../core/thread-labels.ts"
import type { MessageValues } from "./format.ts"

type Translate = (key: string, values?: MessageValues) => string

export function flowLabelsOf(t: Translate): FlowLabels {
  const f = (key: string, values?: MessageValues) => t(`flow.${key}`, values)
  return {
    progress: (step, total) => f("progress", { step, total }),
    finish: f("finish"),
    restart: f("restart"),
    resumed: (date) => f("resumed", { date }),
    firstStep: f("firstStep"),
    lastStep: f("lastStep"),
    busy: f("busy"),
    unknownStep: (step) => f("unknownStep", { step }),
    skippedStep: (step) => f("skippedStep", { step }),
    refused: f("refused"),
    completed: f("completed"),
  }
}

export function consentLabelsOf(t: Translate): ConsentLabels {
  return {
    accept: (document) => t("consent.accept", { document }),
    required: (document) => t("consent.required", { document }),
    version: (version) => t("consent.version", { version }),
  }
}

export function historyLabelsOf(t: Translate): HistoryLabels {
  const h = (key: string, values?: MessageValues) => t(`history.${key}`, values)
  return {
    title: h("title"),
    view: h("view"),
    of: (title) => h("of", { title }),
    empty: h("empty"),
    loadMore: h("loadMore"),
    notAllowed: h("notAllowed"),
    created: h("created"),
    updated: h("updated"),
    removed: h("removed"),
    someone: h("someone"),
    entry: (kind, actor, fields) => h("entry", { kind, actor, fields }),
    did: (actor, did) => h("did", { actor, did }),
    atStep: (entry, step) => h("atStep", { entry, step }),
    withReason: (entry, reason) => h("withReason", { entry, reason }),
    change: (field, before, after) => h("change", { field, before, after }),
    hidden: (field) => h("hidden", { field }),
    field: h("field"),
    before: h("before"),
    after: h("after"),
    hiddenValue: h("hiddenValue"),
    row: (field, id) => h("row", { field, id }),
    inRow: (field, row) => h("inRow", { field, row }),
    rowAdded: (row) => h("rowAdded", { row }),
    rowRemoved: (row) => h("rowRemoved", { row }),
    changes: (count) => h("changes", { count }),
    noChanges: h("noChanges"),
    reason: (reason) => h("reason", { reason }),
    noEntry: (entry) => h("noEntry", { entry }),
    noMore: h("noMore"),
  }
}

export function linesLabelsOf(t: Translate): LinesLabels {
  const l = (key: string, values?: MessageValues) => t(`lines.${key}`, values)
  return {
    line: (line) => l("line", { line }),
    add: l("add"),
    remove: (line) => l("remove", { line }),
    moveUp: (line) => l("moveUp", { line }),
    moveDown: (line) => l("moveDown", { line }),
    total: l("total"),
    empty: l("empty"),
    moved: (line, to) => l("moved", { line, to }),
    readOnly: l("readOnly"),
    noLine: (line) => l("noLine", { line }),
    first: (line) => l("first", { line }),
    last: (line) => l("last", { line }),
  }
}

const InColumn = { yes: "yes", no: "no" } as const

const scheduleCell = ({ start, end, column }: ScheduleCellText) => ({
  start,
  end,
  column: column ?? "",
  inColumn: column === undefined ? InColumn.no : InColumn.yes,
})

export function scheduleLabelsOf(t: Translate): ScheduleLabels {
  const s = (key: string, values?: MessageValues) => t(`schedule.${key}`, values)
  const cell = scheduleCell
  return {
    previousDay: s("previousDay"),
    nextDay: s("nextDay"),
    time: s("time"),
    free: (slot) => s("free", cell(slot)),
    unavailable: (slot) => s("unavailable", cell(slot)),
    booking: (booking) => s("booking", { ...cell(booking), title: booking.title }),
  }
}

export function threadLabelsOf(t: Translate): ThreadLabels {
  const m = (key: string, values?: MessageValues) => t(`thread.${key}`, values)
  return {
    title: m("title"),
    of: (title) => m("of", { title }),
    empty: m("empty"),
    loadMore: m("loadMore"),
    reply: m("reply"),
    note: m("note"),
    kind: m("kind"),
    message: m("message"),
    replyPlaceholder: m("replyPlaceholder"),
    notePlaceholder: m("notePlaceholder"),
    sendReply: m("sendReply"),
    addNote: m("addNote"),
    internal: m("internal"),
    someone: m("someone"),
    notAllowedRead: m("notAllowedRead"),
    notAllowed: m("notAllowed"),
    emptyMessage: m("emptyMessage"),
    noMore: m("noMore"),
  }
}

export function seriesLabelsOf(t: Translate): SeriesLabels {
  const m = (key: string, values?: MessageValues) => t(`series.${key}`, values)
  return {
    frequency: m("frequency"),
    never: m("never"),
    daily: m("daily"),
    weekly: m("weekly"),
    ends: m("ends"),
    until: m("until"),
    count: m("count"),
    untilDate: m("untilDate"),
    times: m("times"),
    summary: (count, last) => m("summary", { count, last }),
    conflicts: (count) => m("conflicts", { count }),
    skip: m("skip"),
    created: (count, skipped) => m("created", { count, skipped }),
    scope: { single: m("scope.single"), following: m("scope.following"), all: m("scope.all") },
  }
}
