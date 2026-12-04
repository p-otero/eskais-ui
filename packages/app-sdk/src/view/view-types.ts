import type { ActionTarget } from "../action/action.ts"
import type { SelectionKind, SelectionMode } from "../core/constants.ts"
import type { CallContext, Query, SortSpec, Target } from "../core/contracts.ts"
import type { PreferencesStore } from "../preferences/stores.ts"
import type { SavedView, ViewStore } from "./saved-views.ts"
import type { Allowed } from "../core/refusal.ts"
import type { Resource } from "../resource/resource.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import type { Text } from "../i18n/locale.ts"

export type ViewState<F> = {
  filter: Partial<F>
  search: string
  sort: readonly SortSpec[]
  page: number
  size: number
  /** Visible columns, in order; every column that isn't hidden by default when unset. */
  columns?: readonly string[] | undefined
  scope?: string | undefined
  /** The saved view or preset applied; it stays when the state moves away from it, which `views.modified()` tells. */
  view?: string | undefined
}

/** A tab over the list; its label shows with `resolveText`, so it may be a message. */
export type ViewScope<F> = { id: string; label: Text; filter: Partial<F>; count?: boolean }

export type ViewPreset<F> = { id: string; label: Text; state: Partial<ViewState<F>> }

export type ViewOptions<F> = {
  /** Keeps the state in the URL through the `RouterAdapter`. Default true. */
  url?: boolean
  urlPrefix?: string
  scopes?: readonly ViewScope<F>[]
  presets?: readonly ViewPreset<F>[]
  /** Where saved views live. Default: this browser (`localViews`), marked "only in this browser". */
  store?: ViewStore<F>
  preferences?: PreferencesStore
  /** Rows per page. Default 25. */
  size?: number
  selection?: SelectionMode
  /** A filter that always applies and never shows, like a tenant. */
  baseFilter?: Partial<F>
  /**
   * The URL's query when the view is created (`?status=blocked&page=2`), so the first state is the URL's, not the
   * default: a server render, the prefetch and the first client render then ask for the same page.
   */
  search?: string
}

export type Selection =
  | { kind: typeof SelectionKind.ids; ids: readonly string[] }
  | { kind: typeof SelectionKind.query; except: readonly string[] }

export type ViewSnapshot<F> = {
  state: ViewState<F>
  selection: Selection
  views: readonly SavedView<F>[]
}

export type View<T, F, Id = unknown> = {
  readonly resource: Resource<T, Id, F>
  readonly options: ViewOptions<F>
  readonly scopes: readonly ViewScope<F>[]
  readonly presets: readonly ViewPreset<F>[]
  readonly selectionMode: SelectionMode
  readonly local: boolean
  /** The same object until something changes. */
  getSnapshot(): ViewSnapshot<F>
  getState(): ViewState<F>
  subscribe(listener: () => void): () => void
  /** Changes the state; a new filter, search, sort, size or scope goes back to page 1 and clears a query selection. */
  setState(patch: Partial<ViewState<F>>): void
  setFilter(key: string, value: unknown): void
  clearFilters(): void
  setSearch(text: string): void
  setSort(sort: readonly SortSpec[]): void
  setPage(page: number): void
  setSize(size: number): void
  setScope(id: string | undefined): void
  setColumns(columns: readonly string[] | undefined): void
  filter(): Partial<F>
  query(): Query<Partial<F>>
  checkFilter(key: string): Allowed
  checkPage(page: number, pageCount?: number): Allowed
  readonly selection: {
    get(): Selection
    select(ids: readonly string[]): void
    toggle(id: string, selected?: boolean): void
    selectAllMatching(): void
    clear(): void
    count(total?: number): number | undefined
    has(id: string): boolean
    target(): Target<string, Partial<F>>
    actionTarget(rows: readonly T[]): ActionTarget<T>
  }
  readonly views: {
    list(): readonly SavedView<F>[]
    /** Reads the store; when the state is still the initial one, applies the default view. */
    load(context: CallContext): Promise<readonly SavedView<F>[]>
    /** Saves the current state as a new view and applies it. */
    save(label: string, context: CallContext, extra?: Pick<SavedView<F>, "shared" | "isDefault">): Promise<SavedView<F>>
    apply(id: string): Allowed
    /** The applied view's id, saved view or preset. */
    current(): string | undefined
    /** Whether the state moved away from the applied view: another filter, search, sort, scope or columns. */
    modified(): boolean
    /** A saved view (not a preset) by id, or why there's none to change. */
    checkSaved(id: string): Allowed
    /** Writes the current state into a saved view. */
    update(id: string, context: CallContext): Promise<SavedView<F>>
    rename(id: string, label: string, context: CallContext): Promise<SavedView<F>>
    /** Makes a saved view the one applied on load, or none with `undefined`; only one is the default. */
    setDefault(id: string | undefined, context: CallContext): Promise<void>
    defaultView(): SavedView<F> | undefined
    remove(id: string, context: CallContext): Promise<void>
  }
  /** Follows and writes the URL. Returns the cleanup; call it from an effect. */
  attach(router: RouterAdapter): () => void
}
