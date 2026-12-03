import { assumeType } from "./assume.ts"
import { ActionTargetKind, FilterKind, SelectionKind, SelectionMode, SortDirection, TargetKind } from "./constants.ts"
import type { SortSpec } from "./contracts.ts"
import { isBoolean, isNumber, isOneOf, isRecord, isString, valuesOf } from "./guards.ts"
import { isActive } from "./memory-query.ts"
import { localViews } from "./preferences.ts"
import { refuse } from "./refusal.ts"
import type { Resource } from "./resource.ts"
import { joinPath } from "./router.ts"
import type { View, ViewOptions, ViewSnapshot, ViewState } from "./view-types.ts"

export type * from "./view-types.ts"

function same(a: unknown, b: unknown) {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

function compact<F>(filter: Partial<F>): Partial<F> {
  const entries = Object.entries(filter).filter(([, value]) => isActive(value))
  // Workaround: dropping unset keys from a `Partial<F>` leaves a `Partial<F>`, which `Object.fromEntries` can't type.
  return assumeType<Partial<F>>(Object.fromEntries(entries))
}

const sortDirections = valuesOf(SortDirection)

function encodeSort(sort: readonly SortSpec[]) {
  return sort.map((spec) => `${spec.field}.${spec.direction}`).join(",")
}

function decodeSort(raw: string | null): SortSpec[] | undefined {
  if (raw === null) return undefined
  return raw
    .split(",")
    .map((part) => {
      const at = part.lastIndexOf(".")
      const direction = part.slice(at + 1)
      return at > 0 && isOneOf(sortDirections, direction) ? { field: part.slice(0, at), direction } : undefined
    })
    .filter((spec): spec is SortSpec => spec !== undefined)
}

function encodeValue(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((entry) => (isString(entry) ? entry : JSON.stringify(entry)))
  if (isString(value)) return [value]
  if (isNumber(value) || isBoolean(value)) return [String(value)]
  return [JSON.stringify(value)]
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

/**
 * The state of a resource's list outside React: filter, search, sort, page, columns, scopes, saved views and the
 * selection, across pages and "all that match". The URL follows it through the app's `RouterAdapter`.
 */
export function defineView<T, Id, F>(
  resource: Resource<T, Id, F>,
  options: ViewOptions<NoInfer<F>> = {},
): View<T, F, Id> {
  const prefix = options.urlPrefix ?? ""
  const scopes = options.scopes ?? []
  const presets = options.presets ?? []
  const selectionMode = options.selection ?? SelectionMode.multiple
  const store = options.store ?? localViews<F>()
  const preferences = options.preferences
  const defaultFilter = (): Partial<F> => {
    const entries = resource
      .filters()
      .flatMap((definition) => (definition.default === undefined ? [] : [[definition.key, definition.default]]))
    // Workaround: the declared defaults are values of `F`'s keys.
    return assumeType<Partial<F>>(Object.fromEntries(entries))
  }
  const initial: ViewState<F> = {
    filter: defaultFilter(),
    search: "",
    sort: resource.defaultSort,
    page: 1,
    size: options.size ?? 25,
    scope: scopes[0]?.id,
  }
  let snapshot: ViewSnapshot<F> = { state: initial, selection: { kind: SelectionKind.ids, ids: [] }, views: [] }
  const listeners = new Set<() => void>()
  const emit = () => {
    for (const listener of listeners) listener()
  }
  const write = (next: Partial<ViewSnapshot<F>>) => {
    snapshot = { ...snapshot, ...next }
    emit()
  }

  function setState(patch: Partial<ViewState<F>>) {
    const current = snapshot.state
    const next: ViewState<F> = { ...current, ...patch }
    if (patch.filter !== undefined) next.filter = compact(patch.filter)
    const narrowed =
      (patch.filter !== undefined && !same(patch.filter, current.filter)) ||
      (patch.search !== undefined && patch.search !== current.search) ||
      (patch.scope !== undefined && patch.scope !== current.scope)
    const resets =
      narrowed ||
      (patch.sort !== undefined && !same(patch.sort, current.sort)) ||
      (patch.size !== undefined && patch.size !== current.size)
    if (resets && patch.page === undefined) next.page = 1
    if (patch.view === undefined && (resets || patch.columns !== undefined)) next.view = undefined
    if (same(next, current)) return
    const selection =
      narrowed && snapshot.selection.kind === SelectionKind.query
        ? { kind: SelectionKind.ids, ids: [] }
        : snapshot.selection
    write({ state: next, selection })
  }

  const filterKeys = () => new Set(resource.filters().map((definition) => definition.key))

  function scopeFilter(): Partial<F> {
    return scopes.find((scope) => scope.id === snapshot.state.scope)?.filter ?? {}
  }

  function filter(): Partial<F> {
    return compact({ ...options.baseFilter, ...scopeFilter(), ...snapshot.state.filter })
  }

  function toParams(state: ViewState<F>, current: URLSearchParams) {
    const params = new URLSearchParams()
    const owned = (name: string) => name.startsWith(prefix) && ownedNames.has(name.slice(prefix.length))
    for (const [name, value] of current) if (!owned(name)) params.append(name, value)
    if (state.search !== "") params.set(`${prefix}q`, state.search)
    if (!same(state.sort, resource.defaultSort) && state.sort.length > 0)
      params.set(`${prefix}sort`, encodeSort(state.sort))
    if (state.page !== 1) params.set(`${prefix}page`, String(state.page))
    if (state.size !== initial.size) params.set(`${prefix}size`, String(state.size))
    if (state.scope !== undefined && state.scope !== initial.scope) params.set(`${prefix}scope`, state.scope)
    if (state.view !== undefined) params.set(`${prefix}view`, state.view)
    if (state.columns) params.set(`${prefix}cols`, state.columns.join(","))
    for (const [key, value] of Object.entries(state.filter)) {
      if (!isActive(value) || same(value, defaultOf(key))) continue
      for (const entry of encodeValue(value)) params.append(`${prefix}${key}`, entry)
    }
    return params
  }

  function defaultOf(key: string): unknown {
    const defaults: unknown = initial.filter
    return isRecord(defaults) ? defaults[key] : undefined
  }

  const ownedNames = new Set(["q", "sort", "page", "size", "scope", "view", "cols", ...filterKeys()])

  function fromParams(params: URLSearchParams): ViewState<F> {
    const read = (name: string) => params.get(`${prefix}${name}`)
    const filterEntries: [string, unknown][] = []
    for (const definition of resource.filters()) {
      const values = params.getAll(`${prefix}${definition.key}`)
      const first = values[0]
      if (first === undefined) {
        if (definition.default !== undefined) filterEntries.push([definition.key, definition.default])
        continue
      }
      if (definition.kind === FilterKind.multiSelect) filterEntries.push([definition.key, values])
      else if (definition.kind === FilterKind.boolean) filterEntries.push([definition.key, first === "true"])
      else if (definition.kind === FilterKind.dateRange || definition.kind === FilterKind.numberRange)
        filterEntries.push([definition.key, parseJson(first)])
      else filterEntries.push([definition.key, first])
    }
    const page = Number(read("page") ?? "1")
    const size = Number(read("size") ?? String(initial.size))
    const scope = read("scope")
    const columns = read("cols")
    return {
      // Workaround: the URL's values are read by each declared filter's kind, so they are values of `F`'s keys.
      filter: assumeType<Partial<F>>(Object.fromEntries(filterEntries)),
      search: read("q") ?? "",
      sort: decodeSort(read("sort")) ?? resource.defaultSort,
      page: Number.isInteger(page) && page > 0 ? page : 1,
      size: Number.isInteger(size) && size > 0 ? size : initial.size,
      scope: scope !== null && scopes.some((entry) => entry.id === scope) ? scope : initial.scope,
      view: read("view") ?? undefined,
      columns: columns === null ? snapshot.state.columns : columns.split(",").filter(Boolean),
    }
  }

  const selection: View<T, F, Id>["selection"] = {
    get: () => snapshot.selection,
    select(ids) {
      const chosen = selectionMode === SelectionMode.single ? ids.slice(-1) : [...new Set(ids)]
      write({ selection: { kind: SelectionKind.ids, ids: chosen } })
    },
    toggle(id, selected) {
      const current = snapshot.selection
      if (current.kind === SelectionKind.query) {
        const except = new Set(current.except)
        if (selected ?? except.has(id)) except.delete(id)
        else except.add(id)
        write({ selection: { kind: SelectionKind.query, except: [...except] } })
        return
      }
      const ids = new Set(selectionMode === SelectionMode.single ? [] : current.ids)
      const on = selected ?? !current.ids.includes(id)
      if (on) ids.add(id)
      else ids.delete(id)
      write({ selection: { kind: SelectionKind.ids, ids: [...ids] } })
    },
    selectAllMatching() {
      write({ selection: { kind: SelectionKind.query, except: [] } })
    },
    clear() {
      write({ selection: { kind: SelectionKind.ids, ids: [] } })
    },
    count(total) {
      const current = snapshot.selection
      if (current.kind === SelectionKind.ids) return current.ids.length
      return total === undefined ? undefined : Math.max(0, total - current.except.length)
    },
    has(id) {
      const current = snapshot.selection
      return current.kind === SelectionKind.ids ? current.ids.includes(id) : !current.except.includes(id)
    },
    target() {
      const current = snapshot.selection
      if (current.kind === SelectionKind.ids) return { kind: TargetKind.ids, ids: current.ids }
      const search = snapshot.state.search
      return { kind: TargetKind.query, filter: filter(), ...(search === "" ? {} : { search }), except: current.except }
    },
    actionTarget(rows) {
      const current = snapshot.selection
      if (current.kind === SelectionKind.query) {
        const search = snapshot.state.search
        return {
          kind: ActionTargetKind.query,
          filter: filter(),
          ...(search === "" ? {} : { search }),
          except: current.except,
        }
      }
      const wanted = new Set(current.ids)
      return { kind: ActionTargetKind.rows, rows: rows.filter((row) => wanted.has(resource.idKey(resource.idOf(row)))) }
    },
  }

  const views: View<T, F, Id>["views"] = {
    list: () => snapshot.views,
    async load(context) {
      const loaded = await store.list(resource.key, context)
      write({ views: loaded })
      return loaded
    },
    async save(label, context, extra = {}) {
      const { filter: own, sort, columns, scope, search } = snapshot.state
      const saved = await store.save(
        {
          id: `${resource.key}-${Date.now().toString(36)}`,
          label,
          resource: resource.key,
          state: {
            filter: own,
            sort,
            search,
            ...(columns ? { columns } : {}),
            ...(scope === undefined ? {} : { scope }),
          },
          ...extra,
        },
        context,
      )
      write({ views: [...snapshot.views.filter((view) => view.id !== saved.id), saved] })
      setState({ view: saved.id })
      return saved
    },
    apply(id) {
      const found = snapshot.views.find((view) => view.id === id) ?? presets.find((preset) => preset.id === id)
      if (!found) return refuse(`no view named "${id}"`)
      setState({ ...initial, ...found.state, filter: found.state.filter ?? {}, page: 1, view: id })
      return true
    },
    async remove(id, context) {
      await store.remove(id, context)
      write({ views: snapshot.views.filter((view) => view.id !== id) })
      if (snapshot.state.view === id) setState({ view: undefined })
    },
  }

  return {
    resource,
    options,
    scopes,
    presets,
    selectionMode,
    local: options.store === undefined,
    getSnapshot: () => snapshot,
    getState: () => snapshot.state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setState,
    setFilter(key, value) {
      setState({ filter: { ...snapshot.state.filter, [key]: value } })
    },
    clearFilters() {
      setState({ filter: {} })
    },
    setSearch: (search) => setState({ search }),
    setSort: (sort) => setState({ sort }),
    setPage: (page) => setState({ page }),
    setSize: (size) => setState({ size }),
    setScope: (scope) => setState({ scope }),
    setColumns(columns) {
      setState({ columns })
      void preferences?.set(`columns:${resource.key}`, columns ?? null)
    },
    filter,
    query() {
      const { search, sort, size, page } = snapshot.state
      return { filter: filter(), search: search === "" ? undefined : search, sort, size, position: { page } }
    },
    checkFilter(key) {
      return filterKeys().has(key) ? true : refuse(`no filter named "${key}"`)
    },
    checkPage(page, pageCount) {
      if (!Number.isInteger(page) || page < 1) return refuse("pages start at 1")
      if (pageCount !== undefined && page > pageCount)
        return refuse(pageCount === 1 ? "there is 1 page" : `there are ${String(pageCount)} pages`)
      return true
    },
    selection,
    views,
    attach(router) {
      const cleanups: (() => void)[] = []
      if (preferences && snapshot.state.columns === undefined) {
        void Promise.resolve(preferences.get(`columns:${resource.key}`)).then((stored) => {
          if (Array.isArray(stored) && stored.every(isString) && snapshot.state.columns === undefined)
            setState({ columns: stored })
        })
      }
      if (options.url === false) return () => {}
      const location = () => router.location()
      const readUrl = () => {
        const next = fromParams(new URLSearchParams(location().search))
        if (!same(next, snapshot.state)) setState(next)
      }
      readUrl()
      let writing = false
      cleanups.push(
        router.subscribe(() => {
          if (!writing) readUrl()
        }),
      )
      const writeUrl = () => {
        const current = location()
        const params = toParams(snapshot.state, new URLSearchParams(current.search))
        const search = params.toString()
        const next = search === "" ? "" : `?${search}`
        if (next === current.search) return
        writing = true
        router.navigate(joinPath({ pathname: current.pathname, search: next }), { replace: true })
        writing = false
      }
      listeners.add(writeUrl)
      cleanups.push(() => {
        listeners.delete(writeUrl)
      })
      return () => {
        for (const cleanup of cleanups) cleanup()
      }
    },
  }
}
