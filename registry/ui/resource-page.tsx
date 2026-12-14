"use client"

import {
  ActionScope,
  actionsOf,
  appShortcuts,
  defineView,
  FormLayout,
  refusalReason,
  ResourceAction,
  ResourceDetailMode,
  ResourceFormMode,
  ResourceScreen,
  type Import,
  type RefreshPolicy,
  type Resource,
  type View,
  type ViewOptions,
} from "@eskais/app-sdk"
import { useDataLayer, useResource, useResourceCount, useResourceLayer, useView } from "@eskais/app-sdk/react"
import { PlusIcon } from "lucide-react"
import { useState, useSyncExternalStore, type ReactNode } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ResourceImport } from "@/components/ui/resource-import"
import { useShortcutOwner } from "@/components/ui/use-app-shortcut"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"
import type { AnyAction } from "@/components/ui/resource-actions"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { LazyResourceForm } from "@/components/ui/resource-form-lazy"
import { isScreen, useResolveText } from "@/components/ui/resource-kit"
import { ResourceList } from "@/components/ui/resource-list"
import type { ExporterOption } from "@/components/ui/resource-export"
import { ResourceTable, type SelectionBarVisibility } from "@/components/ui/resource-table"
import type { ServerDataTableFilterUi, ServerDataTableFooter } from "@/components/ui/server-data-table"
import { Tabs, TabsList, TabsTab } from "@/components/ui/tabs"
import { narrowQuery, useMediaQuery } from "@/components/ui/use-media-query"
import { cn } from "@/lib/utils"

/** What the page shows below 47.5rem: a card list (`cards`, the default) or the table, scrolling sideways (`table`). */
const NarrowLayout = { cards: "cards", table: "table" } as const
type NarrowLayout = (typeof NarrowLayout)[keyof typeof NarrowLayout]

/** Where a create goes once it's saved: back to the list (the default), or the new record's page or edit form. */
const AfterCreate = { list: "list", detail: "detail", edit: "edit" } as const
type AfterCreate = (typeof AfterCreate)[keyof typeof AfterCreate]

type ResourcePageProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  view?: View<T, F, Id> | ViewOptions<F>
  /** Where create and edit happen: a dialog (default), a drawer, a page of their own, or `false` for none. */
  form?: ResourceFormMode | false
  /** Opening a row shows the record's page (default) or `false` edits it; with `form={false}` too, rows don't open. */
  detail?: ResourceDetailMode | false
  /** Each row's actions as buttons in the row, not behind a menu: for a resource with no page per record. */
  inlineActions?: boolean
  /** For a resource with `audit.history`: a "View history" row action and a History tab on the record page. Default true. */
  history?: boolean
  baseFilter?: Partial<F>
  scopes?: ViewOptions<F>["scopes"]
  rowActions?: readonly AnyAction[]
  bulkActions?: readonly AnyAction[]
  headerActions?: ReactNode
  /** A `defineImport` of this resource: an "Import CSV" button in the header. */
  importer?: Import<T, Id, F>
  /** "Export CSV" (`true`, the default), a menu of `formats`, a `defineExport` of the resource, or `false`. */
  exporter?: ExporterOption<T, Id, F>
  title?: ReactNode
  description?: ReactNode
  eyebrow?: ReactNode
  /** The list's refresh policy over the resource's: polling, focus, reconnect, stale time and new rows. */
  refresh?: RefreshPolicy
  /** The table's bar of views, columns and export: `true` (default) the bar, `false` none, or a node of your own. */
  toolbar?: ReactNode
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
   * Where a saved create goes: `AfterCreate.list` (default) back to the list, `AfterCreate.detail` the new record's
   * page, `AfterCreate.edit` its edit form. Needs a router in the `DataLayer` for the last two.
   */
  afterCreate?: AfterCreate
  /** Called with the new record once a create is saved, after `afterCreate`. */
  onCreated?: (row: T) => void
}

function ShortcutOwner({ keys, id }: { keys: string | undefined; id: string }) {
  useShortcutOwner(keys, { id, tracker: appShortcuts })
  return null
}

function isView<T, F, Id>(value: View<T, F, Id> | ViewOptions<F> | undefined): value is View<T, F, Id> {
  return value !== undefined && "getSnapshot" in value
}

function ScopeTab<T, Id, F>({
  resource,
  view,
  scope,
}: {
  resource: Resource<T, Id, F>
  view: View<T, F, Id>
  scope: NonNullable<ViewOptions<F>["scopes"]>[number]
}) {
  const { localeCode: locale } = useDataLayer()
  const text = useResolveText()
  const count = useResourceCount(resource, { ...view.options.baseFilter, ...scope.filter }, {}).count
  return (
    <TabsTab value={scope.id}>
      {text(scope.label)}
      {scope.count === true && count !== undefined ? (
        <Badge variant="secondary">{new Intl.NumberFormat(locale).format(count)}</Badge>
      ) : null}
    </TabsTab>
  )
}

function PageFrame({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <PageLayout variant="workspace">
      <div className={cn("flex min-h-0 w-full min-w-0 flex-1 flex-col gap-group", className)}>{children}</div>
    </PageLayout>
  )
}

function EditScreen<T, Id, F>({ resource: resourceProp, id }: { resource: Resource<T, Id, F>; id: Id }) {
  const { labels, router, resource } = useResourceLayer(resourceProp)
  const { row } = useResource(resource, id)
  const toRecord = () => router?.navigate(resource.paths.detail(id))
  return (
    <PageFrame className="max-w-2xl gap-section">
      {row === undefined ? null : <PageHeader title={labels.editRecord(resource.title(row))} />}
      <LazyResourceForm
        resource={resource}
        id={id}
        layout={FormLayout.grid}
        onSaved={(saved) => router?.navigate(resource.paths.detail(resource.idOf(saved)))}
        onCancel={toRecord}
      />
    </PageFrame>
  )
}

