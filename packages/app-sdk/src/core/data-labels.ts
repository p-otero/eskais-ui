import type { ErrorReason, JobState } from "./constants.ts"
import {
  consentLabelsEn,
  consentLabelsEs,
  flowLabelsEn,
  flowLabelsEs,
  type ConsentLabels,
  type FlowLabels,
} from "./flow-labels.ts"

export type ImportCounts = { created: number; updated: number; failed: number; cancelled: boolean }

/** Text of the Eskais UI controls the blocks render: list status, filters, comboboxes, file and date fields. */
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

/** Text of background work: polls, live sources, server jobs and cooldowns. */
export type WorkLabels = {
  /** A `usePollUntil` that gave up waiting. */
  pollTimedOut: string
  /** A `defineLive` source that failed and subscribes again. */
  liveReconnecting: string
  /** `NavJobs`' button and popover. */
  jobs: string
  /** `NavJobs`' button with runs going: "Background jobs, 2 running". */
  jobsRunning: (count: number, locale?: string) => string
  noJobs: string
  /** A run's state, by `JobState`. */
  jobStates: Readonly<Record<JobState, string>>
  /** A run's progress: "3 of 10". */
  jobProgress: (done: number, total: number, locale?: string) => string
  cancelJob: (label: string) => string
  dismissJob: (label: string) => string
  download: (label: string) => string
  /** The toast when a run ends. */
  jobDone: (label: string) => string
  jobFailed: (label: string) => string
  /** Why a run can't be cancelled: it ended, or its job has no `cancel`. */
  cantCancel: string
  /** A control in its cooldown: "Available again in 42 seconds". */
  availableIn: (seconds: number, locale?: string) => string
}

/** Text of a file upload: each file's progress, its buttons, and why a file wasn't added. */
export type UploadLabels = {
  /** The group agents operate a field's uploads through: "Invoice uploads". */
  tool: (label: string) => string
  waiting: string
  uploading: (name: string) => string
  done: (name: string) => string
  cancelled: string
  cancel: (name: string) => string
  retry: (name: string) => string
  remove: (name: string) => string
  issues: {
    type: (name: string) => string
    /** `max` is already formatted: "5 MB". */
    size: (name: string, max: string) => string
    count: (name: string, max: number, locale?: string) => string
    invalid: (name: string) => string
  }
}

/** A schema issue as forms read it: a code (`required`, `email`, `minLength`…) with its params and the field's label. */
export type IssueText = { code: string; params: Record<string, unknown>; label?: string; message?: string }

export type RowRange = { from: number; to: number; total?: number | undefined; estimate?: boolean | undefined }

/**
 * Every generic text the App SDK shows, passed to `DataLayer`. `{ one }` and `{ other }` are the resource's label in
 * the singular and the plural. Nothing has a default in any language: pass `dataLabelsEn`, `dataLabelsEs` or yours.
 */
