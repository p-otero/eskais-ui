import { createChange, definePrimitive, dispatch, type ChangeDetails, type ChangeOptions } from "@ui-sdk/core"

import { DocumentKind } from "@/components/ui/document-viewer-source"
import { settled, unavailable } from "@/lib/action-refusal"
import { ChangeReason } from "@/lib/change-reason"

export const DocumentViewerStatus = {
  loading: "loading",
  ready: "ready",
  error: "error",
} as const
export type DocumentViewerStatus = (typeof DocumentViewerStatus)[keyof typeof DocumentViewerStatus]

/** A scale (1 is 100%) or `fit-width`, which follows the viewer's width. */
type DocumentZoom = number | "fit-width"

type DocumentViewerChangeReason =
  | typeof ChangeReason.itemPress
  | typeof ChangeReason.keyboard
  | typeof ChangeReason.input
  | typeof ChangeReason.scroll
  | typeof ChangeReason.imperative

type DocumentViewerDownloadDetails = ChangeDetails<typeof ChangeReason.itemPress | typeof ChangeReason.imperative>

type DocumentViewerOptions = {
  status?: DocumentViewerStatus
  kind?: DocumentKind
  /** Whether the toolbar and agents offer `download`. @defaultValue true */
  downloadable?: boolean
  /** Saves the loaded file; `undefined` while there's nothing to save. */
  save?: () => void
  /** The loaded file's name, which `onDownload` receives. */
  fileName?: string
  page?: number
  defaultPage?: number
  onPageChange?: (page: number, details: ChangeDetails<DocumentViewerChangeReason>) => void
  zoom?: DocumentZoom
  defaultZoom?: DocumentZoom
  onZoomChange?: (zoom: DocumentZoom, details: ChangeDetails<DocumentViewerChangeReason>) => void
  sheet?: number
  defaultSheet?: number
  onSheetChange?: (sheet: number, details: ChangeDetails<DocumentViewerChangeReason>) => void
  query?: string
  defaultQuery?: string
  onQueryChange?: (query: string, details: ChangeDetails<DocumentViewerChangeReason>) => void
  /** Called with the file's name before it's saved; `details.cancel()` keeps it from saving. */
  onDownload?: (name: string, details: DocumentViewerDownloadDetails) => void
}

type DocumentViewerState = {
  status: DocumentViewerStatus
  kind: DocumentKind | undefined
  page: number
  pageCount: number
  /** The last page, which an agent's snapshot shows (UI SDK reads `max`); 0 without pages. */
  max: number
  zoom: DocumentZoom
  /** The scale shown now: `zoom`, or what `fit-width` comes to. */
  scale: number
  sheet: number
  sheets: string[]
  query: string
  matchCount: number
  /** The current match, from 0; -1 with none. */
  match: number
  /** Bumped on every request to show `page` or `match`, so a renderer scrolls there even to the same place. */
  jump: number
  jumpTo: DocumentJump
}

/** What a jump shows: a page, or the current match. */
export const DocumentJump = {
  page: "page",
  match: "match",
} as const
export type DocumentJump = (typeof DocumentJump)[keyof typeof DocumentJump]

const ZOOM_MIN = 0.25
const ZOOM_MAX = 5
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]

const pagedKinds: readonly (DocumentKind | undefined)[] = ["pdf", "docx"]
const sheetKinds: readonly (DocumentKind | undefined)[] = ["xlsx", "xls", "csv"]

const kindNames: Readonly<Record<DocumentKind, string>> = {
  pdf: "a PDF",
  docx: "a Word document",
  xlsx: "a spreadsheet",
  xls: "a spreadsheet",
  csv: "a CSV file",
  unsupported: "a file that can't be shown",
}

type Call = { reason: DocumentViewerChangeReason; event?: Event }

function callOf(options: unknown): Call {
  if (typeof options !== "object" || options === null) return { reason: "imperative" }
  const { reason = "imperative", event } = options as ChangeOptions<DocumentViewerChangeReason>
  return { reason, event: event instanceof Event ? event : undefined }
}

function parseZoom(value: unknown): DocumentZoom | undefined {
  if (value === "fit-width" || value === "fit") return "fit-width"
  if (typeof value === "number") return value
  if (typeof value !== "string") return undefined
  const text = value.trim()
  const percent = text.endsWith("%")
  const number = Number(percent ? text.slice(0, -1) : text)
  if (text === "" || Number.isNaN(number)) return undefined
  return percent || number > ZOOM_MAX ? number / 100 : number
}

/** The next zoom step past `scale` in a direction, within the range. */
function zoomStep(scale: number, direction: 1 | -1): number {
  if (direction === 1) return ZOOM_STEPS.find((step) => step > scale + 0.001) ?? ZOOM_MAX
  return ZOOM_STEPS.findLast((step) => step < scale - 0.001) ?? ZOOM_MIN
}