/**
 * A resource's whole screen. With a router in the `DataLayer` it resolves `/customers/new`, `/customers/7` and
 * `/customers/7/edit` itself.
 */
function ResourcePage<T, Id, F>({
  resource: resourceProp,
  view: viewProp,
  form = ResourceFormMode.dialog,
  detail = ResourceDetailMode.page,
  baseFilter,
  scopes,
  rowActions: rowActionsProp,
  bulkActions: bulkActionsProp,
  inlineActions = false,
  history = true,
  headerActions,
  importer,
  exporter = true,
  title,
  description,
  eyebrow,
  refresh,
  toolbar = true,
  filterUi,
  filterToolbar,
  selectionBar,
  footer,
  narrow: narrowLayout = NarrowLayout.cards,
  afterCreate = AfterCreate.list,
  onCreated,
}: ResourcePageProps<T, Id, F>) {
  const { labels, session, router, resource } = useResourceLayer(resourceProp)
  const ownActions = actionsOf(resource)
  const rowActions = rowActionsProp ?? ownActions.filter((action) => action.scopes.includes(ActionScope.row))
  const bulkActions = bulkActionsProp ?? ownActions.filter((action) => action.scopes.includes(ActionScope.bulk))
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
  const canCreate =
    refusalReason(resource.check(ResourceAction.create, undefined, { session, notAllowed: labels.notAllowed })) ===
    undefined
  const actions = [
    ...rowActions,
    ...bulkActions.filter((action) => !rowActions.some((known) => known.id === action.id)),
  ]
  const toList = () => router?.navigate(resource.paths.list())
  const created = (row: T) => {
    setCreating(false)
    if (afterCreate === AfterCreate.detail && router) router.navigate(resource.paths.detail(resource.idOf(row)))
    else if (afterCreate === AfterCreate.edit && router) router.navigate(resource.paths.edit(resource.idOf(row)))
    else if (match?.screen === ResourceScreen.create) toList()
    onCreated?.(row)
  }
  const { create: OwnCreate, edit: OwnEdit, detail: OwnDetail } = resource.screens

  if (match?.screen === ResourceScreen.create && isScreen<Record<never, never>>(OwnCreate)) return <OwnCreate />
  if (match?.screen === ResourceScreen.edit && match.id !== undefined && isScreen<{ id: Id }>(OwnEdit))
    return <OwnEdit key={match.id} id={resource.parseId(match.id)} />
  if (match?.screen === ResourceScreen.detail && match.id !== undefined && isScreen<{ id: Id }>(OwnDetail))
    return <OwnDetail key={match.id} id={resource.parseId(match.id)} />
  if (match?.screen === ResourceScreen.create)
    return (
      <PageFrame className="max-w-2xl gap-section">
        <PageHeader title={resource.createLabel ?? labels.create(resource.label(1))} />
        <LazyResourceForm resource={resource} layout={FormLayout.grid} onSaved={created} onCancel={toList} />
      </PageFrame>
    )
  if (match?.screen === ResourceScreen.edit && match.id !== undefined)
    return <EditScreen key={match.id} resource={resource} id={resource.parseId(match.id)} />
  if (match?.screen === ResourceScreen.detail && match.id !== undefined)
    return (
      <PageFrame>
        <ResourceDetail resource={resource} id={resource.parseId(match.id)} actions={rowActions} history={history} />
      </PageFrame>
    )

  const pageForms = form === ResourceFormMode.page
  const createButton =
    form === false || !canCreate ? null : pageForms || !router ? (
      <Button
        shortcut={resource.shortcuts.create}
        onClick={() => {
          if (router) router.navigate(resource.paths.create())
          else setCreating(true)
        }}
      >
        <PlusIcon />
        {resource.createLabel ?? labels.create(resource.label(1))}
        <ShortcutOwner keys={resource.shortcuts.create} id={`${resource.key}.create`} />
      </Button>
    ) : (
      <Button
        shortcut={resource.shortcuts.create}
        onClick={() => {
          setCreating(true)
        }}
      >
        <PlusIcon />
        {resource.createLabel ?? labels.create(resource.label(1))}
        <ShortcutOwner keys={resource.shortcuts.create} id={`${resource.key}.create`} />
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
    view.scopes.length > 0 ? (
      <TabsList>
        {view.scopes.map((scope) => (
          <ScopeTab key={scope.id} resource={resource} view={view} scope={scope} />
        ))}
      </TabsList>
    ) : undefined

  const content = (
    <PageFrame>
      <PageHeader
        title={title ?? other}
        eyebrow={eyebrow}
        description={description}
        actions={
          <div className="flex flex-wrap items-center gap-items">
            {headerActions}
            {importer ? <ResourceImport importer={importer} /> : null}
            {createButton}
          </div>
        }
        tabs={tabs}
      />
      {narrow && narrowLayout === NarrowLayout.cards ? (
        <ResourceList resource={resource} view={view} {...(openRow === undefined ? {} : { onItemOpen: openRow })} />
      ) : (
        <ResourceTable
          resource={resource}
          view={view}
          actions={actions}
          exporter={exporter}
          toolbar={toolbar}
          inlineActions={inlineActions}
          history={history}
          edit={form !== false}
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
    </PageFrame>
  )
  return tabs ? (
    <Tabs value={snapshot.state.scope ?? null} onValueChange={(scope) => view.setScope(scope ?? undefined)}>
      {content}
    </Tabs>
  ) : (
    content
  )
}

export { AfterCreate, NarrowLayout, ResourcePage }
export type { ResourcePageProps }
