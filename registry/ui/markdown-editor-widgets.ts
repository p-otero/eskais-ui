import { WidgetType, type EditorView } from "@codemirror/view"

export const PortalKind = { codeLanguage: "code-language", table: "table", embed: "embed" } as const
export type PortalKind = (typeof PortalKind)[keyof typeof PortalKind]

type PortalEntry =
  | { kind: typeof PortalKind.codeLanguage; host: HTMLElement; view: EditorView; info: string }
  | { kind: typeof PortalKind.table; host: HTMLElement; view: EditorView; source: string }
  | { kind: typeof PortalKind.embed; host: HTMLElement; view: EditorView; target: string; alias: string | undefined }

/** Widgets whose content React renders through portals, so their controls are UI SDK parts. */
class PortalStore {
  private entries = new Map<HTMLElement, PortalEntry>()
  private listeners = new Set<() => void>()
  private snapshot: PortalEntry[] = []

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  readonly getSnapshot = () => this.snapshot

  set(entry: PortalEntry) {
    this.entries.set(entry.host, entry)
    this.changed()
  }
  delete(host: HTMLElement) {
    if (this.entries.delete(host)) this.changed()
  }
  private changed() {
    this.snapshot = [...this.entries.values()]
    for (const listener of this.listeners) listener()
  }
}

class BulletWidget extends WidgetType {
  override eq() {
    return true
  }
  toDOM() {
    const span = document.createElement("span")
    span.dataset.slot = "markdown-bullet"
    span.setAttribute("aria-hidden", "true")
    return span
  }
  override ignoreEvent() {
    return false
  }
}

class TaskWidget extends WidgetType {
  readonly checked: boolean
  readonly label: string

  constructor(checked: boolean, label: string) {
    super()
    this.checked = checked
    this.label = label
  }
  override eq(other: TaskWidget) {
    return other.checked === this.checked && other.label === this.label
  }
  toDOM() {
    const box = document.createElement("input")
    box.type = "checkbox"
    box.checked = this.checked
    box.dataset.slot = "markdown-task"
    box.setAttribute("aria-label", this.label)
    return box
  }
  override ignoreEvent() {
    return false
  }
}

class LabelWidget extends WidgetType {
  readonly text: string

  constructor(text: string) {
    super()
    this.text = text
  }
  override eq(other: LabelWidget) {
    return other.text === this.text
  }
  toDOM() {
    const span = document.createElement("span")
    span.textContent = this.text
    return span
  }
  override ignoreEvent() {
    return false
  }
}

class CodeLanguageWidget extends WidgetType {
  readonly info: string
  readonly store: PortalStore

  constructor(info: string, store: PortalStore) {
    super()
    this.info = info
    this.store = store
  }
  override eq(other: CodeLanguageWidget) {
    return other.info === this.info && other.store === this.store
  }
  toDOM(view: EditorView) {
    const host = document.createElement("span")
    host.dataset.slot = "markdown-code-language"
    host.contentEditable = "false"
    this.store.set({ kind: "code-language", host, view, info: this.info })
    return host
  }
  override destroy(dom: HTMLElement) {
    this.store.delete(dom)
  }
}

class TableWidget extends WidgetType {
  readonly source: string
  readonly store: PortalStore
  readonly rows: number

  constructor(source: string, store: PortalStore, rows: number) {
    super()
    this.source = source
    this.store = store
    this.rows = rows
  }
  override eq(other: TableWidget) {
    return other.source === this.source && other.store === this.store
  }
  override get estimatedHeight() {
    return this.rows * 36
  }
  toDOM(view: EditorView) {
    const host = document.createElement("div")
    host.dataset.slot = "markdown-table-widget"
    host.contentEditable = "false"
    this.store.set({ kind: "table", host, view, source: this.source })
    return host
  }
  override ignoreEvent(event: Event) {
    return event.type !== "mousedown"
  }
  override destroy(dom: HTMLElement) {
    this.store.delete(dom)
  }
}

class EmbedWidget extends WidgetType {
  readonly target: string
  readonly alias: string | undefined
  readonly store: PortalStore

  constructor(target: string, alias: string | undefined, store: PortalStore) {
    super()
    this.target = target
    this.alias = alias
    this.store = store
  }
  override eq(other: EmbedWidget) {
    return other.target === this.target && other.alias === this.alias && other.store === this.store
  }
  toDOM(view: EditorView) {
    const host = document.createElement("span")
    host.dataset.slot = "markdown-embed-widget"
    host.contentEditable = "false"
    this.store.set({ kind: "embed", host, view, target: this.target, alias: this.alias })
    return host
  }
  override destroy(dom: HTMLElement) {
    this.store.delete(dom)
  }
}

export { BulletWidget, CodeLanguageWidget, EmbedWidget, LabelWidget, PortalStore, TableWidget, TaskWidget }
export type { PortalEntry }
