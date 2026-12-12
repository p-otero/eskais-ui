"use client"

import {
  ActionScope,
  actionsOf,
  ActionTargetKind,
  ColumnKind,
  FormStage,
  permitted,
  refusalReason,
  RelationKind,
  ResourceAction,
  ResourceTab,
  ServiceErrorKind,
  TargetKind,
  type AnyResource,
  type ResolvedColumn,
  type Resource,
} from "@eskais/app-sdk"
import { useResource, useResourceLayer, useResourceMutations } from "@eskais/app-sdk/react"
import {
  isValidElement,
  lazy,
  Suspense,
  useCallback,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from "react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DescriptionDetails, DescriptionItem, DescriptionList, DescriptionTerm } from "@/components/ui/description-list"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { LoadingState } from "@/components/ui/loading-state"
import { PageHeader } from "@/components/ui/page-header"
import { ResourceActionAgent } from "@/components/ui/resource-action-agent"
import { ResourceActionButton, type AnyAction } from "@/components/ui/resource-actions"
import { ResourceAgent } from "@/components/ui/resource-agent"
import { renderCell } from "@/components/ui/resource-cell"
import { useCanRead, useRelationLink } from "@/components/ui/resource-kit"
import { ResourceEmbedded } from "@/components/ui/resource-embedded"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceRecord } from "@/components/ui/resource-record"
import { ResourceRelatedRows } from "@/components/ui/resource-related-rows"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { useNow } from "@/components/ui/use-now"

const noTabs: readonly never[] = []
const noUnsubscribe = () => {}

// Perf: the timeline loads when its tab opens, so a record page doesn't carry it.
const ResourceHistory = lazy<ComponentType<{ resource: AnyResource; id: unknown; row: unknown }>>(() =>
  import("@/components/ui/resource-history").then((module) => ({ default: module.ResourceHistory })),
)

