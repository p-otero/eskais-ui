"use client"

import { ColumnKind, MobileSlot, parentFilter, permitted, type Resource, type View } from "@eskais/app-sdk"
import { useResourceLayer, useView } from "@eskais/app-sdk/react"
import { useMemo, useState, type ReactNode } from "react"

import { ListItem } from "@/components/ui/list-item"
import { ResourceAgent } from "@/components/ui/resource-agent"
import { renderCell } from "@/components/ui/resource-cell"
import { rangeLabel, useCanRead, useResourceSource, viewPageController } from "@/components/ui/resource-kit"
import { useFilterSchema } from "@/components/ui/resource-filter-schema"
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
  /** Shows a compact picker of saved views and presets above the cards. Default true. */
  views?: boolean
  /**
   * A read-only list of the records, `ul` and `li`: no views picker, no search and items that don't open, for a short
   * list like the pending invitations under a form. Each item's `actions` stay its controls.
   */
  plain?: boolean
  className?: string
}

/** A resource as cards that load as it scrolls, from the columns' `mobile` slots unless `item` says otherwise. */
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
  const slot = (row: T, name: MobileSlot) => {
    const column = columns.find((entry) => entry.mobile === name)
    return column ? renderCell(column, row, { labels, locale, now, canRead }) : undefined
  }
  const status = (row: T) => {
    const column = columns.find((entry) => entry.kind === ColumnKind.status)
    return column ? renderCell(column, row, { labels, locale, now }) : undefined
  }
  const card = (row: T): ResourceListItem =>
    item?.(row) ?? {
      title: resource.title(row),
      description: slot(row, MobileSlot.description) ?? resource.description(row),
      meta: slot(row, MobileSlot.meta),
      status: status(row),
    }
  return (
    <ResourceAgent resource={resource} className={cn("gap-items", className)}>
      {views ? (
        <div data-slot="resource-list-views" className="flex flex-wrap items-center gap-items">
          <ResourceViewSelect view={view} snapshot={snapshot} />
        </div>
      ) : null}
      <ServerList
        aria-label={other}
        source={source}
        {...(plain ? {} : { filters: schema })}
        controller={controller}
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
          noResults: labels.empty(other),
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
