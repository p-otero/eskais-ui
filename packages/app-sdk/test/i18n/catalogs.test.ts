import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, test } from "vitest"

import en from "../../locales/en.json"
import es from "../../locales/es.json"
import { checkMessage } from "../../src/i18n/format.ts"
import { dataLabelsEn, dataLabelsEs, featureLabelsEn, featureLabelsEs } from "../../src/testing/index.ts"
import { valuesOf } from "../../src/entry/blocks.ts"
import {
  appearanceScreenLabelsOf,
  assigneeLabelsOf,
  boardLabelsOf,
  consentLabelsOf,
  dashboardLabelsOf,
  dataLabelsOf,
  editConflictLabelsOf,
  flowLabelsOf,
  governanceLabelsOf,
  handlerLabelsOf,
  historyLabelsOf,
  importLabelsOf,
  languageLabelsOf,
  linesLabelsOf,
  notificationsScreenLabelsOf,
  paletteLabelsOf,
  scheduleLabelsOf,
  seriesLabelsOf,
  sessionLabelsOf,
  settingsScreenLabelsOf,
  tenantLabelsOf,
  threadLabelsOf,
  uploadLabelsOf,
  viewLabelsOf,
  viewSharingLabelsOf,
  workflowLabelsOf,
  workLabelsOf,
  type LabelsOf,
} from "../../src/index.ts"
import { defineLocale, std, stdField, type FeatureLabels, type Locale, type Messages } from "../../src/index.ts"
import { flattenCatalog } from "../../src/i18n/define-locale.ts"
import { Gender, IssueCode } from "../../src/i18n/messages.ts"
import { stdState } from "../../src/i18n/standard.ts"
import { isFunction, isRecord } from "../../src/core/guards.ts"

const typedEn: Messages = en
const typedEs: Messages = es

function leaves(value: Record<string, unknown>, prefix = ""): Map<string, unknown> {
  const found = new Map<string, unknown>()
  for (const [key, entry] of Object.entries(value)) {
    const path = prefix === "" ? key : `${prefix}.${key}`
    if (isRecord(entry)) for (const [inner, leaf] of leaves(entry, path)) found.set(inner, leaf)
    else found.set(path, entry)
  }
  return found
}

const featureParts: { [K in keyof FeatureLabels]: LabelsOf<FeatureLabels[K]> } = {
  flow: flowLabelsOf,
  consent: consentLabelsOf,
  palette: paletteLabelsOf,
  upload: uploadLabelsOf,
  lines: linesLabelsOf,
  board: boardLabelsOf,
  dashboard: dashboardLabelsOf,
  schedule: scheduleLabelsOf,
  history: historyLabelsOf,
  thread: threadLabelsOf,
  series: seriesLabelsOf,
  workflow: workflowLabelsOf,
  assignee: assigneeLabelsOf,
  governance: governanceLabelsOf,
  work: workLabelsOf,
  editConflict: editConflictLabelsOf,
  session: sessionLabelsOf,
  language: languageLabelsOf,
  tenant: tenantLabelsOf,
  viewSharing: viewSharingLabelsOf,
  handler: handlerLabelsOf,
  settingsScreen: settingsScreenLabelsOf,
  notificationsScreen: notificationsScreenLabelsOf,
  appearanceScreen: appearanceScreenLabelsOf,
}

const allLabelsOf = (locale: Locale): Record<string, unknown> => ({
  ...dataLabelsOf(locale),
  ...viewLabelsOf(locale),
  ...importLabelsOf(locale),
  ...Object.fromEntries(Object.entries(featureParts).map(([name, part]) => [name, part(locale)])),
})

const allEn: Record<string, unknown> = { ...dataLabelsEn, ...featureLabelsEn }
const allEs: Record<string, unknown> = { ...dataLabelsEs, ...featureLabelsEs }

function labelKeys(labels: Record<string, unknown>) {
  const keys = [...leaves(labels).keys()].filter((key) => key !== "issues")
  return [...keys, ...valuesOf(IssueCode).map((code) => `issues.${code}`)].toSorted()
}

const sourceRoot = join(import.meta.dirname, "../../src")

// Perf: every quoted word once, since searching the whole source for each key took over 5 seconds.
const quotedOutsideCatalogs = new Set(
  readdirSync(sourceRoot, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/u.test(file) && !/^i18n[\\/]catalog|labels/u.test(file))
    .flatMap((file) => [...readFileSync(join(sourceRoot, file), "utf8").matchAll(/"(?=([\w.-]+)")/gu)])
    .map((match) => match[1]),
)
const worded = (key: string) => quotedOutsideCatalogs.has(key) || quotedOutsideCatalogs.has(key.split(".").at(-1))

