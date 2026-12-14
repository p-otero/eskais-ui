export type HistoryLabels = {
  /** The timeline's heading and the record page's tab. */
  title: string
  /** The row action that opens it. */
  view: string
  /** The dialog's title: "History of Acme". */
  of: (title: string) => string
  empty: string
  loadMore: string
  /** Why the session can't see it, when its rule refused with no reason. */
  notAllowed: string
  created: string
  updated: string
  removed: string
  /** A revision with no actor. */
  someone: string
  /** What an entry did, in a sentence: "Ana Ruiz changed Status and Total". */
  entry: (kind: string, actor: string, fields: string) => string
  /** What was done, after who did it: "Ana Ruiz" and "approved it". */
  did: (actor: string, did: string) => string
  /** An entry's sentence with the step it was done in: "Ana Ruiz approved it (Finance)". */
  atStep: (entry: string, step: string) => string
  /** An entry's sentence with what the person wrote: "Leo Gil rejected it: the receipt is missing". */
  withReason: (entry: string, reason: string) => string
  /** "Status: Draft → Paid". */
  change: (field: string, before: string, after: string) => string
  /** A changed field whose values never show (a password). */
  hidden: (field: string) => string
  /** The change table's columns, and what stands for a hidden value in it. */
  field: string
  before: string
  after: string
  hiddenValue: string
  /** A row of a list, by its id: "Lines #7". */
  row: (field: string, id: string) => string
  /** A field inside a row: "Quantity (Lines #7)". */
  inRow: (field: string, row: string) => string
  rowAdded: (row: string) => string
  rowRemoved: (row: string) => string
  /** The toggle that shows an entry's changes. */
  changes: (count: number, locale?: string) => string
  /** An entry that changed no field the page shows. */
  noChanges: string
  reason: (reason: string) => string
  /** Why `show` can't open an entry. */
  noEntry: (entry: string) => string
  /** Why `loadMore` can't run. */
  noMore: string
}

const count = (value: number, locale?: string) => new Intl.NumberFormat(locale).format(value)

const entryEn = { created: "created the record", removed: "deleted the record" }
const entryEs = { created: "creó el registro", removed: "eliminó el registro" }

const entryText =
  (verbs: Readonly<Record<string, string>>, changed: string) => (kind: string, actor: string, fields: string) =>
    `${actor} ${verbs[kind] ?? `${changed} ${fields}`}`

const sentenceLabels = {
  did: (actor: string, did: string) => `${actor} ${did}`,
  atStep: (entry: string, step: string) => `${entry} (${step})`,
  withReason: (entry: string, reason: string) => `${entry}: ${reason}`,
}

export const historyLabelsEn: HistoryLabels = {
  title: "History",
  view: "View history",
  of: (title) => `History of ${title}`,
  empty: "No changes recorded yet.",
  loadMore: "Load more",
  notAllowed: "You can't see this record's history",
  created: "Created",
  updated: "Updated",
  removed: "Deleted",
  someone: "Someone",
  entry: entryText(entryEn, "changed"),
  ...sentenceLabels,
  change: (field, before, after) => `${field}: ${before} → ${after}`,
  hidden: (field) => `${field}: changed (hidden)`,
  field: "Field",
  before: "Before",
  after: "After",
  hiddenValue: "Hidden",
  row: (field, id) => `${field} #${id}`,
  inRow: (field, row) => `${field} (${row})`,
  rowAdded: (row) => `Added ${row}`,
  rowRemoved: (row) => `Removed ${row}`,
  changes: (value, locale) => `${count(value, locale)} ${value === 1 ? "change" : "changes"}`,
  noChanges: "No field changed.",
  reason: (reason) => `Reason: ${reason}`,
  noEntry: (entry) => `there's no entry ${entry}`,
  noMore: "there are no older entries",
}

export const historyLabelsEs: HistoryLabels = {
  title: "Historial",
  view: "Ver historial",
  of: (title) => `Historial de ${title}`,
  empty: "Aún no hay cambios registrados.",
  loadMore: "Cargar más",
  notAllowed: "No puedes ver el historial de este registro",
  created: "Alta",
  updated: "Modificación",
  removed: "Eliminación",
  someone: "Alguien",
  entry: entryText(entryEs, "cambió"),
  ...sentenceLabels,
  change: (field, before, after) => `${field}: ${before} → ${after}`,
  hidden: (field) => `${field}: cambiado (oculto)`,
  field: "Campo",
  before: "Antes",
  after: "Después",
  hiddenValue: "Oculto",
  row: (field, id) => `${field} #${id}`,
  inRow: (field, row) => `${field} (${row})`,
  rowAdded: (row) => `Se añadió ${row}`,
  rowRemoved: (row) => `Se quitó ${row}`,
  changes: (value, locale) => `${count(value, locale)} ${value === 1 ? "cambio" : "cambios"}`,
  noChanges: "No cambió ningún campo.",
  reason: (reason) => `Motivo: ${reason}`,
  noEntry: (entry) => `no hay ninguna entrada ${entry}`,
  noMore: "no hay entradas más antiguas",
}