export type DataLabels = {
  create: (one: string) => string
  edit: string
  editRecord: (title: string) => string
  remove: string
  restore: string
  save: string
  cancel: string
  undo: string
  open: string
  back: string
  retry: string
  records: (other: string) => string
  listTool: (other: string) => string
  removeRecords: (other: string) => string
  rowActions: (title: string) => string
  /** The group agents create a record through from a combobox: "Quick create country". */
  quickCreate: (one: string) => string
  createOption: (text: string) => string
  creatingOption: (text: string) => string
  empty: (other: string) => string
  errorTitle: (other: string) => string
  notFound: (one: string) => string
  forbidden: (one: string) => string
  notAllowed: string
  /** A route guard's page, when the session may not open the path. */
  forbiddenPage: string
  /** The banner that shows rows a background reload held back. */
  newRows: (count: number, locale?: string) => string
  /** `useDialogs`: confirm's yes, and alert's button. */
  confirm: string
  ok: string
  range: (range: RowRange, locale?: string) => string
  loading: string
  search: (other: string) => string
  filters: (other: string) => string
  pageSize: string
  addFilter: string
  resetFilters: string
  removeFilter: (field: string) => string
  previousPage: string
  nextPage: string
  page: (page: number) => string
  pagination: (other: string) => string
  loadMore: string
  showDeleted: string
  columns: string
  views: (other: string) => string
  allRows: string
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
  selected: (count: number, locale?: string) => string
  selectAllMatching: (count: number, other: string, locale?: string) => string
  allMatchingSelected: (count: number, other: string, locale?: string) => string
  clearSelection: string
  exportCsv: string
  importCsv: string
  importTitle: (other: string) => string
  /** The group agents import rows through, apart from the dialog's name. */
  importTool: (other: string) => string
  importNoRows: string
  columnField: (column: string) => string
  skipColumn: string
  next: string
  close: string
  importReady: (valid: number, invalid: number, locale?: string) => string
  importRows: (count: number, locale?: string) => string
  downloadErrors: string
  importing: (done: number, total: number, locale?: string) => string
  stop: string
  importSummary: (counts: ImportCounts, locale?: string) => string
  line: string
  errorColumn: string
  exportTooLarge: (count: number, limit: number, locale?: string) => string
  confirmRemove: (target: string) => string
  confirmRemoveDescription: string
  removeAgentConfirm: (target: string) => string
  removed: (count: number, other: string, locale?: string) => string
  created: (title: string) => string
  saved: (title: string) => string
  restored: (count: number, locale?: string) => string
  failed: string
  unsavedChanges: string
  discard: string
  keepEditing: string
  draftFound: (date: Date, locale?: string) => string
  draft: (title: string) => string
  restoreDraft: string
  discardDraft: string
  /** A `defineFlow` wizard: `ResourceFlow` and its agent refusals. */
  flow: FlowLabels
  /** A `defineConsent` checkbox: `ConsentField`. */
  consent: ConsentLabels
  favorites: string
  recents: string
  pin: (label: string) => string
  unpin: (label: string) => string
  goTo: string
  pages: string
  actions: string
  breadcrumb: string
  audit: { createdAt: string; createdBy: string; updatedAt: string; updatedBy: string }
  yes: string
  no: string
  notSet: string
  /** The drop zone of a file or image field. */
  dropFile: string
  browseFiles: string
  controls: ControlLabels
  /**
   * A schema issue's text in the dictionary's language, for forms (their `messages`) and the importer;
   * `undefined` keeps the form's own English text.
   */
  issues: (issue: IssueText) => string | undefined
  /** An id that no related record has, in an import. */
  missingRecord: (id: string) => string
  addRow: string
  removeRow: (row: number) => string
  invalidDuration: string
  /** What a person reads about a failed call, by its reason; `defineErrors` can word one otherwise. */
  errors: Readonly<Record<ErrorReason, string>>
  /** A bulk action's outcome: "3 done, 2 failed". */
  bulkResult: (succeeded: number, failed: number, locale?: string) => string
  /** The button that runs a bulk action again on the rows that failed. */
  retryFailed: (count: number, locale?: string) => string
  /** The idle timeout's warning. */
  session: {
    idleTitle: string
    /** `time` is what's left, like "0:42". */
    idleCountdown: (time: string) => string
    staySignedIn: string
    signOut: string
  }
  /** A `defineSettings` screen. Each one's own texts go under `settings.<key>`: `title`, `fields`, `values`. */
  settingsScreen: {
    title: string
    saved: string
    reset: string
  }
  /** The import button when it takes more than CSV. */
  importFile: string
  importUnreadable: string
  /** Names the choice of a workbook's sheet. */
  sheet: string
  exportXlsx: string
  /** The export menu's button, when it offers more than one format. */
  exportFile: string
  upload: UploadLabels
  work: WorkLabels
  /** The dialog that settles an edit someone else saved first. */
  editConflict: EditConflictLabels
  /** Said when a change shown at once (`optimistic`) failed and was put back. */
  reverted: string
}

/** The texts of the dialog that settles an edit conflict: yours, theirs and the original, field by field. */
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
  /** The choice for one field, for people using a screen reader and agents. */
  choice: (field: string) => string
}