function relatedTab<T>(
  id: string,
  label: string,
  resource: AnyResource,
  foreignKey: string,
  parentId: unknown,
): DetailTab<T> {
  return {
    id,
    label,
    content: () => <ResourceRelatedRows resource={resource} foreignKey={foreignKey} parentId={parentId} />,
  }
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

type DetailSection = { id: string; title?: string; fields: readonly string[] }

type DetailTab<T> = { id: string; label: string; content: (row: T) => ReactNode }

function isNode(value: unknown): value is ReactNode {
  return (
    value === null ||
    value === undefined ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    isValidElement(value) ||
    Symbol.iterator in value
  )
}

function nodeOf(value: unknown): ReactNode {
  return isNode(value) ? value : null
}

type ResourceDetailProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  id: Id
  actions?: readonly AnyAction[]
  sections?: readonly DetailSection[]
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
 * A record's page. The resource's `detail` adds sections, a side column and tabs, before its `hasMany` tabs, each on
 * its own path. A record that doesn't exist and one the session can't see get states of their own.
 */
function ResourceDetail<T, Id, F>({
  resource: resourceProp,
  id,
  actions: actionsProp,
  sections,
  tabs = noTabs,
  onEdit,
  onRemoved,
  headingLevel = 1,
  history = true,
  editable,
  className,
}: ResourceDetailProps<T, Id, F>) {
  const { labels, localeCode: locale, session, router, i18n, resource } = useResourceLayer(resourceProp)
  const columns = permitted(resource.columns(), session, resource)
  const status = columns.find((column) => column.kind === ColumnKind.status)
  const groups: readonly DetailSection[] = sections ?? [
    { id: "main", fields: columns.filter((column) => !column.hidden && column !== status).map((column) => column.key) },
  ]
  const shownPaths = groups.flatMap((section) => section.fields)
  const record = useResource(resource, id, { paths: shownPaths })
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
  const [ownTab, setOwnTab] = useState<string | undefined>()
  const one = resource.label(1)
  if (record.isLoading) return <LoadingState label={labels.loading} />
  const loaded = record.row
  const hidden = loaded !== undefined && resource.check(ResourceAction.get, loaded, { session }) !== true
  const row = hidden ? undefined : loaded
  if (record.error || row === undefined) {
    const forbidden = hidden || record.error?.kind === ServiceErrorKind.forbidden
    return (
      <Empty size="page" data-slot="resource-detail-missing">
        <EmptyHeader>
          <EmptyTitle>{forbidden ? labels.forbidden(one) : labels.notFound(one)}</EmptyTitle>
          {record.error && !forbidden && record.error.kind !== ServiceErrorKind.notFound ? (
            <EmptyDescription>{record.error.message}</EmptyDescription>
          ) : null}
        </EmptyHeader>
      </Empty>
    )
  }
  const cell = (column: ResolvedColumn<T>) => renderCell(column, row, { labels, locale, now, link, canRead })
  const relatedTabs: DetailTab<T>[] = Object.entries(resource.relations).flatMap(([name, relation]) => {
    if (relation.kind !== RelationKind.hasMany) return []
    const related = relation.target().in(i18n)
    if (!canRead(related)) return []
    return [relatedTab<T>(name, relation.label ?? related.label(2), related, relation.foreignKey, id)]
  })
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
  const audit = resource.audit
  const auditEntries = audit
    ? (
        [
          [labels.audit.createdAt, audit.createdAt],
          [labels.audit.createdBy, audit.createdBy],
          [labels.audit.updatedAt, audit.updatedAt],
          [labels.audit.updatedBy, audit.updatedBy],
        ] as const
      ).flatMap(([term, key]) => (key === undefined ? [] : [{ term, key }]))
    : []

  return (
    <ResourceAgent resource={resource} className={className}>
      {own.map((action) => (
        <ResourceActionAgent key={action.id} action={action} resource={resource} selection={() => target} />
      ))}
      <PageHeader
        title={title}
        eyebrow={one}
        headingLevel={headingLevel}
        description={resource.description(row)}
        actions={
          <div className="flex flex-wrap items-center gap-items">
            {status ? cell(status) : null}
            {edit && canEdit === undefined && !asForm ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  edit(row)
                }}
              >
                {labels.edit}
              </Button>
            ) : null}
            {own.map((action) => (
              <ResourceActionButton key={action.id} action={action} target={target} />
            ))}
            {canRemove === undefined ? (
              <ConfirmDialog
                tone="destructive"
                agentConfirm={labels.removeAgentConfirm(title)}
                title={labels.confirmRemove(title)}
                description={labels.confirmRemoveDescription}
                confirmLabel={labels.remove}
                labels={{ cancel: labels.cancel }}
                trigger={labels.remove}
                onConfirm={async () => {
                  await mutations.remove({ kind: TargetKind.ids, ids: [id] })
                  toast.success(labels.removed(1, one, locale))
                  if (onRemoved) onRemoved()
                  else router?.navigate(resource.paths.list())
                }}
              />
            ) : null}
          </div>
        }
      />
      <div data-slot="resource-detail-body" className="@container min-w-0">
        <div className="flex min-w-0 flex-col gap-section @3xl:flex-row">
          {asForm ? (
            <div data-slot="resource-detail-form" className="flex min-w-0 flex-1 flex-col gap-group">
              <ResourceForm resource={resource} id={id} />
              {ownSections.length > 0 ? <ResourceRecord resource={resource} row={row} sections={ownSections} /> : null}
            </div>
          ) : (
            <ResourceRecord
              resource={resource}
              row={row}
              sections={[...groups, ...resource.detail.sections]}
              className="flex-1"
            />
          )}
          {aside ? (
            <aside
              data-slot="resource-detail-aside"
              className="flex min-w-0 flex-col gap-group @3xl:w-80 @3xl:shrink-0"
            >
              {nodeOf(aside(row))}
            </aside>
          ) : null}
        </div>
      </div>
      <ResourceEmbedded
        resource={resource}
        relations={embedded}
        row={row}
        titleOf={(name) => resource.fieldLabel(name) ?? name}
        labelOf={(path) => resource.fieldLabel(path)}
        labels={labels}
        locale={locale}
      />
      {allTabs.length > 0 ? (
        <Tabs
          value={currentTab}
          onValueChange={(tab) => {
            chooseTab(String(tab))
          }}
        >
          <TabsList>
            {allTabs.map((tab) => (
              <TabsTab key={tab.id} value={tab.id}>
                {tab.label}
              </TabsTab>
            ))}
          </TabsList>
          {allTabs.map((tab) => (
            <TabsPanel key={tab.id} value={tab.id}>
              {tab.content(row)}
            </TabsPanel>
          ))}
        </Tabs>
      ) : null}
      {auditEntries.length > 0 ? (
        <DescriptionList
          layout="inline"
          labels={{ empty: labels.notSet }}
          data-slot="resource-detail-audit"
          className="text-body-sm"
        >
          {auditEntries.map((entry) => (
            <DescriptionItem key={entry.key}>
              <DescriptionTerm>{entry.term}</DescriptionTerm>
              <DescriptionDetails>
                {cell({ key: entry.key, label: entry.term, kind: ColumnKind.datetime, hidden: false })}
              </DescriptionDetails>
            </DescriptionItem>
          ))}
        </DescriptionList>
      ) : null}
    </ResourceAgent>
  )
}

export { ResourceDetail }
export type { DetailSection, DetailTab, ResourceDetailProps }
