"use client"

import {
  ColumnKind,
  MobileSlot,
  parentFilter,
  permitted,
  type ResolvedColumn,
  type Resource,
  type View,
} from "@eskais/app-sdk"
import { useResourceLayer, useView } from "@eskais/app-sdk/react"
import { Fragment, useMemo, useState, type ReactNode } from "react"

import { ListItem } from "@/components/ui/list-item"
import { ResourceAgent } from "@/components/ui/resource-agent"
import { renderCell } from "@/components/ui/resource-cell"
import { rangeLabel, useCanRead, useResourceSource, viewPageController } from "@/components/ui/resource-kit"
import { ResourceListToolbar } from "@/components/ui/resource-list-toolbar"
import { useFilterSchema } from "@/components/ui/resource-filter-schema"
import { ResourceSummary } from "@/components/ui/resource-summary"
import { ResourceViewSelect } from "@/components/ui/resource-view-select"
import { ServerList } from "@/components/ui/server-list"
import { cn } from "@/lib/utils"
import { useNow } from "@/components/ui/use-now"

type ResourceListItem = {
  title: string
  description?: ReactNode
  meta?: ReactNode
  status?: ReactNode
  avatar?: ReactNode
  /** At the end of the row, like a time. */
  trailing?: ReactNode
  /** Buttons for the row, like a Revoke; they're the row's only controls when it doesn't open. */
  actions?: ReactNode
}

type ResourceListProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  view?: View<T, F, Id>
  filter?: Partial<F>
  item?: (row: T) => ResourceListItem
  /** Opening an item: the record's page by default; `false` for a resource with no page per record. */
  onItemOpen?: ((row: T) => void) | false
  /** Offers the saved views and presets: beside the filters, in their sheet on a narrow screen. Default true. */
  views?: boolean
  /**
   * A read-only list of the records, `ul` and `li`: no views picker, no search and items that don't open, for a short
   * list like the pending invitations under a form. Each item's `actions` stay its controls.
   */
  plain?: boolean
  className?: string
}

function isAmount(column: { kind: ColumnKind }) {
  return column.kind === ColumnKind.currency || column.kind === ColumnKind.number
}

/** A resource as cards that load as it scrolls, from the columns' `mobile` slots unless `item` says otherwise: the description's columns under the title, and the meta and status at the end. */
function ResourceList<T, Id, F>({
  resource: resourceProp,
  view: viewProp,
  filter,
  item,
  onItemOpen,
  views: viewsProp = true,
  plain = false,
  className,
}: ResourceListProps<T, Id, F>) {
  const views = viewsProp && !plain
  const { labels, localeCode: locale, session, router, resource } = useResourceLayer(resourceProp)
  const { view } = useView(resource, viewProp)
  const snapshot = view.getSnapshot()
  const scopeFilter = view.scopes.find((scope) => scope.id === snapshot.state.scope)?.filter
  const fixed = useMemo(
    () => ({ ...parentFilter(resource), ...view.options.baseFilter, ...scopeFilter, ...filter }),
    [resource, view, scopeFilter, filter],
  )
  const columns = permitted(resource.columns(), session, resource)
  const source = useResourceSource(
    resource,
    fixed,
    columns.flatMap((column) => (column.mobile === undefined || column.mobile === false ? [] : [column.key])),
  )
  const canRead = useCanRead()
  const schema = useFilterSchema(resource)
  const [controller] = useState(() => viewPageController(view, source))
  const now = useNow()
  const other = resource.label(2)
  const open =
    plain || onItemOpen === false
      ? undefined
      : (onItemOpen ??
        (router
          ? (row: T) => {
              router.navigate(resource.paths.record(row))
            }
          : undefined))
  const inSlot = (name: MobileSlot) => columns.filter((entry) => entry.mobile === name)
  const cell = (column: ResolvedColumn<T>, row: T) => renderCell(column, row, { labels, locale, now, canRead })
  const descriptionOf = (row: T) => {
    const [first, ...rest] = inSlot(MobileSlot.description)
    if (first === undefined) return resource.description(row)
    return [first, ...rest].map((column, index) => (
      <Fragment key={column.key}>
        {index > 0 ? " · " : null}
        {cell(column, row)}
      </Fragment>
    ))
  }
  const status = columns.find((entry) => entry.kind === ColumnKind.status)
  const endOf = (row: T) => {
    const figures = inSlot(MobileSlot.meta)
    if (figures.length === 0 && status === undefined) return undefined
    return (
      <span className="flex flex-col items-end gap-inline">
        {figures.map((column) => (
          <span
            key={column.key}
            className={cn(isAmount(column) && "text-body font-medium text-foreground tabular-nums")}
          >
            {cell(column, row)}
          </span>
        ))}
        {status ? cell(status, row) : null}
      </span>
    )
  }
  const card = (row: T): ResourceListItem =>
    item?.(row) ?? {
      title: resource.title(row),
      description: descriptionOf(row),
      trailing: endOf(row),
    }
  const picks = views && (view.presets.length > 0 || snapshot.views.length > 0)
  const toolbar = (
    <ResourceListToolbar
      resource={resource}
      views={picks ? <ResourceViewSelect view={view} snapshot={snapshot} /> : undefined}
    />
  )
  return (
    <ResourceAgent resource={resource} className={cn("gap-items", className)}>
      <ServerList
        aria-label={other}
        source={source}
        {...(plain ? {} : { filters: schema, toolbar })}
        controller={controller}
        renderSummary={(shown) => (
          <ResourceSummary resource={resource} summary={shown?.summary} loading={shown === undefined} totals />
        )}
        itemText={(row) => [resource.title(row), resource.description(row) ?? ""].join(" ").trim()}
        renderItem={(row) => {
          const shown = card(row)
          const id = resource.idKey(resource.idOf(row))
          return (
            <ListItem
              id={id}
              title={shown.title}
              subtitle={shown.description}
              meta={shown.meta}
              status={shown.status}
              leading={shown.avatar}
              trailing={shown.trailing}
              actions={shown.actions}
              {...(open
                ? {
                    onSelect: () => {
                      open(row)
                    },
                  }
                : {})}
            />
          )
        }}
        locale={locale}
        labels={{
          errorTitle: labels.errorTitle(other),
          retry: labels.retry,
          emptyTitle: labels.empty(other),
          noResults: labels.noResults,
          loading: labels.loading,
          refreshing: labels.controls.refreshing,
          range: rangeLabel(labels),
          loadMore: labels.loadMore,
          filters: () => labels.filters(other),
          searchPlaceholder: () => `${labels.search(other)}…`,
        }}
      />
    </ResourceAgent>
  )
}

export { ResourceList }
export type { ResourceListItem, ResourceListProps }