const count = (value: number, locale?: string) => new Intl.NumberFormat(locale).format(value)
const day = (date: Date, locale?: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date)

export const dataLabelsEn: DataLabels = {
  create: (one) => `New ${one.toLocaleLowerCase()}`,
  edit: "Edit",
  editRecord: (title) => `Edit ${title}`,
  remove: "Delete",
  restore: "Restore",
  save: "Save",
  cancel: "Cancel",
  undo: "Undo",
  open: "Open",
  back: "Back",
  retry: "Try again",
  records: (other) => `${other} records`,
  listTool: (other) => `${other} list`,
  removeRecords: (other) => `Remove ${other.toLocaleLowerCase()}`,
  rowActions: (title) => `Actions for ${title}`,
  quickCreate: (one) => `Quick create ${one.toLocaleLowerCase()}`,
  createOption: (text) => `Create “${text}”`,
  creatingOption: (text) => `Creating “${text}”…`,
  empty: (other) => `No ${other.toLocaleLowerCase()}`,
  errorTitle: (other) => `Couldn't load ${other.toLocaleLowerCase()}`,
  notFound: (one) => `This ${one.toLocaleLowerCase()} doesn't exist`,
  forbidden: (one) => `You can't see this ${one.toLocaleLowerCase()}`,
  notAllowed: "You don't have permission",
  forbiddenPage: "You don't have access to this page",
  newRows: (value, locale) => `Show ${count(value, locale)} new ${value === 1 ? "row" : "rows"}`,
  confirm: "Confirm",
  ok: "OK",
  range: ({ from, to, total, estimate }, locale) => {
    const shown = `Showing ${count(from, locale)}–${count(to, locale)}`
    if (total === undefined) return shown
    return `${shown} of ${estimate === true ? "about " : ""}${count(total, locale)}`
  },
  loading: "Loading…",
  search: (other) => `Search ${other.toLocaleLowerCase()}`,
  filters: (other) => `${other} filters`,
  pageSize: "Rows per page",
  addFilter: "Add filter",
  resetFilters: "Reset filters",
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
  importRows: (value, locale) => `Import ${count(value, locale)} ${value === 1 ? "row" : "rows"}`,
  downloadErrors: "Download rows with errors",
  importing: (done, total, locale) => `Imported ${count(done, locale)} of ${count(total, locale)}`,
  stop: "Stop",
  importSummary: ({ created, updated, failed, cancelled }, locale) =>
    `${cancelled ? "Stopped. " : ""}${count(created, locale)} created, ${count(updated, locale)} updated, ${count(failed, locale)} failed.`,
  line: "Row",
  errorColumn: "Error",
  exportTooLarge: (value, limit, locale) =>
    `${count(value, locale)} rows exceed the ${count(limit, locale)}-row limit of a browser export`,
  confirmRemove: (target) => `Delete ${target}?`,
  confirmRemoveDescription: "This can't be undone.",
  removeAgentConfirm: (target) => `Deletes ${target}`,
  removed: (value, other, locale) => `${count(value, locale)} ${other.toLocaleLowerCase()} deleted`,
  created: (title) => `${title} created`,
  saved: (title) => `${title} saved`,
  restored: (value, locale) => `${count(value, locale)} restored`,
  failed: "Something went wrong",
  unsavedChanges: "Discard your unsaved changes?",
  discard: "Discard",
  keepEditing: "Keep editing",
  draftFound: (date, locale) => `You have unsaved changes from ${day(date, locale)}.`,
  draft: (title) => `${title} draft`,
  restoreDraft: "Restore",
  discardDraft: "Discard",
  flow: flowLabelsEn,
  consent: consentLabelsEn,
  favorites: "Favorites",
  recents: "Recent",
  pin: (label) => `Pin ${label}`,
  unpin: (label) => `Unpin ${label}`,
  goTo: "Go to",
  pages: "Pages",
  actions: "Actions",
  breadcrumb: "Breadcrumb",
  audit: { createdAt: "Created", createdBy: "Created by", updatedAt: "Updated", updatedBy: "Updated by" },
  yes: "Yes",
  no: "No",
  notSet: "Not set",
  dropFile: "Drop a file here",
  browseFiles: "Browse files",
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
  work: {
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
  },
  editConflict: {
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
  },
  reverted: "The change was undone.",
  importFile: "Import file",
  importUnreadable: "This file can't be read. Choose a CSV or Excel (.xlsx) file.",
  sheet: "Sheet",
  exportXlsx: "Export Excel",
  exportFile: "Export",
  upload: {
    tool: (label) => `${label} uploads`,
    waiting: "Waiting",
    uploading: (name) => `Uploading ${name}`,
    done: (name) => `${name} uploaded`,
    cancelled: "Cancelled",
    cancel: (name) => `Cancel uploading ${name}`,
    retry: (name) => `Retry ${name}`,
    remove: (name) => `Remove ${name}`,
    issues: {
      type: (name) => `${name} isn't a type of file this takes.`,
      size: (name, max) => `${name} is larger than ${max}.`,
      count: (name, max, locale) =>
        `${name} wasn't added: up to ${count(max, locale)} ${max === 1 ? "file" : "files"}.`,
      invalid: (name) => `${name} can't be added.`,
    },
  },
  session: {
    idleTitle: "Are you still there?",
    idleCountdown: (time) => `You'll be signed out in ${time}.`,
    staySignedIn: "Stay signed in",
    signOut: "Sign out",
  },
  settingsScreen: {
    title: "Settings",
    saved: "Settings saved",
    reset: "Restore defaults",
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
    case "email":
      return "Introduce un correo electrónico válido."
    case "url":
      return "Introduce una URL válida."
    case "pattern":
      return "Usa el formato indicado."
    case "invalid":
      return "Este valor no es válido."
    default:
      return undefined
  }
}