const isShared = (key: string) => key.startsWith("fields.") || key.startsWith("states.")
const ownKeys = (catalog: Messages) => Object.keys(flattenCatalog(catalog)).filter((key) => !isShared(key))

const date = new Date(2026, 0, 5, 10, 30)

const samples: Record<string, readonly (readonly unknown[])[]> = {
  create: [["Pedido"], ["País"]],
  createRecord: [["Pedido"], ["País"]],
  editRecord: [["Acme"]],
  inStateFor: [["Paid", "3 days"]],
  records: [["Pedidos"]],
  listTool: [["Pedidos"]],
  removeRecords: [["Pedidos"]],
  rowActions: [["Acme"]],
  selectRow: [["Acme"]],
  quickCreate: [["País"]],
  createOption: [["Acme"]],
  creatingOption: [["Acme"]],
  empty: [["Pedidos"]],
  errorTitle: [["Pedidos"]],
  notFound: [["Pedido"]],
  forbidden: [["Pedido"]],
  newRows: [[1], [1200]],
  range: [
    [{ from: 1, to: 20 }],
    [{ from: 21, to: 40, total: 312 }],
    [{ from: 1, to: 20, total: 1200, estimate: true }],
  ],
  pageOf: [[{ from: 1, to: 20, page: 3 }], [{ from: 21, to: 40, page: 2, pageCount: 1200 }]],
  search: [["Pedidos"]],
  filters: [["Pedidos"]],
  removeFilter: [["Estado"]],
  page: [[3]],
  pagination: [["Pedidos"]],
  views: [["Pedidos"]],
  removeView: [["Mía"]],
  removeViews: [["Pedidos"]],
  confirmRemoveView: [["Mía"]],
  viewOptions: [["Mía"]],
  selected: [[3]],
  selectAllMatching: [[312, "Pedidos"]],
  allMatchingSelected: [[312, "Pedidos"]],
  importTitle: [["Pedidos"]],
  importTool: [["Pedidos"]],
  columnField: [["E-mail"]],
  importReady: [
    [1, 2],
    [5, 0],
  ],
  importRows: [[1], [4]],
  importing: [[3, 10]],
  importSummary: [
    [{ created: 1, updated: 2, failed: 0, cancelled: true }],
    [{ created: 1200, updated: 0, failed: 3, cancelled: false }],
  ],
  importLeftOut: [[1], [1200]],
  importLeftOutOf: [
    ["Motivo", 1, "3"],
    ["Motivo", 2, "3, 5"],
  ],
  exportTooLarge: [[23_410, 10_000]],
  confirmRemove: [["Acme"]],
  removeAgentConfirm: [["Acme"]],
  removed: [[2, "Pedidos"]],
  created: [["Acme"]],
  saved: [["Acme"]],
  restored: [[2]],
  draftFound: [[date]],
  draft: [["Nuevo pedido"]],
  pin: [["Pedidos"]],
  unpin: [["Pedidos"]],
  missingRecord: [["7"]],
  removeRow: [[2]],
  importPlanned: [
    [2, 1],
    [1, 0],
  ],
  "lines.moved": [[1, 2]],
  "board.wip": [[2, 3]],
  "dashboard.limit": [["50", "84%"]],
  "board.moveTo": [["Acme"]],
  "board.loadedTotal": [["Importe"]],
  "schedule.free": [[{ start: "9:00", end: "9:30", column: "Sala A" }], [{ start: "9:00", end: "9:30" }]],
  "schedule.unavailable": [[{ start: "9:00", end: "9:30", column: "Sala A" }], [{ start: "9:00", end: "9:30" }]],
  "schedule.booking": [
    [{ title: "Revisión", start: "9:00", end: "10:00", column: "Sala A" }],
    [{ title: "Revisión", start: "9:00", end: "10:00" }],
  ],
  "governance.onBehalf": [["Asistente", "Ana"]],
  "governance.outcome": [["done"], ["refused"], ["failed"], ["pending"], ["rejected"]],
  "governance.readOnlyAgent": [["Asistente"]],
  "governance.notGranted": [["Asistente", "remove"]],
  "history.of": [["Acme"]],
  "history.entry": [
    ["created", "Ana", ""],
    ["removed", "Ana", ""],
    ["updated", "Ana", "Estado"],
  ],
  "history.did": [["Ana", "lo aprobó"]],
  "history.atStep": [["Ana lo aprobó", "Finanzas"]],
  "history.withReason": [["Leo lo rechazó", "falta el recibo"]],
  "history.change": [["Estado", "Borrador", "Pagado"]],
  "history.hidden": [["Contraseña"]],
  "history.row": [["Líneas", "7"]],
  "history.inRow": [["Cantidad", "Líneas #7"]],
  "history.rowAdded": [["Líneas #7"]],
  "history.rowRemoved": [["Líneas #7"]],
  "history.changes": [[1], [1200]],
  "history.reason": [["Error de tecleo"]],
  "history.noEntry": [["r9"]],
  "thread.of": [["#1042"]],
  "series.summary": [
    [1, "30 dic 2026"],
    [1200, "30 dic 2026"],
  ],
  "series.conflicts": [[1], [1200]],
  "series.created": [
    [1, 1],
    [1200, 2],
  ],
  "workflow.notFrom": [["Recibir", "Enviado o Borrador", "Cancelado"]],
  "workflow.noPath": [["Enviado", "Borrador"]],
  bulkResult: [
    [3, 2],
    [1200, 1],
  ],
  retryFailed: [[2]],
  "editConflict.title": [["Acme"]],
  "editConflict.choice": [["Precio"]],
  "editConflict.noField": [["color"]],
  "editConflict.noSide": [["ours"]],
  "handler.keyChanged": [["projectId"]],
  "refusal.unavailable": [["orders.markPaid", "Tu rol solo puede consultar"]],
  "refusal.refused": [["start"]],
  "refusal.refusedBecause": [["update", "el registro ha cambiado"]],
  "refusals.importFormats": [["csv, xlsx"]],
  "refusals.exportFormats": [["csv, json"]],
  "refusals.exportTooLarge": [[23_410, 10_000]],
  "palette.noResults": [["acme"]],
  "palette.needsApproval": [["Commands"]],
  "palette.needsNoApproval": [["Commands"]],
  "refusals.columnFull": [["Haciendo", 3]],
  "handler.notAFilter": [["secret"]],
  "session.idleCountdown": [["0:42"]],
  "controls.filters.chip": [
    ["Estado", "Pagado"],
    ["Estado", ""],
  ],
  "controls.filters.selected": [[3]],
  "controls.combobox.remove": [["Acme"]],
  "controls.combobox.empty": [[""], ["ab"]],
  "controls.combobox.count": [
    [1, false],
    [20, true],
  ],
  "controls.files.remove": [["a.csv"]],
  "controls.files.rejected": [["a.csv"]],
  "work.jobsRunning": [[1], [1200]],
  "work.jobProgress": [[40, 1200]],
  "work.cancelJob": [["Exportar pedidos"]],
  "work.dismissJob": [["Exportar pedidos"]],
  "work.download": [["Exportar pedidos"]],
  "work.jobDone": [["Exportar pedidos"]],
  "work.jobFailed": [["Exportar pedidos"]],
  "work.availableIn": [[1], [42]],
  "upload.tool": [["Factura"]],
  "upload.uploading": [["a.pdf"]],
  "upload.done": [["a.pdf"]],
  "upload.cancel": [["a.pdf"]],
  "upload.retry": [["a.pdf"]],
  "upload.remove": [["a.pdf"]],
  "upload.issues.type": [["a.exe"]],
  "upload.issues.size": [["a.pdf", "5 MB"]],
  "upload.issues.count": [
    ["a.pdf", 1],
    ["b.pdf", 1200],
  ],
  "upload.issues.invalid": [["a.pdf"]],
  "flow.progress": [
    [1, 3],
    [2, 1200],
  ],
  "flow.resumed": [[date]],
  "flow.unknownStep": [["billing"]],
  "flow.skippedStep": [["billing"]],
  "consent.accept": [["Términos del servicio"]],
  "consent.required": [["Términos del servicio"]],
  "consent.version": [["2026-11"]],
  "notificationsScreen.bell": [[1], [1200]],
  "notificationsScreen.overflow": [[99]],
  "notificationsScreen.more": [["Factura pagada"]],
  "notificationsScreen.mute": [["Menciones"]],
  "notificationsScreen.selected": [[1], [3]],
  "notificationsScreen.removeTitle": [[1], [3]],
  "notificationsScreen.removeAllTitle": [["Archivadas"]],
  "appearanceScreen.inherit": [["Oscuro"]],
  "appearanceScreen.notOneOf": [["neon", "default, glass"]],
}

