import { QueryClient } from "@tanstack/react-query"

import type { Action, ActionTarget, AnyAction } from "../action/action.ts"
import type { BulkResult } from "../action/bulk.ts"
import type { ApprovalSource } from "../approval/approval.ts"
import type { Audit } from "../audit/audit.ts"
import type { Board } from "../board/board.ts"
import { createControllerScope, type Controller, type ControllerScope } from "../controller/controller.ts"
import type { DataLabels } from "../core/data-labels.ts"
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
import {
  createActionPreview,
  type ActionPreviewController,
  type ActionPreviewControllerOptions,
} from "./action-preview-controller.ts"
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
import { createThread, type ThreadController, type ThreadControllerOptions } from "./thread-controller.ts"

type ManagedKeys = keyof { client: unknown; scope: unknown }
type Managed<O> = Omit<O, ManagedKeys>

export type AppTestOptions = {
  /** Custom `QueryClient`; by default a fresh client with `queries.retry: false`. */
  client?: QueryClient | undefined
  session?: Session | undefined
  locale?: Locale | undefined
  errors?: Errors | undefined
  labels?: DataLabels | undefined
  approvals?: ApprovalSource | undefined
  audit?: Audit | undefined
  /** Extra cleanup run on `reset()` (e.g. reseeding an in-memory backend). */
  onReset?: (() => void | Promise<void>) | undefined
}

export type AppTest = {
  readonly client: QueryClient
  readonly scope: ControllerScope
  readonly session: Session | undefined
  /** Returns a scoped view sharing the same `client` and `scope` with overridden context (`session`, `locale`, …). */
  with: (overrides: Omit<AppTestOptions, "client" | "onReset">) => AppTest
  /** Registers any custom `defineController` in `scope` and returns it. */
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
  action: <T, I, R>(action: Action<T, I, R>, options?: Managed<ActionControllerOptions<T>>) => ActionController<R>
  actionForm: <T, I, R>(
    action: Action<T, I, R>,
    options?: Managed<ActionFormControllerOptions<T, R>>,
  ) => ActionFormController<R>
  actionDialog: <T, I, R>(
    action: Action<T, I, R>,
    options?: Managed<ActionDialogControllerOptions<T, R>>,
  ) => ActionDialogController<R>
  actionPreview: (
    action: AnyAction,
    target: ActionTarget<unknown>,
    options?: Managed<ActionPreviewControllerOptions>,
  ) => ActionPreviewController
  bulkAction: <T, I>(
    action: Action<T, I, BulkResult<T>>,
    options?: Managed<BulkActionControllerOptions>,
  ) => BulkActionController<T>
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
  /** Waits until every registered controller in `scope` finishes loading/running. */
  settled: () => Promise<void>
  /** Cancels queries, resets all controllers, clears the cache, runs `onReset`, and waits to settle. */
  reset: () => Promise<void>
  /** Disposes every controller in `scope` and clears the cache. */
  dispose: () => void
  /** Throws if any controller remains registered or any `QueryCache` entry still has active observers. */
  assertNoLeaks: () => void
  [Symbol.dispose]: () => void
}

function buildAppTest(client: QueryClient, scope: ControllerScope, defaults: Omit<AppTestOptions, "client">): AppTest {
  const { session, locale, errors, labels, approvals, audit, onReset } = defaults
  const shared = { client, scope, session, errors }
  const actionShared = { ...shared, locale, labels, approvals, audit }

  const use = <C extends Controller<unknown, Record<string, unknown>>>(controller: C): C => {
    scope.register(controller)
    return controller
  }

  const settled = (): Promise<void> => scope.settled()

  const reset = async (): Promise<void> => {
    await client.cancelQueries()
    scope.reset()
    client.clear()
    await onReset?.()
    await scope.settled()
  }

  const dispose = (): void => {
    scope.dispose()
    client.clear()
  }

  const assertNoLeaks = (): void => {
    const active = scope.size()
    if (active > 0) throw new Error(`AppTest leaked ${String(active)} active controller(s).`)
    const observers = client
      .getQueryCache()
      .getAll()
      .reduce((sum, entry) => sum + entry.getObserversCount(), 0)
    if (observers > 0) throw new Error(`AppTest leaked ${String(observers)} active QueryObserver(s).`)
  }

  return {
    client,
    scope,
    session,
    with: (overrides) => buildAppTest(client, scope, { ...defaults, ...overrides }),
    use,
    list: (resource, options) => createResourceList(resource, { ...shared, ...options }),
    record: (resource, id, options) => createResource(resource, id, { ...shared, ...options }),
    action: (action, options) => createAction(action, { ...actionShared, ...options }),
    actionForm: (action, options) => createActionForm(action, { ...actionShared, ...options }),
    actionDialog: (action, options) => createActionDialog(action, { ...actionShared, ...options }),
    actionPreview: (action, target, options) =>
      createActionPreview(action, target, { client, scope, session, ...options }),
    bulkAction: (action, options) => createBulkAction(action, { ...actionShared, ...options }),
    board: (board, options) => createBoard(board, { ...actionShared, ...options }),
    dashboard: (dashboard, options) => createDashboard(dashboard, { ...shared, locale, ...options }),
    editConflict: (resource, id, options) => createEditConflict(resource, id, { ...shared, audit, labels, ...options }),
    feed: (resource, options) => createResourceFeed(resource, { ...shared, ...options }),
    search: (search, options) => createSearch(search, { client, scope, session, locale, ...options }),
    thread: (thread, id, options) => createThread(thread, id, { ...shared, labels, ...options }),
    count: (resource, filter = {}, options) => createResourceCount(resource, filter, { ...shared, ...options }),
    history: (resource, id, options) => createResourceHistory(resource, id, { ...shared, labels, ...options }),
    options: (resource, options) => createResourceOptions(resource, { ...shared, ...options }),
    settled,
    reset,
    dispose,
    assertNoLeaks,
    [Symbol.dispose]: dispose,
  }
}

/**
 * Declarative Tier 1 (pure Node) test environment for `@eskais/app-sdk`: creates a shared `QueryClient` and
 * `ControllerScope`, pre-wires `session`, `locale`, `errors`, `labels`, `approvals` and `audit` into all 16
 * headless controllers (`app.list`, `app.record`, `app.actionForm`, `app.board`, `app.dashboard`, …), supports
 * multi-role/locale switching via `app.with({ session })`, and disposes cleanly with `app.dispose()` or `using`.
 */
export function createAppTest(options: AppTestOptions = {}): AppTest {
  const client = options.client ?? new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const scope = createControllerScope()
  return buildAppTest(client, scope, options)
}
