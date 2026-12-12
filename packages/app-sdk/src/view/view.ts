import { assumeType } from "../core/assume.ts"
import { ActionTargetKind, Operation, SelectionKind, SelectionMode, TargetKind } from "../core/constants.ts"
import { callWith, isRouterAdapter, type AttachContext, type RunOptions } from "../core/contracts.ts"
import { isString } from "../core/guards.ts"
import { localViews, type SavedView } from "./saved-views.ts"
import { compact, same } from "./view-url.ts"
import { viewParams } from "./view-params.ts"
import {
  firstRefusal,
  RefusalSubject,
  refuse,
  refusedError,
  refuseUnknown,
  unavailableError,
  type Allowed,
} from "../core/refusal.ts"
import { packageText } from "../i18n/app-locale.ts"
import type { Session } from "../session/session.ts"
import { defineViewSharing, type ViewAudienceEntry } from "./view-sharing.ts"
import type { Resource } from "../resource/resource.ts"
import { joinPath, type RouterAdapter } from "../navigation/router.ts"
import type { SaveViewOptions, View, ViewOptions, ViewSnapshot, ViewState, ViewUrlOptions } from "./view-types.ts"

export type * from "./view-types.ts"

function checkPage(page: number, pageCount?: number): Allowed {
  if (!Number.isInteger(page) || page < 1) return refuse(packageText("refusals.firstPage"))
  if (pageCount !== undefined && page > pageCount)
    return refuse(packageText("refusals.pageCount", { count: pageCount }))
  return true
}

function demand(action: string, allowed: Allowed) {
  if (allowed !== true) throw refusedError(action, allowed.reason)
}

