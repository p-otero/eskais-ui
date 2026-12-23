import * as tanstackQuery from "@tanstack/query-core"
import { QueryClient } from "@tanstack/query-core"

import type { Action } from "../action/action.ts"
import type { BulkResult } from "../action/bulk.ts"
import type { AnyApp } from "../app/define-app.ts"
import type { AppAgent } from "../app/app-actor-types.ts"
import type { Board } from "../board/board.ts"
import { createControllerScope, type Controller, type ControllerScope } from "../controller/controller.ts"
import { pendingIn, settleScope, type PendingWork, type SettledOptions } from "../controller/settle.ts"
import { assertNoTestLeaks, observersIn, registerInScope, resetTestClients } from "../controller/test-clients.ts"
import type { DataLabels } from "../core/data-labels.ts"
import { DraftPersist } from "../core/constants.ts"
import { isFunction, isRecord } from "../core/guards.ts"
import type { DraftOptions } from "../draft/draft.ts"
import { memoryPreferences } from "../preferences/stores.ts"
import type { ResourceInputs } from "../resource/resource-types.ts"
import { appLocale } from "../i18n/app-locale.ts"
import type { Errors } from "../errors/define-errors.ts"
import type { Locale } from "../i18n/locale.ts"
import type { Dashboard } from "../metric/dashboard.ts"
import type { Search } from "../palette/search.ts"
import type { Resource } from "../resource/resource.ts"
import type { ResourceSummarized } from "../resource/resource-summary.ts"
import type { Session } from "../session/session.ts"
import type { Thread } from "../thread/thread.ts"
import { createAction, type ActionController, type ActionControllerOptions } from "./action-controller.ts"
import {
  createActionDialog,
  type ActionDialogController,
  type ActionDialogControllerOptions,
} from "./action-dialog-controller.ts"
import {
  createActionForm,
  type ActionFormController,
  type ActionFormControllerOptions,
} from "./action-form-controller.ts"
import { createBoard, type BoardController, type BoardControllerOptions } from "./board-controller.ts"
import {
  createBulkAction,
  type BulkActionController,
  type BulkActionControllerOptions,
} from "./bulk-action-controller.ts"
import {
  createResourceCount,
  type ResourceCountController,
  type ResourceCountControllerOptions,
} from "./count-controller.ts"
import { createDashboard, type DashboardController, type DashboardControllerOptions } from "./dashboard-controller.ts"
import {
  createEditConflict,
  type EditConflictController,
  type EditConflictControllerOptions,
} from "./edit-conflict-controller.ts"
import {
  createResourceFeed,
  type ResourceFeedController,
  type ResourceFeedControllerOptions,
} from "./feed-controller.ts"
import {
  createResourceHistory,
  type ResourceHistoryController,
  type ResourceHistoryControllerOptions,
} from "./history-controller.ts"
import {
  createResourceList,
  type ResourceListController,
  type ResourceListControllerOptions,
} from "./list-controller.ts"
import {
  createResourceOptions,
  type ResourceOptionsController,
  type ResourceOptionsControllerOptions,
} from "./options-controller.ts"
import { createResource, type ResourceController, type ResourceControllerOptions } from "./resource-controller.ts"
import { createSearch, type SearchController, type SearchControllerOptions } from "./search-controller.ts"
import { createDraft, type DraftController, type DraftControllerOptions } from "./draft-controller.ts"
import {
  createResourceMutations,
  type ResourceMutationsController,
  type ResourceMutationsControllerOptions,
} from "./resource-mutations.ts"
import { createThread, type ThreadController, type ThreadControllerOptions } from "./thread-controller.ts"

type ManagedKeys = keyof { client: unknown; scope: unknown }
type Managed<O> = Omit<O, ManagedKeys>

/** Who a test acts as: `app.as(user, { agent, tenant })`. */
export type AppTestActor = {
  /** The signed-in user; `null` or nothing is anonymous. */
  as?: unknown
  agent?: AppAgent | undefined
  tenant?: string | undefined
}

