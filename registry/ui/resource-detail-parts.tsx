"use client"

import {
  ColumnKind,
  valueAt,
  type ActionTarget,
  type DataLabels,
  type ResolvedColumn,
  type Resource,
} from "@eskais/app-sdk"
import { useDataLayer, useResourceLayer } from "@eskais/app-sdk/react"
import { PencilIcon } from "lucide-react"
import type { ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { ResourceActionButton, type AnyAction } from "@/components/ui/resource-actions"
import { ResourceActionsMenu } from "@/components/ui/resource-actions-menu"

type ResourceDetailActionsProps = {
  /** In the resource's own words (`useLabels(resource)`). */
  labels: DataLabels
  actions: readonly AnyAction[]
  /** The id of the action shown as the main button. */
  primary: string | undefined
  target: ActionTarget<unknown>
  onEdit?: () => void
  onRemove?: () => void
}

/**
 * One main button, Edit, and the rest in a menu, the destructive ones last. Edit is the main button when there's no
 * `primary` or it can't run on this record: then it's in the menu, with why. A single safe action that can run is a
 * button when there's no `primary`, and so is Delete on a record without actions.
 */
function ResourceDetailActions({ labels, actions, primary, target, onEdit, onRemove }: ResourceDetailActionsProps) {
  const { session } = useDataLayer()
  const visible = actions.filter((action) => action.visibleFor(target, { session }))
  const main = visible.find((action) => action.id === primary && action.check(target, { session }) === true)
  const safe = visible.filter((action) => action !== main && !action.destructive)
  const only = primary === undefined && safe.length === 1 ? safe[0] : undefined
  const beside = only?.check(target, { session }) === true ? only : undefined
  const rest = visible.filter((action) => action !== main && action !== beside)
  return (
    <div className="flex flex-wrap items-center gap-items">
      {main ? <ResourceActionButton action={main} target={target} size="default" variant="default" /> : null}
      {onEdit ? (
        <Button variant={main ? "outline" : "default"} onClick={onEdit}>
          <PencilIcon />
          {labels.edit}
        </Button>
      ) : null}
      {beside ? <ResourceActionButton action={beside} target={target} size="default" variant="outline" /> : null}
      {visible.length === 0 && onRemove ? (
        <Button variant="outline" onClick={onRemove}>
          {labels.remove}
        </Button>
      ) : null}
      {visible.length > 0 && (rest.length > 0 || onRemove) ? (
        <ResourceActionsMenu
          label={labels.moreActions}
          variant="outline"
          actions={rest}
          target={target}
          onRemove={onRemove}
          removeLabel={labels.remove}
        />
      ) : null}
    </div>
  )
}

type ResourceAuditLineProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  row: T
  /** The fields the page shows already. */
  shown: readonly string[]
  cell: (column: ResolvedColumn<T>) => ReactNode
}

/** Who created and changed the record and when, in one quiet line. */
function ResourceAuditLine<T, Id, F>({ resource: resourceProp, row, shown, cell }: ResourceAuditLineProps<T, Id, F>) {
  const { labels, resource } = useResourceLayer(resourceProp)
  const { createdAt, createdBy, updatedAt, updatedBy } = resource.audit ?? {}
  const entries = (
    [
      [labels.audit.createdAt, createdAt],
      [labels.audit.createdBy, createdBy],
      [labels.audit.updatedAt, updatedAt],
      [labels.audit.updatedBy, updatedBy],
    ] as const
  ).flatMap(([term, key]) => {
    const value = key === undefined ? undefined : valueAt(row, key)
    return key === undefined || shown.includes(key) || value === undefined || value === null || value === ""
      ? []
      : [{ term, key }]
  })
  if (entries.length === 0) return null
  return (
    <dl
      data-slot="resource-detail-audit"
      className="flex flex-wrap gap-x-group gap-y-inline text-caption text-muted-foreground"
    >
      {entries.map(({ term, key }) => (
        <div key={key} className="flex gap-inline">
          <dt>{term}</dt>
          <dd>{cell({ key, label: term, kind: ColumnKind.datetime, hidden: false })}</dd>
        </div>
      ))}
    </dl>
  )
}

export { ResourceAuditLine, ResourceDetailActions }
