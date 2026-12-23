"use client"

import {
  dataLabelsOf,
  DecisionKind,
  defineView,
  ResourceDetailMode,
  FormStage,
  Operation,
  ResourceAction,
  ResourceFormMode,
  sessionScope,
  type RefreshPolicy,
  type View,
  type ViewOptions,
  type ListableResource,
} from "@eskais/app-sdk"
import { actionsOf, appShortcuts } from "@eskais/app-sdk/blocks"
import { ScreenKind } from "@eskais/app-sdk"
import { type Import } from "@eskais/app-sdk/files"
import { useLabels, useResourceLayer, useToolbarActions, useView } from "@eskais/app-sdk/react"
import { resourceDetailKey, type ActionOverrides } from "@eskais/app-sdk/blocks/react"
import { useQueryClient } from "@tanstack/react-query"
import { PlusIcon, UploadIcon } from "lucide-react"
import { useState, useSyncExternalStore, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { useShortcutOwner } from "@/components/ui/use-app-shortcut"
import { EmptySize } from "@/components/ui/empty"
import { LazyRetry } from "@/components/ui/lazy-retry"
import { LazyTool } from "@/components/ui/lazy-tool"
import { LoadingState } from "@/components/ui/loading-state"
import { PageHeader } from "@/components/ui/page-header"
import { actionOf, appActions, type BulkActionEntry, type RowActionEntry } from "@/components/ui/resource-action-entry"
import { LazyResourceForm, preloadForm } from "@/components/ui/resource-form-lazy"
import { importLabel } from "@/components/ui/resource-import-label"
import { viewPageController } from "@/components/ui/resource-kit"
import { useResourceCards } from "@/components/ui/use-resource-cards"
import type { ResourceListProps } from "@/components/ui/resource-list"
import { showNotice } from "@/components/ui/resource-notice"
import type { OpenedActionProps } from "@/components/ui/resource-opened-action"
import { hasRecordPage, ScreenFrame } from "@/components/ui/resource-own-screen"
import type { ScopeTabListProps } from "@/components/ui/resource-page-scopes"
import type { ResourceScreenProps } from "@/components/ui/resource-screen"
import type { ExporterOption } from "@/components/ui/resource-export"
import { startRead, startRows } from "@/components/ui/server-data-queries"
import { ResourceTable, type SelectionBarVisibility } from "@/components/ui/resource-table"
import type { ServerDataTableFilterUi, ServerDataTableFooter } from "@/components/ui/server-data-table"
import {
  LazyStatus,
  LoadStart,
  lazyModule,
  useDeclaredModule,
  useHydrating,
  useLazyModule,
} from "@/components/ui/use-lazy-module"
import { mediaQueryStore, narrowQuery, useMediaQuery } from "@/components/ui/use-media-query"
import { Navigation } from "@/lib/page-source"

// Perf: what a list page draws only when the app declares it (an import, scopes), on a phone or after a press loads
// on use, and a record's screens once the list is idle, so the first screen of a plain list carries none of it.
const importPart = lazyModule(() => import("@/components/ui/resource-import"), { start: LoadStart.used })
const screenPart = lazyModule(() => import("@/components/ui/resource-screen"), { start: LoadStart.idle })
const cardsPart = lazyModule(() => import("@/components/ui/resource-list"), { start: LoadStart.used })
const scopesPart = lazyModule(() => import("@/components/ui/resource-page-scopes"), { start: LoadStart.used })
const screenParts = [screenPart]
const cardsParts = [cardsPart]
const scopesParts = [scopesPart]
const openedPart = lazyModule(() => import("@/components/ui/resource-opened-action"), { start: LoadStart.idle })

// Perf: a phone draws the cards in its first paint, so their chunk is asked for as this module runs, beside the page's
// own, rather than once the page renders.
if (mediaQueryStore(narrowQuery).matches()) cardsPart.load().catch(() => {})

function PageImport<T, Id, F>({ importer }: { importer: Import<T, Id, F> }) {
  const { labels, session, resource } = useResourceLayer(importer.resource)
  const allowed = resource.check(ResourceAction.import, undefined, { session, notAllowed: labels.notAllowed })
  const refused = allowed.kind === DecisionKind.allowed ? undefined : allowed.reason
  return (
    <LazyTool
      module={importPart}
      labels={labels}
      renderButton={(trigger) => (
        <Button
          variant="outline"
          size="sm"
          disabled={refused !== undefined}
          focusableWhenDisabled={refused !== undefined}
          tooltip={refused}
          {...trigger}
        >
          <UploadIcon />
          {importLabel(labels, importer)}
        </Button>
      )}
    >
      {({ ResourceImport }, pressed) => <ResourceImport importer={importer} defaultOpen={pressed} />}
    </LazyTool>
  )
}

// Perf: the record is asked for beside the module that draws it, not after it.
function RecordPlace<T, Id, F>({ resource: resourceProp, id }: Pick<ResourceScreenProps<T, Id, F>, "resource" | "id">) {
  const { labels, resource, session, errors } = useResourceLayer(resourceProp)
  const client = useQueryClient()
  // Spec: not while it takes over the server's HTML, a render React may throw away with its client and try again.
  if (!useHydrating() && id !== undefined)
    startRead(client, {
      queryKey: resourceDetailKey(resource, resource.idKey(id), sessionScope(session)),
      queryFn: ({ signal }) =>
        errors.run((call) => resource.service.get(id, call), { operation: Operation.query, signal, session }),
      staleTime: resource.staleTime,
    })
  return <LoadingState label={labels.loading} />
}

function RecordScreen<T, Id, F>(props: ResourceScreenProps<T, Id, F>) {
  const labels = useLabels(dataLabelsOf)
  const { status, part } = useDeclaredModule(screenPart)
  if (status === LazyStatus.failed) return <LazyRetry modules={screenParts} labels={labels} />
  if (part === undefined) return <RecordPlace {...props} />
  return <part.ResourceScreen {...props} />
}

// Perf: the first cards are asked for beside the module that draws them, not after it.
function CardsPlace<T, Id, F>({
  resource: resourceProp,
  view,
}: ResourceListProps<T, Id, F> & { view: View<T, F, Id> }) {
  const { labels, resource } = useResourceLayer(resourceProp)
  const { source } = useResourceCards(resource, view)
  const client = useQueryClient()
  if (!useHydrating())
    startRows(client, source, viewPageController(view, source).getState().request, Navigation.infinite)
  return <LoadingState label={labels.loading} variant="skeleton" rows={8} size={EmptySize.inline} />
}

function ResourceCards<T, Id, F>(props: ResourceListProps<T, Id, F> & { view: View<T, F, Id> }) {
  const labels = useLabels(dataLabelsOf)
  const { status, part } = useDeclaredModule(cardsPart)
  if (status === LazyStatus.failed) return <LazyRetry modules={cardsParts} labels={labels} />
  if (part === undefined) return <CardsPlace {...props} />
  return <part.ResourceList {...props} />
}

function ScopeTabs<T, Id, F>(props: ScopeTabListProps<T, Id, F>) {
  const labels = useLabels(dataLabelsOf)
  const { status, part } = useDeclaredModule(scopesPart)
  if (status === LazyStatus.failed) return <LazyRetry modules={scopesParts} labels={labels} />
  if (part === undefined) return <span aria-hidden="true" className="h-control-sm p-control-inset box-content" />
  return <part.ScopeTabList {...props} />
}

// Perf: nothing is open on the first render, so the menu's module comes in idle time and a press finds it.
function OpenedAction(props: OpenedActionProps) {
  const loaded = useLazyModule(openedPart, { inHtml: false })
  if (props.opened === undefined) return null
  if (loaded === undefined) {
    openedPart.load().catch(() => {})
    return null
  }
  return <loaded.OpenedAction {...props} />
}

/** What the page shows below 47.5rem: a card list (`cards`, the default) or the table, scrolling sideways (`table`). */
const NarrowLayout = { cards: "cards", table: "table" } as const
type NarrowLayout = (typeof NarrowLayout)[keyof typeof NarrowLayout]

/** Where a create goes once it's saved: the list, or the new record's page or edit form. */
const AfterCreate = { list: "list", detail: "detail", edit: "edit" } as const
type AfterCreate = (typeof AfterCreate)[keyof typeof AfterCreate]

type ResourcePageProps<T, Id, F> = {
  resource: ListableResource<T, Id, F>
  view?: View<T, F, Id> | ViewOptions<F>
  /** Where create and edit happen: a dialog (default), a drawer, a page of their own, or `false` for none. */
  form?: ResourceFormMode | false
  /** Opening a row shows the record's page (default) or `false` edits it; with `form={false}` too, rows don't open. */
  detail?: ResourceDetailMode | false
  /** Each row's actions as buttons in the row, not behind a menu: for a resource with no page per record. */
  inlineActions?: boolean
  /** For a resource with `audit.history`: a History tab on the record's page, or "View history" in the menu of a row without one. Default true. */
  history?: boolean
  baseFilter?: Partial<F>
  scopes?: ViewOptions<F>["scopes"]
  /**
   * Each row's menu, and the actions of the record's page: the app's, and in the menu the resource's own by their verb
   * (`ResourceAction.update`, `ResourceAction.remove`, `ResourceAction.history`). Edit and Delete are on the record's
   * page, or in the row's menu when rows don't open one, without listing them.
   */
  rowActions?: readonly RowActionEntry[]
  /** What the selected rows can do: the app's bulk actions, and `ResourceAction.remove` for Delete. */
  bulkActions?: readonly BulkActionEntry[]
  headerActions?: ReactNode
  /** A `defineImport` of this resource: an "Import CSV" button in the header. */
  importer?: Import<T, Id, F>
  /** "Export CSV" (`true`), a menu of `formats`, or a `defineExport` of the resource. Default none. */
  exporter?: ExporterOption<T, Id, F>
  title?: ReactNode
  description?: ReactNode
  eyebrow?: ReactNode
  /** The list's refresh policy over the resource's: polling, focus, reconnect, stale time and new rows. */
  refresh?: RefreshPolicy
  /** A bar of your own, above the table. */
  toolbar?: ReactNode
  /** The menu that shows and hides the table's columns. Default false. */
  columnMenu?: boolean
  /** The picker of saved views and presets, with "Save view": by default when the view declares `presets`. */
  savedViews?: boolean
  /** How the table's filters show: chips (default with filters besides the search), `bar` for a row of labelled controls. */
  filterUi?: ServerDataTableFilterUi
  /** A filter UI of your own in place of the built-in one. */
  filterToolbar?: ReactNode
  /** The table's bar of bulk actions: `SelectionBarVisibility.always` keeps it, its actions off, with no row selected. */
  selectionBar?: SelectionBarVisibility
  /** The table footer's status: `ServerDataTableFooter.range` (default) or `ServerDataTableFooter.page`, "Page 2 of 16". */
  footer?: ServerDataTableFooter
  /**
   * On narrow screens: `NarrowLayout.cards` (default) a `ResourceList` of cards, or `NarrowLayout.table` the table,
   * which scrolls sideways inside its own area.
   */
  narrow?: NarrowLayout
  /**
   * Where a saved create goes: by default the new record's page, or the list when it has none (`detail={false}`, no
   * router, or a `can` that refuses it). `AfterCreate.list`, `AfterCreate.detail` or `AfterCreate.edit` says it.
   */
  afterCreate?: AfterCreate
  /** Called with the new record once a create is saved, after `afterCreate`. */
  onCreated?: (row: T) => void
} & ActionOverrides

function ShortcutOwner({ keys, id }: { keys: string | undefined; id: string }) {
  useShortcutOwner(keys, { id, tracker: appShortcuts })
  return null
}

function isView<T, F, Id>(value: View<T, F, Id> | ViewOptions<F> | undefined): value is View<T, F, Id> {
  return value !== undefined && "getSnapshot" in value
}

/**
 * A resource's whole screen: a heading, the search, the declared filters, the table and its pages, with New, Edit and
 * Delete when the service writes and `can` allows them. The rest shows once declared: the app's actions in `rowActions`
 * and `bulkActions`, `exporter`, `importer`, `columnMenu`, `savedViews`, and the resource's `audit.history`. With a router in the `DataLayer` it resolves `/customers/new`, `/customers/7` and
 * `/customers/7/edit` itself.
 */
function ResourcePage<T, Id, F>({
  resource: resourceProp,
  view: viewProp,
  form = ResourceFormMode.dialog,
  detail = ResourceDetailMode.page,
  baseFilter,
  scopes,
  rowActions,
  bulkActions,
  inlineActions = false,
  history = true,
  headerActions,
  importer,
  exporter,
  title,
  description,
  eyebrow,
  refresh,
  toolbar,
  columnMenu,
  savedViews,
  filterUi,
  filterToolbar,
  selectionBar,
  footer,
  narrow: narrowLayout = NarrowLayout.cards,
  afterCreate: afterCreateProp,
  onCreated,
  ...overrides
}: ResourcePageProps<T, Id, F>) {
  const { router, session, resource } = useResourceLayer(resourceProp)
  const afterCreate = afterCreateProp ?? (detail === false ? AfterCreate.list : undefined)
  const [own] = useState(() =>
    isView(viewProp)
      ? viewProp
      : defineView(resource, {
          ...(router ? { search: router.location().search } : {}),
          ...viewProp,
          ...(scopes ? { scopes } : {}),
          ...(baseFilter ? { baseFilter } : {}),
        }),
  )
  const { view } = useView(resource, own)
  const snapshot = view.getSnapshot()
  const narrow = useMediaQuery(narrowQuery)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<T | null>(null)
  const location = useSyncExternalStore(
    (listener) => router?.subscribe(listener) ?? (() => {}),
    () => router?.location().pathname,
    () => router?.location().pathname,
  )
  const other = resource.label(2)
  const match = location === undefined ? undefined : resource.match(location)
  const toolbarActions = useToolbarActions(
    resource,
    actionsOf(resource),
    form === false
      ? { ...overrides, notify: showNotice }
      : {
          ...overrides,
          notify: showNotice,
          onCreate: () => {
            if (router && form === ResourceFormMode.page) router.navigate(resource.paths.create())
            else setCreating(true)
          },
        },
  )
  const { create, actions: globalActions } = toolbarActions
  const toList = () => router?.navigate(resource.paths.list())
  const created = (row: T) => {
    setCreating(false)
    const next = afterCreate ?? (hasRecordPage(resource, row, session) ? AfterCreate.detail : AfterCreate.list)
    if (next === AfterCreate.detail) router?.navigate(resource.paths.detail(resource.idOf(row)))
    else if (next === AfterCreate.edit) router?.navigate(resource.paths.edit(resource.idOf(row)))
    else if (match?.screen === ScreenKind.create) toList()
    onCreated?.(row)
  }

  if (match !== undefined && match.screen !== ScreenKind.list)
    return (
      <RecordScreen
        resource={resource}
        {...(match.id === undefined ? {} : { id: resource.parseId(match.id) })}
        onCreated={created}
        detail={{
          ...overrides,
          history,
          ...(rowActions === undefined ? {} : { actions: appActions(rowActions).map(actionOf) }),
        }}
      />
    )

  const pageForms = form === ResourceFormMode.page
  const createContent = (
    <>
      <PlusIcon />
      {create?.label}
      <ShortcutOwner keys={resource.shortcuts.create} id={`${resource.key}.create`} />
    </>
  )
  const createButton =
    create === undefined ? null : (
      <Button shortcut={resource.shortcuts.create} {...preloadForm(resource, FormStage.create)} {...create.props}>
        {createContent}
      </Button>
    )
  const editRow =
    form === false
      ? undefined
      : pageForms
        ? (row: T) => router?.navigate(resource.paths.edit(resource.idOf(row)))
        : (row: T) => {
            setEditing(row)
          }
  const openRow = detail === false ? (editRow ?? false) : undefined
  const overlay = form === ResourceFormMode.drawer ? ResourceFormMode.drawer : ResourceFormMode.dialog
  const tabs =
    view.scopes.length > 0 ? <ScopeTabs resource={resource} view={view} scope={snapshot.state.scope} /> : undefined

  return (
    <ScreenFrame>
      <PageHeader
        title={title ?? other}
        eyebrow={eyebrow}
        description={description}
        actions={
          <div className="flex flex-wrap items-center gap-items">
            {headerActions}
            {globalActions.map((item) => (
              <Button key={item.id} variant="outline" {...item.props}>
                {item.label}
              </Button>
            ))}
            {importer && resource.visibleFor(ResourceAction.import, undefined, { session }) ? (
              <PageImport importer={importer} />
            ) : null}
            {createButton}
            <OpenedAction
              opened={toolbarActions.opened}
              close={toolbarActions.close}
              onSuccess={toolbarActions.done}
              onError={toolbarActions.failed}
              overrides={overrides}
            />
          </div>
        }
        tabs={tabs}
      />
      {narrow && narrowLayout === NarrowLayout.cards ? (
        <ResourceCards
          resource={resource}
          view={view}
          {...(savedViews === undefined ? {} : { savedViews })}
          {...(openRow === undefined ? {} : { onItemOpen: openRow })}
        />
      ) : (
        <ResourceTable
          resource={resource}
          view={view}
          toolbar={toolbar}
          inlineActions={inlineActions}
          history={history}
          edit={form !== false}
          {...overrides}
          {...(rowActions === undefined ? {} : { rowActions })}
          {...(bulkActions === undefined ? {} : { bulkActions })}
          {...(exporter === undefined ? {} : { exporter })}
          {...(columnMenu === undefined ? {} : { columnMenu })}
          {...(savedViews === undefined ? {} : { savedViews })}
          {...(filterUi === undefined ? {} : { filterUi })}
          {...(filterToolbar === undefined ? {} : { filterToolbar })}
          {...(selectionBar === undefined ? {} : { selectionBar })}
          {...(footer === undefined ? {} : { footer })}
          {...(refresh ? { refresh } : {})}
          {...(openRow === undefined ? {} : { onRowOpen: openRow })}
          {...(editRow ? { onRowEdit: editRow } : {})}
        />
      )}
      {form !== false && !pageForms ? (
        <>
          <LazyResourceForm
            resource={resource}
            mode={overlay}
            open={creating}
            onOpenChange={setCreating}
            onSaved={created}
          />
          {editing === null ? null : (
            <LazyResourceForm
              resource={resource}
              id={resource.idOf(editing)}
              mode={overlay}
              open
              onOpenChange={(open) => {
                if (!open) setEditing(null)
              }}
              onSaved={() => {
                setEditing(null)
              }}
            />
          )}
        </>
      ) : null}
    </ScreenFrame>
  )
}

export { AfterCreate, NarrowLayout, ResourcePage }
export type { ResourcePageProps }