export type AppTestOptions = AppTestActor & {
  /** Custom `QueryClient`; by default a fresh client with `queries.retry: false`. */
  client?: QueryClient | undefined
  /**
   * The test's language. While the test lives it is also the app's, for text worded without a locale (a permission
   * rule's `msg(…)` reason), as a `DataLayer`'s is in the browser.
   */
  locale?: Locale | undefined
  errors?: Errors | undefined
  labels?: DataLabels | undefined
  /** Extra cleanup run on `reset()` (e.g. reseeding an in-memory backend), after the caches are cleared. */
  onReset?: (() => void | Promise<void>) | undefined
}

export type AppTestAsOptions = Omit<AppTestOptions, "client" | "onReset" | "as"> & {
  /**
   * Reads through this view's cache instead of a new one. Off by default: two sessions of the same user with other
   * permissions would otherwise share reads, as the cache keys reads by tenant and user only.
   */
  shareCache?: boolean | undefined
}

const defaultSettleMs = 10_000

type EnvironmentManager = { isServer: () => boolean; setIsServer: (isServer: () => boolean) => void }

function isEnvironmentManager(value: unknown): value is EnvironmentManager {
  return isRecord(value) && isFunction(value.isServer) && isFunction(value.setIsServer)
}

let browserRuns = 0
let restoreServer: (() => void) | undefined

/**
 * Workaround: TanStack Query takes Node, which has no `window`, for a server and schedules no `refetchInterval` there,
 * so a headless test runs it as the browser does while any `AppTest` lives. `environmentManager` is in TanStack Query
 * 5.90 and later; an older one keeps its own answer.
 */
function runAsBrowser(): () => void {
  const found: unknown = Reflect.get(tanstackQuery, "environmentManager")
  if (!isEnvironmentManager(found)) return () => {}
  if (browserRuns === 0) {
    const was = found.isServer()
    found.setIsServer(() => false)
    restoreServer = () => {
      found.setIsServer(() => was)
    }
  }
  browserRuns += 1
  let done = false
  return () => {
    if (done) return
    done = true
    browserRuns -= 1
    if (browserRuns === 0) restoreServer?.()
  }
}