const takesLocale = new Set([
  "range",
  "pageOf",
  "newRows",
  "selected",
  "selectAllMatching",
  "allMatchingSelected",
  "importReady",
  "importRows",
  "importing",
  "importSummary",
  "importLeftOut",
  "importLeftOutOf",
  "exportTooLarge",
  "refusals.exportTooLarge",
  "removed",
  "restored",
  "draftFound",
  "bulkResult",
  "retryFailed",
  "controls.filters.selected",
  "controls.combobox.count",
  "work.jobsRunning",
  "work.jobProgress",
  "work.availableIn",
  "upload.issues.count",
  "flow.progress",
  "flow.resumed",
  "history.changes",
  "series.summary",
  "series.conflicts",
  "series.created",
  "notificationsScreen.bell",
  "notificationsScreen.overflow",
  "notificationsScreen.selected",
  "notificationsScreen.removeTitle",
])

function mismatches(code: string, dictionary: Record<string, unknown>, catalog: Record<string, unknown>) {
  const actual = leaves(catalog)
  const found: string[] = []
  for (const [key, value] of leaves(dictionary)) {
    if (key === "issues") continue
    const own = actual.get(key)
    const cases = isFunction(value) ? (samples[key] ?? [["missing sample"]]) : [[]]
    for (const args of cases) {
      const call = (fn: unknown, extra: readonly unknown[]): unknown =>
        isFunction(fn) ? Reflect.apply(fn, undefined, [...args, ...extra]) : fn
      const expected = call(value, takesLocale.has(key) ? [code] : [])
      const said = call(own, [])
      if (said !== expected) found.push(`${key}(${JSON.stringify(args)}): ${String(said)} ≠ ${String(expected)}`)
    }
  }
  return found
}

