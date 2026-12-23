import type { SelectedQuery } from "../action/action-on.ts"
import type { QueryCodec } from "../codec/query-codec.ts"
import type { ListHistory, SelectionKind, SelectionMode } from "../core/constants.ts"
import type { AttachContext, CheckContext, Query, RunOptions, SortSpec, Target } from "../core/contracts.ts"
import type { PreferencesStore } from "../preferences/stores.ts"
import type { SavedView, ViewStore } from "./saved-views.ts"
import type { ViewAudienceEntry, ViewSharing } from "./view-sharing.ts"
import type { Decision } from "../core/decision.ts"
import type { Resource } from "../resource/resource.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import type { Text } from "../i18n/locale.ts"

export type ViewState<F> = {
  filter: Partial<F>
  search: string
  sort: readonly SortSpec[]
  page: number
  size: number
  /** In order. Unset: every column that isn't hidden by default. */
  columns?: readonly string[] | undefined
  scope?: string | undefined
  /** Stays when the state moves away from it; `views.modified()` tells. */
  view?: string | undefined
}

export type ViewScope<F> = { id: string; label: Text; filter: Partial<F>; count?: boolean }

export type ViewPreset<F> = { id: string; label: Text; state: Partial<ViewState<F>> }

export type ViewOptions<F> = {
  /** Through the `RouterAdapter`. Default true. */
  url?: boolean
  urlPrefix?: string
  /** Over the resource's `history`: `ListHistory.push` (default) lets Back undo a page, a filter or a sort. */
  history?: ListHistory
  /**
   * How search, sort, page, size and filters read in the URL (`defineQueryCodec`): names, values, sort syntax and the
   * first page's number. Default `QueryPreset.app`. A server render must use the same one.
   */
  codec?: QueryCodec<F>
  scopes?: readonly ViewScope<F>[]
  presets?: readonly ViewPreset<F>[]
  /** Default `localViews`, in this browser. */
  store?: ViewStore<F>
  /**
   * Who changes, deletes and shares a saved view (`defineViewSharing`). Given, a new view keeps the session's user as
   * its `owner`. Default `defineViewSharing()`: a view without an owner is everyone's own.
   */
  sharing?: ViewSharing
  preferences?: PreferencesStore
  /** Default 25. */
  size?: number
  selection?: SelectionMode
  /** Always applies and never shows. */
  baseFilter?: Partial<F>
  /**
   * The URL's query at creation (`?status=blocked&page=2`), so a server render, the prefetch and the first client
   * render ask for the same page.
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

/** Where `View.url` points: the list's path by default, through the router's `href` for a hash router's `#/orders?…`. */
export type ViewUrlOptions = {
  /** Default `resource.paths.list()`. */
  path?: string | undefined
  /** Other params to keep, as the URL has them now: `?tab=x`. */
  search?: string | undefined
  router?: RouterAdapter | undefined
}

/** A saved view's run, with whether it's shared and the default. */
export type SaveViewOptions = RunOptions & { shared?: boolean | undefined; isDefault?: boolean | undefined }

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
  /** The state it starts in: its filters' defaults, the resource's sort, `size`, page 1 and the first scope. */
  initialState(): ViewState<F>
  subscribe(listener: () => void): () => void
  /** A new filter, search, sort, size or scope goes back to page 1 and clears a query selection. */
  setState(patch: Partial<ViewState<F>>): void
  /** Sets one filter when `checkFilter` allows its key; otherwise keeps the state and returns the refusal. */
  setFilter(key: string, value: unknown): Decision
  clearFilters(): void
  setSearch(text: string): void
  setSort(sort: readonly SortSpec[]): void
  /** Goes to the page when `checkPage` allows it; otherwise keeps the state and returns the refusal. */
  setPage(page: number): Decision
  setSize(size: number): void
  /** Switches to a scope when `checkScope` allows it (`undefined` leaves every scope); otherwise returns the refusal. */
  setScope(id: string | undefined): Decision
  setColumns(columns: readonly string[] | undefined): void
  filter(): Partial<F>
  query(): Query<Partial<F>>
  checkFilter(key: string): Decision
  /**
   * The address of the list in `state`, over the initial state rather than the current one: the path and the query the
   * view writes to the URL, with the same codec and prefix, so opening it shows that filter, sort and page. An unknown
   * filter or scope, or a page below 1, throws the tagged refusal.
   */
  url(state?: Partial<ViewState<F>>, options?: ViewUrlOptions): string
  checkPage(page: number, pageCount?: number): Decision
  checkScope(id: string | undefined): Decision
  readonly selection: {
    get(): Selection
    select(ids: readonly string[]): void
    toggle(id: string, selected?: boolean): void
    selectAllMatching(): void
    clear(): void
    count(total?: number): number | undefined
    has(id: string): boolean
    target(): Target<string, Partial<F>>
    /**
     * What an action acts on: the selected rows among `rows`, or, with every match selected, the list's query and its
     * count out of `total`.
     */
    on(rows: readonly T[], total?: number): readonly T[] | SelectedQuery
  }
  readonly views: {
    list(): readonly SavedView<F>[]
    /** Applies the default view when the state is still the initial one. */
    load(options?: RunOptions): Promise<readonly SavedView<F>[]>
    /** Applies the new view. */
    save(label: string, options?: SaveViewOptions): Promise<SavedView<F>>
    apply(id: string): Decision
    current(): string | undefined
    /** Another filter, search, sort, scope or columns than the applied view's. */
    modified(): boolean
    /**
     * Whether there's something to save: the filter, search, sort or columns moved away from the applied view, or from
     * the list's own with none applied. The tab (scope) alone doesn't count.
     */
    unsaved(): boolean
    /** Refuses a preset or an unknown id. */
    checkSaved(id: string): Decision
    /** An unknown id rejects with the tagged refusal, as `rename`, `setDefault` and `remove` do. */
    update(id: string, options?: RunOptions): Promise<SavedView<F>>
    rename(id: string, label: string, options?: RunOptions): Promise<SavedView<F>>
    /** `undefined` clears it; only one view is the default. */
    setDefault(id: string | undefined, options?: RunOptions): Promise<void>
    defaultView(): SavedView<F> | undefined
    /** An unknown id, or one `checkRemove` refuses, rejects with the tagged refusal. */
    remove(id: string, options?: RunOptions): Promise<void>
    /** The groups the session may share with, for a share menu. */
    audiences(context?: CheckContext): readonly ViewAudienceEntry[]
    /** Refuses an unknown id, a view kept only in this browser, and what the `sharing` rules refuse. */
    checkShare(id: string, audience: readonly ViewAudienceEntry[], context?: CheckContext): Decision
    /** Its owner, or a session the `sharing` rules' `canManage` allows; refuses an unknown id. */
    checkEdit(id: string, context?: CheckContext): Decision
    checkRemove(id: string, context?: CheckContext): Decision
    /** Replaces the view's audience; an empty one keeps it to its owner. A refusal rejects with the tagged error. */
    share(id: string, audience: readonly ViewAudienceEntry[], options?: RunOptions): Promise<SavedView<F>>
  }
  /**
   * Loads the stored columns and, with a `router`, keeps the state in the URL. Returns the detach; call it from an
   * effect.
   */
  attach(context?: AttachContext): () => void
}