export const dataLabelsEs: DataLabels = {
  create: (one) => `Nuevo ${one.toLocaleLowerCase()}`,
  edit: "Editar",
  editRecord: (title) => `Editar ${title}`,
  remove: "Eliminar",
  restore: "Restaurar",
  save: "Guardar",
  cancel: "Cancelar",
  undo: "Deshacer",
  open: "Abrir",
  back: "Volver",
  retry: "Reintentar",
  records: (other) => `Registros de ${other.toLocaleLowerCase()}`,
  listTool: (other) => `Lista de ${other.toLocaleLowerCase()}`,
  removeRecords: (other) => `Borrar ${other.toLocaleLowerCase()}`,
  rowActions: (title) => `Acciones de ${title}`,
  quickCreate: (one) => `Alta rápida de ${one.toLocaleLowerCase()}`,
  createOption: (text) => `Crear «${text}»`,
  creatingOption: (text) => `Creando «${text}»…`,
  empty: (other) => `No hay ${other.toLocaleLowerCase()}`,
  errorTitle: (other) => `No se han podido cargar los ${other.toLocaleLowerCase()}`,
  notFound: (one) => `Este ${one.toLocaleLowerCase()} no existe`,
  forbidden: (one) => `No tienes permiso para ver este ${one.toLocaleLowerCase()}`,
  notAllowed: "No tienes permiso",
  forbiddenPage: "No tienes acceso a esta página",
  newRows: (value, locale) => `Mostrar ${count(value, locale)} ${value === 1 ? "fila nueva" : "filas nuevas"}`,
  confirm: "Confirmar",
  ok: "Aceptar",
  range: ({ from, to, total, estimate }, locale) => {
    const shown = `Mostrando ${count(from, locale)}–${count(to, locale)}`
    if (total === undefined) return shown
    return `${shown} de ${estimate === true ? "unos " : ""}${count(total, locale)}`
  },
  loading: "Cargando…",
  search: (other) => `Buscar ${other.toLocaleLowerCase()}`,
  filters: (other) => `Filtros de ${other.toLocaleLowerCase()}`,
  pageSize: "Filas por página",
  addFilter: "Añadir filtro",
  resetFilters: "Quitar filtros",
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
  importRows: (value, locale) => `Importar ${count(value, locale)} ${value === 1 ? "fila" : "filas"}`,
  downloadErrors: "Descargar las filas con errores",
  importing: (done, total, locale) => `Importadas ${count(done, locale)} de ${count(total, locale)}`,
  stop: "Detener",
  importSummary: ({ created, updated, failed, cancelled }, locale) =>
    `${cancelled ? "Detenida. " : ""}${count(created, locale)} creadas, ${count(updated, locale)} actualizadas, ${count(failed, locale)} con error.`,
  line: "Fila",
  errorColumn: "Error",
  exportTooLarge: (value, limit, locale) =>
    `${count(value, locale)} filas superan el límite de ${count(limit, locale)} de una exportación en el navegador`,
  confirmRemove: (target) => `¿Eliminar ${target}?`,
  confirmRemoveDescription: "No se puede deshacer.",
  removeAgentConfirm: (target) => `Elimina ${target}`,
  removed: (value, other, locale) => `${count(value, locale)} ${other.toLocaleLowerCase()} eliminados`,
  created: (title) => `${title} creado`,
  saved: (title) => `${title} guardado`,
  restored: (value, locale) => `${count(value, locale)} restaurados`,
  failed: "Algo ha fallado",
  unsavedChanges: "¿Descartar los cambios sin guardar?",
  discard: "Descartar",
  keepEditing: "Seguir editando",
  draftFound: (date, locale) => `Tienes cambios sin guardar del ${day(date, locale)}.`,
  draft: (title) => `Borrador de ${title.toLocaleLowerCase()}`,
  restoreDraft: "Recuperar",
  discardDraft: "Descartar",
  flow: flowLabelsEs,
  consent: consentLabelsEs,
  favorites: "Favoritos",
  recents: "Recientes",
  pin: (label) => `Fijar ${label}`,
  unpin: (label) => `Quitar ${label} de favoritos`,
  goTo: "Ir a",
  pages: "Páginas",
  actions: "Acciones",
  breadcrumb: "Migas de pan",
  audit: { createdAt: "Alta", createdBy: "Creado por", updatedAt: "Modificado", updatedBy: "Modificado por" },
  yes: "Sí",
  no: "No",
  notSet: "Sin valor",
  dropFile: "Suelta un archivo aquí",
  browseFiles: "Elegir archivos",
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
  work: {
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
  },
  editConflict: {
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
  },
  reverted: "El cambio se ha deshecho.",
  importFile: "Importar archivo",
  importUnreadable: "No se puede leer este archivo. Elige un CSV o un Excel (.xlsx).",
  sheet: "Hoja",
  exportXlsx: "Exportar Excel",
  exportFile: "Exportar",
  upload: {
    tool: (label) => `Subidas de ${label}`,
    waiting: "En espera",
    uploading: (name) => `Subiendo ${name}`,
    done: (name) => `${name} subido`,
    cancelled: "Cancelada",
    cancel: (name) => `Cancelar la subida de ${name}`,
    retry: (name) => `Reintentar ${name}`,
    remove: (name) => `Quitar ${name}`,
    issues: {
      type: (name) => `${name} no es un tipo de archivo admitido.`,
      size: (name, max) => `${name} ocupa más de ${max}.`,
      count: (name, max, locale) =>
        `${name} no se ha añadido: como máximo ${count(max, locale)} ${max === 1 ? "archivo" : "archivos"}.`,
      invalid: (name) => `${name} no se puede añadir.`,
    },
  },
  session: {
    idleTitle: "¿Sigues ahí?",
    idleCountdown: (time) => `Se cerrará tu sesión en ${time}.`,
    staySignedIn: "Seguir conectado",
    signOut: "Cerrar sesión",
  },
  settingsScreen: {
    title: "Ajustes",
    saved: "Ajustes guardados",
    reset: "Restaurar los valores predeterminados",
  },
}