describe("the shipped catalogs", () => {
  test("have every DataLabels text, and beyond them only the refusals the core words itself", () => {
    const keys = labelKeys(allEn)
    for (const catalog of [typedEn, typedEs]) {
      const own = ownKeys(catalog)
      expect(keys.filter((key) => !own.includes(key))).toEqual([])
      expect(own.filter((key) => !keys.includes(key) && !worded(key))).toEqual([])
    }
  })

  test("word every std, stdField and stdState key, and nothing else under fields and states", () => {
    const standard = [...valuesOf(std), ...valuesOf(stdField), ...valuesOf(stdState)]
    for (const catalog of [typedEn, typedEs]) {
      const flat = flattenCatalog(catalog)
      expect(standard.filter((key) => flat[key] === undefined)).toEqual([])
      const shared = Object.keys(flat).filter(isShared)
      expect(shared.toSorted()).toEqual([...valuesOf(stdField), ...valuesOf(stdState)].toSorted())
    }
  })

  test("are valid ICU MessageFormat", () => {
    for (const message of [...Object.values(flattenCatalog(en)), ...Object.values(flattenCatalog(es))])
      expect(() => checkMessage(message)).not.toThrow()
  })

  test("say what dataLabelsEn says", () => {
    expect(mismatches("en", allEn, allLabelsOf(defineLocale("en", { messages: en })))).toEqual([])
  })

  test("say what dataLabelsEs says, and agree with a feminine resource", () => {
    const locale = defineLocale("es", { messages: es })
    expect(mismatches("es", allEs, allLabelsOf(locale))).toEqual([])
    const feminine = dataLabelsOf(locale, Gender.feminine)
    expect(feminine.create("Línea")).toBe("Nueva línea")
    expect(feminine.notFound("Línea")).toBe("Esta línea no existe.")
    expect(feminine.removed(2, "Líneas")).toBe("2 líneas eliminadas")
    expect(feminine.created("L-7")).toBe("L-7 creada")
  })

  test("word schema issues as the forms do", () => {
    const english = dataLabelsOf(defineLocale("en", { messages: en }))
    expect(english.issues({ code: "minLength", params: { min: 3 } })).toBe("Use at least 3 characters.")
    expect(english.issues({ code: "required", params: {} })).toBe("This field is required.")
    expect(english.issues({ code: "unknown", params: {} })).toBeUndefined()
    const spanish = dataLabelsOf(defineLocale("es", { messages: es }))
    for (const code of valuesOf(IssueCode)) {
      const issue = { code, params: { min: 1, max: 5, multipleOf: 5, field: "Divisa" } }
      expect(spanish.issues(issue)).toBe(dataLabelsEs.issues(issue))
    }
  })
})