export function defineView<T, Id, F>(
  resource: Resource<T, Id, F>,
  options: ViewOptions<NoInfer<F>> = {},
): View<T, F, Id> {
  const prefix = options.urlPrefix ?? ""
  const scopes = options.scopes ?? []
  const presets = options.presets ?? []
  const selectionMode = options.selection ?? SelectionMode.multiple
  const store = options.store ?? localViews<F>()
  const sharing = options.sharing ?? defineViewSharing()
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

  function checkFilter(key: string): Allowed {
    return filterKeys().has(key) ? true : refuseUnknown(RefusalSubject.filter, key)
  }

  function checkScope(id: string | undefined): Allowed {
    return id === undefined || scopes.some((scope) => scope.id === id) ? true : refuseUnknown(RefusalSubject.scope, id)
  }

  function scopeFilter(): Partial<F> {
    return scopes.find((scope) => scope.id === snapshot.state.scope)?.filter ?? {}
  }

  function filter(): Partial<F> {
    return compact({ ...options.baseFilter, ...scopeFilter(), ...snapshot.state.filter })
  }

  const { toParams, fromParams: readParams } = viewParams(resource, { codec: options.codec, prefix, initial, scopes })
  const fromParams = (params: URLSearchParams) => readParams(params, snapshot.state.columns)

  if (options.search !== undefined && options.url !== false)
    snapshot = { ...snapshot, state: fromParams(new URLSearchParams(options.search)) }

  function url(state: Partial<ViewState<F>> = {}, given: ViewUrlOptions = {}) {
    const allowed = firstRefusal(
      ...Object.keys(state.filter ?? {}).map(checkFilter),
      checkScope(state.scope),
      checkPage(state.page ?? 1),
    )
    if (allowed !== true) throw unavailableError("url", allowed.reason)
    const target: ViewState<F> = { ...initial, ...state, filter: compact(state.filter ?? initial.filter) }
    const search = toParams(target, new URLSearchParams(given.search)).toString()
    const to = joinPath({ pathname: given.path ?? resource.paths.list(), search: search === "" ? "" : `?${search}` })
    return given.router ? given.router.href(to) : to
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

  const storeView = async (next: SavedView<F>, run: RunOptions) => {
    const saved = await callWith(run, Operation.mutation, (context) => store.save(next, context))
    write({ views: snapshot.views.map((view) => (view.id === saved.id ? saved : view)) })
    return saved
  }

  const savedView = (id: string, action: string) => {
    const found = snapshot.views.find((view) => view.id === id)
    if (!found) throw unavailableError(action, refuseUnknown(RefusalSubject.view, id).reason)
    return found
  }

  const lookup = (id: string): Allowed | SavedView<F> =>
    snapshot.views.find((view) => view.id === id) ?? refuse(packageText("viewSharing.noView", { id }))
  const isFound = (found: Allowed | SavedView<F>): found is SavedView<F> => found !== true && !("allowed" in found)

  function checkShare(id: string, audience: readonly ViewAudienceEntry[], session: Session | undefined): Allowed {
    const found = lookup(id)
    if (!isFound(found)) return found
    if (found.local === true && audience.length > 0) return refuse(packageText("viewSharing.localOnly"))
    return sharing.checkShare(found, audience, { session })
  }

  function checkEdit(id: string, session: Session | undefined): Allowed {
    const found = lookup(id)
    return isFound(found) ? sharing.checkEdit(found, { session }) : found
  }

  const views: View<T, F, Id>["views"] = {
    list: () => snapshot.views,
    async load(run = {}) {
      const loaded = await callWith(run, Operation.query, (context) => store.list(resource.key, context))
      write({ views: loaded })
      const chosen = loaded.find((view) => view.isDefault === true)
      if (chosen && snapshot.state.view === undefined && !differs(snapshot.state, initial)) views.apply(chosen.id)
      return loaded
    },
    async save(label: string, given: SaveViewOptions = {}, legacyExtra: SaveViewOptions = {}) {
      const { shared, isDefault, ...run } = { ...given, ...legacyExtra }
      const owner = options.sharing ? sharing.owner(run) : undefined
      const next: SavedView<F> = {
        id: `${resource.key}-${Date.now().toString(36)}${(saves++).toString(36)}`,
        label,
        resource: resource.key,
        state: savedState(),
        ...(owner === undefined ? {} : { owner }),
        ...(shared === undefined ? {} : { shared }),
        ...(isDefault === undefined ? {} : { isDefault }),
      }
      const saved = await callWith(run, Operation.mutation, (context) => store.save(next, context))
      write({ views: [...snapshot.views.filter((view) => view.id !== saved.id), saved] })
      setState({ view: saved.id })
      return saved
    },
    apply(id) {
      const found = findView(id)
      if (!found) return refuseUnknown(RefusalSubject.view, id)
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
      if (presets.some((preset) => preset.id === id)) return refuse(packageText("refusals.presetView", { name: id }))
      return refuseUnknown(RefusalSubject.view, id)
    },
    async update(id, run = {}) {
      savedView(id, "update")
      demand("update", checkEdit(id, run.session))
      const saved = await storeView({ ...savedView(id, "update"), state: savedState() }, run)
      setState({ view: saved.id })
      return saved
    },
    async rename(id, label, run = {}) {
      const found = savedView(id, "rename")
      demand("rename", checkEdit(id, run.session))
      return storeView({ ...found, label }, run)
    },
    async setDefault(id, run = {}) {
      if (id !== undefined) {
        savedView(id, "setDefault")
        demand("setDefault", checkEdit(id, run.session))
      }
      const changed = snapshot.views.filter(
        (view) =>
          (view.isDefault === true) !== (view.id === id) && sharing.checkEdit(view, { session: run.session }) === true,
      )
      for (const view of changed) {
        // oxlint-disable-next-line no-await-in-loop -- a store may keep one file per resource, so writes go one by one
        await storeView({ ...view, isDefault: view.id === id }, run)
      }
    },
    defaultView: () => snapshot.views.find((view) => view.isDefault === true),
    audiences: (context = {}) => sharing.audiences(context),
    checkShare: (id, audience, context = {}) => checkShare(id, audience, context.session),
    checkEdit: (id, context = {}) => checkEdit(id, context.session),
    checkRemove: (id, context = {}) => checkEdit(id, context.session),
    async share(id, audience, run = {}) {
      const found = savedView(id, "share")
      demand("share", checkShare(id, audience, run.session))
      const { shared: _shared, audience: _audience, ...rest } = found
      return storeView({ ...rest, audience: [...audience] }, run)
    },
    async remove(id, run = {}) {
      if (snapshot.views.some((view) => view.id === id)) demand("remove", checkEdit(id, run.session))
      await callWith(run, Operation.mutation, (context) => store.remove(id, context))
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
      const allowed = checkFilter(key)
      if (allowed === true) setState({ filter: { ...snapshot.state.filter, [key]: value } })
      return allowed
    },
    clearFilters() {
      setState({ filter: {} })
    },
    setSearch: (search) => setState({ search }),
    setSort: (sort) => setState({ sort }),
    setPage(page) {
      const allowed = checkPage(page)
      if (allowed === true) setState({ page })
      return allowed
    },
    setSize: (size) => setState({ size }),
    setScope(scope) {
      const allowed = checkScope(scope)
      if (allowed === true) setState({ scope })
      return allowed
    },
    setColumns(columns) {
      setState({ columns })
      void preferences?.set(`columns:${resource.key}`, columns ?? null)
    },
    filter,
    query() {
      const { search, sort, size, page } = snapshot.state
      return { filter: filter(), search: search === "" ? undefined : search, sort, size, position: { page } }
    },
    checkFilter,
    url,
    checkPage,
    checkScope,
    selection,
    views,
    attach(given: AttachContext | RouterAdapter = {}) {
      const router = isRouterAdapter(given) ? given : given.router
      const cleanups: (() => void)[] = []
      if (preferences && snapshot.state.columns === undefined) {
        void Promise.resolve(preferences.get(`columns:${resource.key}`)).then((stored) => {
          if (Array.isArray(stored) && stored.every(isString) && snapshot.state.columns === undefined)
            setState({ columns: stored })
        })
      }
      if (options.url === false || !router) return () => {}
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
