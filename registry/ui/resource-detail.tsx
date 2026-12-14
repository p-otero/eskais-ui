"use client"

import {
  ActionScope,
  actionsOf,
  ActionTargetKind,
  ColumnKind,
  FormLayout,
  FormStage,
  permitted,
  refusalReason,
  RelationKind,
  ResourceAction,
  ResourceTab,
  RowsMode,
  TargetKind,
  valueAt,
  type AnyResource,
  type ResolvedColumn,
  type Resource,
} from "@eskais/app-sdk"
import { useResource, useResourceLayer, useResourceMutations } from "@eskais/app-sdk/react"
import { lazy, Suspense, useCallback, useState, useSyncExternalStore, type ComponentType } from "react"

import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { LoadingState } from "@/components/ui/loading-state"
import { PageHeader } from "@/components/ui/page-header"
import { ResourceActionAgent } from "@/components/ui/resource-action-agent"
import type { AnyAction } from "@/components/ui/resource-actions"
import { ResourceAgent } from "@/components/ui/resource-agent"
import { renderCell } from "@/components/ui/resource-cell"
import { useCanRead, useRelationLink } from "@/components/ui/resource-kit"
import { DetailPart, DetailTabs, type DetailTab } from "@/components/ui/resource-detail-tabs"
import { ResourceAuditLine, ResourceDetailActions } from "@/components/ui/resource-detail-parts"
import { ResourceEmbedded } from "@/components/ui/resource-embedded"
import { LazyResourceForm } from "@/components/ui/resource-form-lazy"
import { ResourceList } from "@/components/ui/resource-list"
import { nodeOf, ResourceRecord, type RecordSection } from "@/components/ui/resource-record"
import { ResourceRelatedRows } from "@/components/ui/resource-related-rows"
import { ResourceRecordMissing } from "@/components/ui/resource-screen"
import { toast } from "@/components/ui/toast"
import { useNow } from "@/components/ui/use-now"
import { cn } from "@/lib/utils"

const noTabs: readonly never[] = []
const noUnsubscribe = () => {}

// Perf: the timeline loads when its tab opens, so a record page doesn't carry it.
const ResourceHistory = lazy<ComponentType<{ resource: AnyResource; id: unknown; row: unknown }>>(() =>
  import("@/components/ui/resource-history").then((module) => ({ default: module.ResourceHistory })),
)

type Related = { name: string; mode: RowsMode; label: string; resource: AnyResource; foreignKey: string }

const inView: ReadonlySet<RowsMode> = new Set([RowsMode.section, RowsMode.list])

function relatedRows({ mode, resource, foreignKey }: Related, parentId: unknown) {
  if (mode === RowsMode.list) return <ResourceList resource={resource} filter={{ [foreignKey]: parentId }} plain />
  return <ResourceRelatedRows resource={resource} foreignKey={foreignKey} parentId={parentId} />
}

function historyTabOf<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id,
  labels: { title: string; loading: string },
): DetailTab<T> {
  return {
    id: ResourceTab.history,
    label: labels.title,
    content: (row) => (
      <Suspense fallback={<LoadingState label={labels.loading} size="inline" />}>
        <ResourceHistory resource={resource} id={id} row={row} />
      </Suspense>
    ),
  }
}

type ResourceDetailProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  id: Id
  actions?: readonly AnyAction[]
  /** The id of the action shown as the page's main button; the resource's `detail.primary` by default. */
  primary?: string
  /** In place of the page's card of values: cards of `fields`, or of `content` of their own. */
  sections?: readonly RecordSection<T>[]
  tabs?: readonly DetailTab<T>[]
  /** Editing it: its edit page by default. */
  onEdit?: (row: T) => void
  /** After deleting it: back to the list by default. */
  onRemoved?: () => void
  headingLevel?: 1 | 2 | 3
  /** A History tab, last, on its own path, for a resource with `audit.history` the session may read. Default true. */
  history?: boolean
  /**
   * The record's edit form in place of its values, for a session that may update it; one that can't sees the values.
   * The resource's `detail.editable` by default.
   */
  editable?: boolean
  className?: string
}

/**
 * A record's page: title, status, one main button and the others in a menu, then its values, the relations kept in
 * view, and the tabs, each on its own path. Without sections of its own, the tabs lead and the values go beside them.
 */
