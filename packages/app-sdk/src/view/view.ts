import { assumeType } from "../core/assume.ts"
import { ActionTargetKind, FilterKind, SelectionKind, SelectionMode, TargetKind } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { isRecord, isString } from "../core/guards.ts"
import { isActive } from "../services/memory-query.ts"
import { localViews, type SavedView } from "./saved-views.ts"
import { compact, decodeSort, encodeSort, encodeValue, parseJson, same } from "./view-url.ts"
import { refuse } from "../core/refusal.ts"
import type { Resource } from "../resource/resource.ts"
import { joinPath } from "../navigation/router.ts"
import type { View, ViewOptions, ViewSnapshot, ViewState } from "./view-types.ts"

export type * from "./view-types.ts"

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
  let saves = 0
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

  if (options.search !== undefined && options.url !== false)
    snapshot = { ...snapshot, state: fromParams(new URLSearchParams(options.search)) }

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

  const findView = (id: string) =>
    snapshot.views.find((view) => view.id === id) ?? presets.find((preset) => preset.id === id)

  const viewState = (state: Partial<ViewState<F>>): ViewState<F> => ({
    ...initial,
    ...state,
    filter: compact(state.filter ?? {}),
    page: 1,
  })

  const differs = (state: ViewState<F>, from: ViewState<F>) =>
    !same(compact(state.filter), compact(from.filter)) ||
    state.search !== from.search ||
    !same(state.sort, from.sort) ||
    state.scope !== from.scope ||
    !same(state.columns ?? null, from.columns ?? null)

  const savedState = () => {
    const { filter: own, sort, columns, scope, search } = snapshot.state
    return {
      filter: own,
      sort,
      search,
      ...(columns ? { columns } : {}),
      ...(scope === undefined ? {} : { scope }),
    }
  }

  const storeView = async (next: SavedView<F>, context: CallContext) => {
    const saved = await store.save(next, context)
    write({ views: snapshot.views.map((view) => (view.id === saved.id ? saved : view)) })
    return saved
  }

  const savedView = (id: string) => {
    const found = snapshot.views.find((view) => view.id === id)
    if (!found) throw new Error(`No saved view named "${id}".`)
    return found
  }

  const views: View<T, F, Id>["views"] = {
    list: () => snapshot.views,
    async load(context) {
      const loaded = await store.list(resource.key, context)
      write({ views: loaded })
      const chosen = loaded.find((view) => view.isDefault === true)
      if (chosen && snapshot.state.view === undefined && !differs(snapshot.state, initial)) views.apply(chosen.id)
      return loaded
    },
    async save(label, context, extra = {}) {
      const saved = await store.save(
        {
          id: `${resource.key}-${Date.now().toString(36)}${(saves++).toString(36)}`,
          label,
          resource: resource.key,
          state: savedState(),
          ...extra,
        },
        context,
      )
      write({ views: [...snapshot.views.filter((view) => view.id !== saved.id), saved] })
      setState({ view: saved.id })
      return saved
    },
    apply(id) {
      const found = findView(id)
      if (!found) return refuse(`no view named "${id}"`)
      setState({ ...viewState(found.state), view: id })
      return true
    },
    current: () => snapshot.state.view,
    modified() {
      const id = snapshot.state.view
      const found = id === undefined ? undefined : findView(id)
      return found !== undefined && differs(snapshot.state, viewState(found.state))
    },
    checkSaved(id) {
      if (snapshot.views.some((view) => view.id === id)) return true
      if (presets.some((preset) => preset.id === id)) return refuse(`"${id}" is a preset from the code`)
      return refuse(`no view named "${id}"`)
    },
    async update(id, context) {
      const saved = await storeView({ ...savedView(id), state: savedState() }, context)
      setState({ view: saved.id })
      return saved
    },
    rename: (id, label, context) => storeView({ ...savedView(id), label }, context),
    async setDefault(id, context) {
      if (id !== undefined) savedView(id)
      const changed = snapshot.views.filter((view) => (view.isDefault === true) !== (view.id === id))
      for (const view of changed) {
        // oxlint-disable-next-line no-await-in-loop -- a store may keep one file per resource, so writes go one by one
        await storeView({ ...view, isDefault: view.id === id }, context)
      }
    },
    defaultView: () => snapshot.views.find((view) => view.isDefault === true),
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