const documentViewer = definePrimitive({
  name: "document-viewer",
  options: {
    status: "string",
    kind: "string",
    downloadable: "boolean",
    save: "value",
    fileName: "string",
    page: "number",
    defaultPage: "number",
    onPageChange: "callback",
    zoom: "value",
    defaultZoom: "value",
    onZoomChange: "callback",
    sheet: "number",
    defaultSheet: "number",
    onSheetChange: "callback",
    query: "string",
    defaultQuery: "string",
    onQueryChange: "callback",
    onDownload: "callback",
  },
  controlled: ["page", "zoom", "sheet", "query"],
  state: (options: DocumentViewerOptions): DocumentViewerState => ({
    status: options.status ?? "loading",
    kind: options.kind,
    page: options.page ?? options.defaultPage ?? 1,
    pageCount: 0,
    max: 0,
    zoom: options.zoom ?? options.defaultZoom ?? "fit-width",
    scale: 1,
    sheet: options.sheet ?? options.defaultSheet ?? 0,
    sheets: [],
    query: options.query ?? options.defaultQuery ?? "",
    matchCount: 0,
    match: -1,
    jump: 0,
    jumpTo: "page",
  }),
  sync: (options) => ({
    status: options.status ?? "loading",
    kind: options.kind,
    ...(options.page === undefined ? {} : { page: options.page }),
    ...(options.zoom === undefined ? {} : { zoom: options.zoom }),
    ...(options.sheet === undefined ? {} : { sheet: options.sheet }),
    ...(options.query === undefined ? {} : { query: options.query }),
  }),
  api: (context) => {
    const change = createChange(context)

    const blocked = (action: string, call: Call) => {
      const { status, kind } = context.store.get()
      if (status === DocumentViewerStatus.loading)
        return unavailable(action, "isn't available while the document loads", call)
      if (status === DocumentViewerStatus.error)
        return unavailable(action, "isn't available: the document couldn't be opened", call)
      if (kind === DocumentKind.unsupported)
        return unavailable(action, "isn't available: this file can't be shown", call)
      return undefined
    }
    const pagedOnly = (action: string, call: Call) => {
      const early = blocked(action, call)
      if (early !== undefined) return early
      const { kind } = context.store.get()
      if (!pagedKinds.includes(kind)) {
        const name = kind === undefined ? "this file" : kindNames[kind]
        return unavailable(action, `isn't available for ${name}, which has no pages`, call)
      }
      return undefined
    }
    const jump = (to: DocumentJump) => {
      const { jump: count } = context.store.get()
      context.store.set({ jump: count + 1, jumpTo: to })
    }
    const showPage = (page: number, action: string, call: Call) => {
      if (page === context.store.get().page) {
        jump("page")
        return true
      }
      const done = settled(change("page", page, call), action, call)
      if (done) jump("page")
      return done
    }
    const step = (direction: 1 | -1, action: string, options: unknown) => {
      const call = callOf(options)
      const early = pagedOnly(action, call)
      if (early !== undefined) return early
      const { page, pageCount } = context.store.get()
      const target = page + direction
      if (target < 1) return unavailable(action, "isn't available on the first page", call)
      if (target > pageCount) return unavailable(action, "isn't available on the last page", call)
      return showPage(target, action, call)
    }
    const stepMatch = (direction: 1 | -1, action: string, options: unknown) => {
      const call = callOf(options)
      const early = blocked(action, call)
      if (early !== undefined) return early
      const { matchCount, match, query } = context.store.get()
      if (query === "") return unavailable(action, "isn't available with nothing searched", call)
      if (matchCount === 0) return unavailable(action, `isn't available: "${query}" has no matches`, call)
      context.store.set({ match: (match + direction + matchCount) % matchCount })
      jump("match")
      return true
    }

    return {
      nextPage: (options?: ChangeOptions<DocumentViewerChangeReason>) => step(1, "nextPage", options),
      previousPage: (options?: ChangeOptions<DocumentViewerChangeReason>) => step(-1, "previousPage", options),
      /** Shows a page, from 1. */
      goToPage(page: unknown, options?: ChangeOptions<DocumentViewerChangeReason>) {
        const call = callOf(options)
        const early = pagedOnly("goToPage", call)
        if (early !== undefined) return early
        const { pageCount } = context.store.get()
        const target = typeof page === "string" && page.trim() !== "" ? Number(page) : page
        if (typeof target !== "number" || !Number.isInteger(target) || target < 1 || target > pageCount)
          throw new RangeError(`goToPage takes a page from 1 to ${String(pageCount)}.`)
        return showPage(target, "goToPage", call)
      },
      /** A scale (`1.5`), a percentage (`"150%"`) or `"fit-width"`. */
      setZoom(zoom: unknown, options?: ChangeOptions<DocumentViewerChangeReason>) {
        const call = callOf(options)
        const early = blocked("setZoom", call)
        if (early !== undefined) return early
        const value = parseZoom(zoom)
        if (value === undefined || (value !== "fit-width" && (value < ZOOM_MIN || value > ZOOM_MAX)))
          throw new RangeError(
            `setZoom takes "fit-width" or a scale from ${String(ZOOM_MIN)} to ${String(ZOOM_MAX)} ("150%" or 1.5).`,
          )
        if (value === context.store.get().zoom) return true
        return settled(change("zoom", value, call), "setZoom", call)
      },
      zoomIn: (options?: ChangeOptions<DocumentViewerChangeReason>) => {
        const call = callOf(options)
        const { scale } = context.store.get()
        if (scale >= ZOOM_MAX) return unavailable("zoomIn", "isn't available at the largest zoom", call)
        return settled(change("zoom", zoomStep(scale, 1), call), "zoomIn", call)
      },
      zoomOut: (options?: ChangeOptions<DocumentViewerChangeReason>) => {
        const call = callOf(options)
        const { scale } = context.store.get()
        if (scale <= ZOOM_MIN) return unavailable("zoomOut", "isn't available at the smallest zoom", call)
        return settled(change("zoom", zoomStep(scale, -1), call), "zoomOut", call)
      },
      /** A sheet by its name or its position, from 0. */
      selectSheet(sheet: unknown, options?: ChangeOptions<DocumentViewerChangeReason>) {
        const call = callOf(options)
        const early = blocked("selectSheet", call)
        if (early !== undefined) return early
        const { kind, sheets, sheet: current } = context.store.get()
        if (!sheetKinds.includes(kind)) {
          const name = kind === undefined ? "this file" : kindNames[kind]
          return unavailable("selectSheet", `isn't available for ${name}, which has no sheets`, call)
        }
        if (kind === DocumentKind.csv)
          return unavailable("selectSheet", "isn't available: a CSV file has one sheet", call)
        const byName = typeof sheet === "string" ? sheets.indexOf(sheet) : -1
        const asNumber = typeof sheet === "string" && sheet.trim() !== "" ? Number(sheet) : sheet
        const index = byName !== -1 ? byName : asNumber
        if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= sheets.length)
          throw new RangeError(
            `selectSheet takes one of ${sheets.map((name) => `"${name}"`).join(", ")}, or its position from 0.`,
          )
        if (index === current) return true
        return settled(change("sheet", index, call), "selectSheet", call)
      },
      /** Finds text in the document and shows the first match; an empty query clears the search. */
      search(query: unknown, options?: ChangeOptions<DocumentViewerChangeReason>) {
        const call = callOf(options)
        const early = blocked("search", call)
        if (early !== undefined) return early
        if (typeof query !== "string") throw new TypeError("search takes the text to find.")
        if (query === context.store.get().query) {
          if (context.store.get().matchCount > 0) jump("match")
          return true
        }
        return settled(change("query", query, call), "search", call)
      },
      nextMatch: (options?: ChangeOptions<DocumentViewerChangeReason>) => stepMatch(1, "nextMatch", options),
      previousMatch: (options?: ChangeOptions<DocumentViewerChangeReason>) => stepMatch(-1, "previousMatch", options),
      download(options?: ChangeOptions<typeof ChangeReason.itemPress | typeof ChangeReason.imperative>) {
        const call = callOf(options)
        if (context.options().downloadable === false) return unavailable("download", "isn't offered here", call)
        if (context.store.get().status === DocumentViewerStatus.loading)
          return unavailable("download", "isn't available while the document loads", call)
        const { save } = context.options()
        if (!save) return unavailable("download", "isn't available: the file couldn't be loaded", call)
        const reason = call.reason === ChangeReason.itemPress ? "item-press" : "imperative"
        const done = settled(
          !dispatch(context, "onDownload", context.options().fileName ?? "", { reason, event: call.event }),
          "download",
          call,
        )
        if (done) save()
        return done
      },
      /** For the renderer: what the loaded document holds. */
      report(found: Partial<Pick<DocumentViewerState, "pageCount" | "sheets" | "scale">>) {
        context.store.set(found.pageCount === undefined ? found : { ...found, max: found.pageCount })
      },
      /** For the renderer: how many matches the query has. The first becomes current and is shown. */
      reportMatches(count: number) {
        context.store.set({ matchCount: count, match: count > 0 ? 0 : -1 })
        if (count > 0) jump("match")
      },
      /** For the renderer: the page now in view as the reader scrolls. */
      pageInView(page: number) {
        const state = context.store.get()
        if (page === state.page || page < 1 || page > state.pageCount) return
        change("page", page, { reason: "scroll" })
      },
    }
  },
  slots: (slot) => ({
    root: slot<{}, DocumentViewerState>({
      role: "group",
      state: (state) => ({ ...state }),
      attrs: (state) => ({
        "data-status": state.status,
        "data-kind": state.kind,
      }),
    }),
  }),
  agent: {
    actions: [
      "nextPage",
      "previousPage",
      "goToPage",
      "setZoom",
      "selectSheet",
      "search",
      "nextMatch",
      "previousMatch",
      "download",
    ],
  },
})

export { documentViewer, parseZoom, ZOOM_MAX, ZOOM_MIN, zoomStep }
export type {
  DocumentViewerChangeReason,
  DocumentViewerDownloadDetails,
  DocumentViewerOptions,
  DocumentViewerState,
  DocumentZoom,
}