export type AppTest = {
  readonly client: QueryClient
  readonly scope: ControllerScope
  readonly app: AnyApp
  /** `app.as(user)`: who this test acts as. */
  readonly session: Session
  /**
   * Another actor in the same test, `app.as(user, options)`, over the same backend and `scope`, with its own cache
   * unless `shareCache` is set. `reset`, `settled`, `dispose` and `assertNoLeaks` reach every actor.
   */
  as: (user: unknown, options?: AppTestAsOptions) => AppTest
  /** Registers any custom `defineController` in `scope` and returns it; its own `dispose()` takes it out again. */
  use: <C extends Controller<unknown, Record<string, unknown>>>(controller: C) => C
  list: <T, Id, F, S = undefined>(
    resource: Resource<T, Id, F> & ResourceSummarized<S>,
    options?: Managed<ResourceListControllerOptions<T, Id, F>>,
  ) => ResourceListController<T, Id, F, S>
  record: <T, Id, F>(
    resource: Resource<T, Id, F>,
    id: Id | undefined,
    options?: Managed<ResourceControllerOptions>,
  ) => ResourceController<T, Id>
  action: <T, I, R, E extends string | number = never>(
    action: Action<T, I, R, E>,
    options?: Managed<ActionControllerOptions<T>>,
  ) => ActionController<R, E>
  actionForm: <T, I, R>(
    action: Action<T, I, R>,
    options?: Managed<ActionFormControllerOptions<T, R>>,
  ) => ActionFormController<R>
  actionDialog: <T, I, R, E extends string | number = never>(
    action: Action<T, I, R, E>,
    options?: Managed<ActionDialogControllerOptions<T, R>>,
  ) => ActionDialogController<R, E>
  bulkAction: <T, I, E extends string | number = never>(
    action: Action<T, I, BulkResult<T>, E>,
    options?: Managed<BulkActionControllerOptions>,
  ) => BulkActionController<T, E>
  board: <T, Id, F>(
    board: Board<T, F, Id>,
    options?: Managed<BoardControllerOptions<T, F, Id>>,
  ) => BoardController<T, F, Id>
  dashboard: (dashboard: Dashboard, options?: Managed<DashboardControllerOptions>) => DashboardController
  editConflict: <T, Id, F>(
    resource: Resource<T, Id, F>,
    id: Id | undefined,
    options?: Managed<EditConflictControllerOptions<T>>,
  ) => EditConflictController<T>
  feed: <T, Id, F, S = undefined>(
    resource: Resource<T, Id, F> & ResourceSummarized<S>,
    options?: Managed<ResourceFeedControllerOptions<F>>,
  ) => ResourceFeedController<T, S>
  search: (search: Search, options?: Managed<SearchControllerOptions>) => SearchController
  thread: <P, Id, F>(
    thread: Thread<P, Id, F>,
    id: Id,
    options?: Managed<ThreadControllerOptions<P>>,
  ) => ThreadController<P>
  count: <T, Id, F>(
    resource: Resource<T, Id, F>,
    filter?: Partial<F>,
    options?: Managed<ResourceCountControllerOptions<F>>,
  ) => ResourceCountController
  history: <T, Id, F>(
    resource: Resource<T, Id, F>,
    id: Id,
    options?: Managed<ResourceHistoryControllerOptions<T>>,
  ) => ResourceHistoryController<T>
  options: <T, Id, F>(
    resource: Resource<T, Id, F>,
    options?: Managed<ResourceOptionsControllerOptions<T, F>>,
  ) => ResourceOptionsController<T>
  /** `useResourceMutations`' writes as tracked actions: `settled()` waits for them. */
  mutations: <T, Id, F, Create = Partial<T>, Update = Partial<T>>(
    resource: Resource<T, Id, F> & ResourceInputs<Create, Update>,
    options?: Managed<ResourceMutationsControllerOptions>,
  ) => ResourceMutationsController<T, Id, F, Create, Update>
  /**
   * `useDraft` without React. `DraftPersist.local` keeps drafts in a store of this test (Node has no `localStorage`), so
   * a second draft of the same key reads what the first stored, as a reload would.
   */
  draft: <V>(
    options: DraftOptions,
    context?: Pick<DraftControllerOptions, "session" | "router" | "autoStart">,
  ) => DraftController<V>
  /**
   * Waits until no controller in `scope` has tracked work or a request in flight, including work one starts in
   * another. Rejects with a `SettledTimeoutError` naming what is still pending after `timeoutMs` (default 10 s).
   */
  settled: (options?: SettledOptions) => Promise<void>
  /** What the controllers still wait for: controller, resource and request. */
  pending: () => readonly PendingWork[]
  /**
   * Cancels reads in flight, clears every actor's cache, runs `onReset`, resets every controller's state, reads again
   * what was on show, and waits to settle.
   */
  reset: () => Promise<void>
  /** Disposes every controller in `scope` and clears every actor's cache. */
  dispose: () => void
  /**
   * Throws if any controller remains registered, or any observer still holds a read (counted before `dispose` clears
   * the caches).
   */
  assertNoLeaks: () => void
}

type AppTestFamily = {
  readonly scope: ControllerScope
  readonly clients: QueryClient[]
  readonly onReset: (() => void | Promise<void>) | undefined
  readonly release: () => void
  readonly drafts: ReturnType<typeof memoryPreferences>
  leakedAtDispose: number
}

function actorClient(client: QueryClient): QueryClient {
  return new QueryClient({ defaultOptions: client.getDefaultOptions() })
}

type ActorDefaults = Omit<AppTestOptions, "client" | "onReset">

