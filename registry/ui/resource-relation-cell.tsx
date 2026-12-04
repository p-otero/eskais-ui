"use client"

import { RelationKind, valueAt, type AnyResource, type DataLabels, type ResolvedRelation } from "@eskais/app-sdk"
import { useLocalized } from "@eskais/app-sdk/react"
import type { MouseEvent, ReactNode } from "react"

import { Badge } from "@/components/ui/badge"
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card"
import { isRecord } from "@/lib/narrow"

/** Where a record's page is, and how to go there without a reload. */
type RelationLink = (path: string) => { href: string; follow: () => void }

type RelationCellOptions = {
  labels: DataLabels
  /** Names the link for people and agents: "Customer: Acme". */
  columnLabel: string
  link?: RelationLink | undefined
  /** Whether the session may read the related resource; without it the cell shows the id. */
  readable: boolean
}

const isPlainClick = (event: MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

function RelatedRecord({
  target,
  record,
  id,
  options,
}: {
  target: AnyResource
  record: unknown
  id: unknown
  options: RelationCellOptions
}) {
  const title = target.title(record)
  const description = target.description(record)
  const to = id === undefined || id === null ? undefined : options.link?.(target.paths.detail(id))
  if (!to) return title
  return (
    <HoverCard>
      <HoverCardTrigger
        href={to.href}
        aria-label={`${options.columnLabel}: ${title}`}
        data-slot="resource-relation-link"
        onClick={(event) => {
          if (!isPlainClick(event)) return
          event.preventDefault()
          to.follow()
        }}
      >
        {title}
      </HoverCardTrigger>
      <HoverCardContent data-slot="resource-relation-preview">
        <p className="font-medium">{title}</p>
        {description === undefined ? null : <p className="text-muted-foreground">{description}</p>}
        <RelatedName target={target} />
      </HoverCardContent>
    </HoverCard>
  )
}

function RelatedName({ target }: { target: AnyResource }) {
  return <p className="text-caption text-muted-foreground">{useLocalized(target).label(1)}</p>
}

/**
 * A relation's cell: the related record's title, a link to its page with a preview on hover (`belongsTo`), or its
 * records' titles (`manyToMany`). Before they're read, or when the session can't read them, the ids.
 */
function renderRelation<T>(relation: ResolvedRelation, row: T, options: RelationCellOptions): ReactNode {
  const target = relation.target()
  const shown = valueAt(row, relation.name)
  const ids = valueAt(row, relation.key)
  if (relation.kind === RelationKind.manyToMany) {
    const records: readonly unknown[] = options.readable && Array.isArray(shown) ? shown : []
    const idList: readonly unknown[] = Array.isArray(ids) ? ids : []
    const titles = records.length > 0 ? records.map((record) => target.title(record)) : idList.map(String)
    if (titles.length === 0) return <span className="text-muted-foreground">{options.labels.notSet}</span>
    return (
      <span className="flex flex-wrap gap-inline" aria-label={`${options.columnLabel}: ${titles.join(", ")}`}>
        {titles.map((title) => (
          <Badge key={title} variant="secondary">
            {title}
          </Badge>
        ))}
      </span>
    )
  }
  if (options.readable && isRecord(shown) && Object.keys(shown).length > 0) {
    const own: unknown = target.idOf(shown)
    return <RelatedRecord target={target} record={shown} id={own ?? ids} options={options} />
  }
  if (ids === undefined || ids === null || ids === "")
    return <span className="text-muted-foreground">{options.labels.notSet}</span>
  return String(ids)
}

export { renderRelation }
export type { RelationCellOptions, RelationLink }
