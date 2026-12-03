"use client"

import {
  ActionScope,
  ActionTargetKind,
  actionsOf,
  ColumnKind,
  RelationKind,
  ResourceAction,
  ServiceErrorKind,
  TargetKind,
  type AnyResource,
  type ResolvedColumn,
  type Resource,
} from "@eskais/app-sdk"
import { useDataLayer, useResource, useResourceMutations } from "@eskais/app-sdk/react"
import { useState, useSyncExternalStore, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DescriptionDetails, DescriptionItem, DescriptionList, DescriptionTerm } from "@/components/ui/description-list"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { LoadingState } from "@/components/ui/loading-state"
import { PageHeader } from "@/components/ui/page-header"
import { ResourceActionAgent, ResourceActionButton, type AnyAction } from "@/components/ui/resource-actions"
import { ResourceAgent } from "@/components/ui/resource-agent"
import { renderCell } from "@/components/ui/resource-cell"
import { reasonOf, useCanRead, useRelationLink } from "@/components/ui/resource-kit"
import { ResourceEmbedded } from "@/components/ui/resource-embedded"
import { ResourceRelatedRows } from "@/components/ui/resource-related-rows"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { useNow } from "@/components/ui/use-now"

const noTabs: readonly never[] = []
const noSubscribe = () => () => {}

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

type DetailSection = { id: string; title?: string; fields: readonly string[] }

type DetailTab<T> = { id: string; label: string; content: (row: T) => ReactNode }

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
  className?: string
}

/**
 * A record's page: its title and status, actions (edit, the record's own, delete), its properties in
 * `DescriptionList`s, tabs, and when it was created and changed. A record that doesn't exist and one the session
 * can't see get states of their own.
 */
function ResourceDetail<T, Id, F>({
  resource,
  id,
  actions: actionsProp,
  sections,
  tabs = noTabs,
  onEdit,
  onRemoved,
  headingLevel = 1,
  className,
}: ResourceDetailProps<T, Id, F>) {
  const { labels, locale, session, router } = useDataLayer()
  const columns = resource.columns()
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
  const pathname = useSyncExternalStore(
    router ? router.subscribe : noSubscribe,
    () => router?.location().pathname ?? "",
    () => router?.location().pathname ?? "",
  )
  const routedTab = resource.match(pathname)?.tab
  const [ownTab, setOwnTab] = useState<string | undefined>()
  const one = resource.label(1)
  if (record.isLoading) return <LoadingState label={labels.loading} />
  const row = record.row
  if (record.error || row === undefined) {
    const forbidden = record.error?.kind === ServiceErrorKind.forbidden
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
    const related = relation.target()
    if (!canRead(related)) return []
    return [relatedTab<T>(name, relation.label ?? related.label(2), related, relation.foreignKey, id)]
  })
  const allTabs = [...tabs, ...relatedTabs]
  const routed = (tab: string) => relatedTabs.some((entry) => entry.id === tab)
  const currentTab = routedTab ?? ownTab ?? allTabs[0]?.id
  const chooseTab = (tab: string) => {
    if (router && routed(tab)) router.navigate(resource.paths.tab(id, tab), { replace: true })
    else {
      setOwnTab(tab)
      if (router && routedTab !== undefined) router.navigate(resource.paths.detail(id), { replace: true })
    }
  }
  const title = resource.title(row)
  const edit = onEdit ?? (router ? () => router.navigate(resource.paths.edit(id)) : undefined)
  const canEdit = reasonOf(resource.check(ResourceAction.update, row, session, labels.notAllowed))
  const canRemove = reasonOf(resource.check(ResourceAction.remove, row, session, labels.notAllowed))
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
      <PageHeader
        title={title}
        eyebrow={one}
        headingLevel={headingLevel}
        description={resource.description(row)}
        actions={
          <div className="flex flex-wrap items-center gap-items">
            {status ? cell(status) : null}
            {edit && canEdit === undefined ? (
              <Button variant="outline" size="sm" onClick={() => edit(row)}>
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
      {groups.map((section) => (
        <Card key={section.id}>
          {section.title === undefined ? null : (
            <CardHeader>
              <CardTitle>{section.title}</CardTitle>
            </CardHeader>
          )}
          <CardContent>
            <DescriptionList layout="grid" labels={{ empty: labels.notSet }}>
              {section.fields.map((key) => {
                const column = columns.find((entry) => entry.key === key) ?? {
                  key,
                  label: key,
                  kind: ColumnKind.text,
                  hidden: false,
                }
                return (
                  <DescriptionItem key={key}>
                    <DescriptionTerm>{column.label}</DescriptionTerm>
                    <DescriptionDetails>{cell(column)}</DescriptionDetails>
                  </DescriptionItem>
                )
              })}
            </DescriptionList>
          </CardContent>
        </Card>
      ))}
      <ResourceEmbedded
        relations={resource.relations}
        row={row}
        titleOf={(name) => resource.properties().find((property) => property.key === name)?.title ?? name}
        labels={labels}
        locale={locale}
      />
      {allTabs.length > 0 ? (
        <Tabs value={currentTab} onValueChange={(tab) => chooseTab(String(tab))}>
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
      {own.map((action) => (
        <ResourceActionAgent key={action.id} action={action} resource={resource} />
      ))}
    </ResourceAgent>
  )
}

export { ResourceDetail }
export type { DetailSection, DetailTab, ResourceDetailProps }