function buildAppTest(app: AnyApp, client: QueryClient, family: AppTestFamily, defaults: ActorDefaults): AppTest {
  const { scope } = family
  const { locale, errors, labels, agent, tenant } = defaults
  const session = app.as(defaults.as ?? null, { agent, tenant })
  const { audit } = app
  const shared = { client, scope, session, errors }
  const actionShared = { ...shared, locale, labels, audit }

  const use = <C extends Controller<unknown, Record<string, unknown>>>(controller: C): C =>
    registerInScope(scope, controller)

  const settled = (options: SettledOptions = {}): Promise<void> =>
    settleScope(scope, { timeoutMs: options.timeoutMs ?? defaultSettleMs })

  const reset = async (): Promise<void> => {
    await resetTestClients(family.clients, scope, family.onReset)
    await settled()
  }

  const dispose = (): void => {
    scope.dispose()
    family.leakedAtDispose = observersIn(family.clients)
    for (const each of family.clients) each.clear()
    family.release()
  }

  const assertNoLeaks = (): void => {
    assertNoTestLeaks("AppTest", scope, Math.max(family.leakedAtDispose, observersIn(family.clients)))
  }

  const actor = (user: unknown, { shareCache, ...overrides }: AppTestAsOptions = {}): AppTest => {
    const own = shareCache === true ? client : actorClient(client)
    if (own !== client) family.clients.push(own)
    return buildAppTest(app, own, family, { ...defaults, agent: undefined, tenant: undefined, ...overrides, as: user })
  }

  return {
    app,
    client,
    scope,
    session,
    as: actor,
    use,
    list: (resource, options) => createResourceList(resource, { ...shared, ...options }),
    record: (resource, id, options) => createResource(resource, id, { ...shared, ...options }),
    action: (action, options) => createAction(action, { ...actionShared, ...options }),
    actionForm: (action, options) => createActionForm(action, { ...actionShared, ...options }),
    actionDialog: (action, options) => createActionDialog(action, { ...actionShared, ...options }),
    bulkAction: (action, options) => createBulkAction(action, { ...actionShared, ...options }),
    board: (board, options) => createBoard(board, { ...actionShared, ...options }),
    dashboard: (dashboard, options) => createDashboard(dashboard, { ...shared, locale, ...options }),
    editConflict: (resource, id, options) => createEditConflict(resource, id, { ...shared, audit, locale, ...options }),
    feed: (resource, options) => createResourceFeed(resource, { ...shared, ...options }),
    search: (search, options) => createSearch(search, { client, scope, session, locale, ...options }),
    thread: (thread, id, options) => createThread(thread, id, { ...shared, ...options }),
    count: (resource, filter = {}, options) => createResourceCount(resource, filter, { ...shared, ...options }),
    history: (resource, id, options) => createResourceHistory(resource, id, { ...shared, ...options }),
    options: (resource, options) => createResourceOptions(resource, { ...shared, ...options }),
    mutations: (resource, options) =>
      createResourceMutations(resource, { ...shared, locale, labels, audit, ...options }),
    draft: (draftOptions, context) =>
      createDraft(
        draftOptions.persist === DraftPersist.local ? { ...draftOptions, persist: family.drafts } : draftOptions,
        {
          session,
          ...context,
          scope,
        },
      ),
    settled,
    pending: () => pendingIn(scope),
    reset,
    dispose,
    assertNoLeaks,
  }
}

/**
 * `app` under test in Node, with no DOM: one `QueryClient` and `ControllerScope`, and every headless controller
 * (`test.list`, `test.record`, `test.actionForm`, `test.board`, `test.dashboard`, …) acting as `options.as` through the
 * app's audit log. `test.as(user)` is another actor with its own cache over the same backend.
 */
export function createAppTest(app: AnyApp, options: AppTestOptions = {}): AppTest {
  const { client: given, onReset, ...defaults } = options
  const stopBrowser = runAsBrowser()
  const client = given ?? new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { locale } = defaults
  const stopLocale = locale === undefined ? undefined : appLocale.resolveWith(() => locale)
  const release = () => {
    stopBrowser()
    stopLocale?.()
  }
  const family: AppTestFamily = {
    scope: createControllerScope(),
    clients: [client],
    onReset,
    release,
    drafts: memoryPreferences(),
    leakedAtDispose: 0,
  }
  return buildAppTest(app, client, family, defaults)
}