function ResourceDetail<T, Id, F>({
  resource: resourceProp,
  id,
  actions: actionsProp,
  primary,
  sections,
  tabs = noTabs,
  onEdit,
  onRemoved,
  headingLevel = 1,
  history = true,
  editable,
  className,
}: ResourceDetailProps<T, Id, F>) {
  const { labels, localeCode, session, router, locale, resource } = useResourceLayer(resourceProp)
  const columns = permitted(resource.columns(), session, resource)
  const status = columns.find((column) => column.kind === ColumnKind.status)
  const valueKeys = columns.filter((column) => !column.hidden && column !== status).map((column) => column.key)
  const shownPaths = sections?.flatMap((section) => section.fields ?? []) ?? valueKeys
  const record = useResource(resource, id, {
    paths: shownPaths,
    refresh: { interval: resource.refresh.interval },
  })
  const actions = actionsProp ?? actionsOf(resource)
  const mutations = useResourceMutations(resource)
  const now = useNow()
  const link = useRelationLink()
  const canRead = useCanRead()
  const subscribe = useCallback((listener: () => void) => router?.subscribe(listener) ?? noUnsubscribe, [router])
  const pathname = useSyncExternalStore(
    subscribe,
    () => router?.location().pathname ?? "",
    () => router?.location().pathname ?? "",
  )
  const routedTab = resource.match(pathname)?.tab
  const [removing, setRemoving] = useState(false)
  const [ownTab, setOwnTab] = useState<string | undefined>()
  const one = resource.label(1)
  if (record.isLoading) return <LoadingState label={labels.loading} />
  const loaded = record.row
  const hidden = loaded !== undefined && resource.check(ResourceAction.get, loaded, { session }) !== true
  const row = hidden ? undefined : loaded
  if (record.error || row === undefined)
    return <ResourceRecordMissing resource={resource} forbidden={hidden} error={record.error} />
  const cell = (column: ResolvedColumn<T>) =>
    renderCell(column, row, { labels, locale: localeCode, now, link, canRead })
  const relatedResources = Object.entries(resource.relations).flatMap(([name, relation]): Related[] => {
    if (relation.kind !== RelationKind.hasMany) return []
    const target = relation.target().in(locale)
    if (!canRead(target)) return []
    const { mode = RowsMode.tab, foreignKey } = relation
    return [{ name, mode, label: relation.label ?? target.label(2), resource: target, foreignKey }]
  })
  const relatedTabs: DetailTab<T>[] = relatedResources
    .filter((entry) => !inView.has(entry.mode))
    .map((entry) => ({ id: entry.name, label: entry.label, content: () => relatedRows(entry, id) }))
  const ownTabs: DetailTab<T>[] = resource.detail.tabs.map((tab) => ({
    id: tab.id,
    label: tab.label,
    content: (shown) => nodeOf(tab.content(shown)),
  }))
  const named = [...tabs, ...ownTabs, ...relatedTabs]
  const historyTabs: DetailTab<T>[] =
    history &&
    !named.some((tab) => tab.id === ResourceTab.history) &&
    resource.check(ResourceAction.history, row, { session }) === true
      ? [historyTabOf<T, Id, F>(resource, id, { title: labels.history.title, loading: labels.loading })]
      : []
  const routedTabs = [...ownTabs, ...relatedTabs, ...historyTabs]
  const allTabs = [...tabs, ...routedTabs]
  const routed = (tab: string) => routedTabs.some((entry) => entry.id === tab)
  const shownTab = routedTab !== undefined && routed(routedTab) ? routedTab : undefined
  const currentTab = shownTab ?? ownTab ?? allTabs[0]?.id
  const chooseTab = (tab: string) => {
    if (router && routed(tab)) router.navigate(resource.paths.tab(id, tab), { replace: true })
    else {
      setOwnTab(tab)
      if (router && shownTab !== undefined) router.navigate(resource.paths.detail(id), { replace: true })
    }
  }
  const title = resource.title(row)
  const aside = resource.detail.aside
  const edit =
    onEdit ??
    (router
      ? () => {
          router.navigate(resource.paths.edit(id))
        }
      : undefined)
  const canEdit = refusalReason(resource.check(ResourceAction.update, row, { session, notAllowed: labels.notAllowed }))
  const asForm = (editable ?? resource.detail.editable) && canEdit === undefined
  const formKeys = asForm ? new Set(resource.fields(FormStage.edit).map((field) => field.key)) : undefined
  const ownSections = resource.detail.sections.filter((section) => section.content !== undefined)
  const embedded = formKeys
    ? Object.fromEntries(Object.entries(resource.relations).filter(([name]) => !formKeys.has(name)))
    : resource.relations
  const canRemove = refusalReason(
    resource.check(ResourceAction.remove, row, { session, notAllowed: labels.notAllowed }),
  )
  const target = { kind: ActionTargetKind.row, row } as const
  const own = actions.filter((action) => action.scopes.includes(ActionScope.row))
  const heading = [title, resource.description(row)]
  const groups: readonly RecordSection<T>[] = sections ?? [
    {
      id: "main",
      title: one,
      fields: valueKeys.filter((key) => {
        const value = valueAt(row, key)
        return typeof value !== "string" || !heading.includes(value)
      }),
    },
  ]
  const tabsLead = named.length > 0 && sections === undefined && resource.detail.sections.length === 0 && !asForm
  const values = asForm ? (
    <div data-slot="resource-detail-form" className="flex min-w-0 flex-col gap-group">
      <LazyResourceForm resource={resource} id={id} layout={FormLayout.grid} />
      {ownSections.length > 0 ? <ResourceRecord resource={resource} row={row} sections={ownSections} /> : null}
    </div>
  ) : (
    <ResourceRecord resource={resource} row={row} sections={[...groups, ...resource.detail.sections]} />
  )
  const related = (
    <>
      <ResourceEmbedded
        resource={resource}
        relations={embedded}
        row={row}
        titleOf={(name) => resource.fieldLabel(name) ?? name}
        labelOf={(path) => resource.fieldLabel(path)}
        labels={labels}
        locale={localeCode}
      />
      {relatedResources
        .filter((entry) => inView.has(entry.mode))
        .map((entry) => (
          <DetailPart key={entry.name} label={entry.label}>
            {relatedRows(entry, id)}
          </DetailPart>
        ))}
      <DetailTabs tabs={allTabs} current={currentTab} onChoose={chooseTab} row={row} />
    </>
  )
  const audit = (
    <ResourceAuditLine
      resource={resource}
      row={row}
      cell={cell}
      shown={groups.flatMap((group) => group.fields ?? [])}
    />
  )
  const hasSide = tabsLead || aside !== undefined

  return (
    <ResourceAgent resource={resource} className={cn("gap-section", className)}>
      {own.map((action) => (
        <ResourceActionAgent key={action.id} action={action} resource={resource} selection={() => target} />
      ))}
      <PageHeader
        title={title}
        headingLevel={headingLevel}
        description={resource.description(row)}
        status={status ? cell(status) : undefined}
        actions={
          <ResourceDetailActions
            labels={labels}
            actions={own}
            primary={primary ?? resource.detail.primary}
            target={target}
            {...(edit && canEdit === undefined && !asForm
              ? {
                  onEdit: () => {
                    edit(row)
                  },
                }
              : {})}
            {...(canRemove === undefined
              ? {
                  onRemove: () => {
                    setRemoving(true)
                  },
                }
              : {})}
          />
        }
      />
      <ConfirmDialog
        tone="destructive"
        agentConfirm={labels.removeAgentConfirm(title)}
        title={labels.confirmRemove(title)}
        description={labels.confirmRemoveDescription}
        labels={{ confirm: labels.confirmRemoveButton ?? labels.remove, cancel: labels.cancel }}
        open={removing}
        onOpenChange={setRemoving}
        onConfirm={async () => {
          await mutations.remove({ kind: TargetKind.ids, ids: [id] })
          toast.success(labels.removed(1, one, localeCode))
          if (onRemoved) onRemoved()
          else router?.navigate(resource.paths.list())
        }}
      />
      <div data-slot="resource-detail-body" className="@container min-w-0">
        <div className="flex min-w-0 flex-col gap-section @3xl:flex-row @3xl:items-start">
          <div className="flex min-w-0 flex-1 flex-col gap-section">
            {tabsLead ? null : values}
            {related}
            {hasSide ? null : audit}
          </div>
          {hasSide ? (
            <aside
              data-slot="resource-detail-aside"
              aria-label={one}
              className="flex min-w-0 flex-col gap-group @3xl:w-80 @3xl:shrink-0"
            >
              {tabsLead ? values : null}
              {aside ? nodeOf(aside(row)) : null}
              {audit}
            </aside>
          ) : null}
        </div>
      </div>
    </ResourceAgent>
  )
}

export { ResourceDetail }
export type { DetailTab, RecordSection, ResourceDetailProps }
