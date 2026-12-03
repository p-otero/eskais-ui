import type { ActionTarget } from "./action.ts"
import type { SelectionKind, SelectionMode } from "./constants.ts"
import type { CallContext, Query, SortSpec, Target } from "./contracts.ts"
import type { PreferencesStore, SavedView, ViewStore } from "./preferences.ts"
import type { Allowed } from "./refusal.ts"
import type { Resource } from "./resource.ts"
import type { RouterAdapter } from "./router.ts"

/** What a list shows: filter, search, sort, page, size, visible columns and the chosen scope. */
export type ViewState<F> = {
  filter: Partial<F>
  search: string
  sort: readonly SortSpec[]
  page: number
  size: number
  /** Visible columns, in order; every column that isn't hidden by default when unset. */
  columns?: readonly string[] | undefined
  /** The chosen scope's id. */
  scope?: string | undefined
  /** The saved view or preset applied, until the state moves away from it. */
  view?: string | undefined
}

export type ViewScope<F> = { id: string; label: string; filter: Partial<F>; count?: boolean }

export type ViewPreset<F> = { id: string; label: string; state: Partial<ViewState<F>> }

export type ViewOptions<F> = {
  /** Keeps the state in the URL through the `RouterAdapter`. Default true. */
  url?: boolean
  /** Prefixes the URL params, for two lists on one page. */
  urlPrefix?: string
  /** Tabs: each a fixed filter, with a count when `count` is set. */
  scopes?: readonly ViewScope<F>[]
  /** Views fixed in code. */
  presets?: readonly ViewPreset<F>[]
  /** Where saved views live. Default: this browser (`localViews`), marked "only in this browser". */
  store?: ViewStore<F>
  /** Where the visible columns are remembered. Default: this browser. */
  preferences?: PreferencesStore
  /** Rows per page. Default 25. */
  size?: number
  selection?: SelectionMode
  /** A filter that always applies and never shows, like a tenant. */
  baseFilter?: Partial<F>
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
  /** True when saved views stay in this browser only. */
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
  /** The filter the service gets: base filter, scope and the person's filter. */
  filter(): Partial<F>
  query(): Query<Partial<F>>
  /** Whether `filter(key)` names one of the resource's filters. */
  checkFilter(key: string): Allowed
  /** Whether a page is in range, given the page count when known. */
  checkPage(page: number, pageCount?: number): Allowed
  readonly selection: {
    get(): Selection
    select(ids: readonly string[]): void
    toggle(id: string, selected?: boolean): void
    selectAllMatching(): void
    clear(): void
    /** How many rows are selected, given the total that matches. */
    count(total?: number): number | undefined
    has(id: string): boolean
    /** The selection as a bulk operation's target. */
    target(): Target<string, Partial<F>>
    /** The selection as an action's target, with the selected rows on the page. */
    actionTarget(rows: readonly T[]): ActionTarget<T>
  }
  readonly views: {
    list(): readonly SavedView<F>[]
    load(context: CallContext): Promise<readonly SavedView<F>[]>
    save(label: string, context: CallContext, extra?: Pick<SavedView<F>, "shared" | "isDefault">): Promise<SavedView<F>>
    apply(id: string): Allowed
    remove(id: string, context: CallContext): Promise<void>
  }
  /** Follows and writes the URL. Returns the cleanup; call it from an effect. */
  attach(router: RouterAdapter): () => void
}
