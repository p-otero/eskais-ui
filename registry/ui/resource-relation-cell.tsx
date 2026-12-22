"use client"

import type { ResolvedRelation } from "@eskais/app-sdk"
import { hiddenNamesOf, relatedIdOf, relatedTitleOf, RelationKind, valueAt } from "@eskais/app-sdk/blocks"
import { useLocalized } from "@eskais/app-sdk/react"

import { Badge } from "@/components/ui/badge"
import type { CellOptions } from "@/components/ui/field-format"
import type { FieldCellProps } from "@/components/ui/field-parts"
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card"
import { isPlainClick } from "@/components/ui/link-primitive"
import { isRecord, stringOf } from "@/lib/narrow"

type RelatedRecordProps = {
  target: ReturnType<ResolvedRelation["target"]>
  title: string
  description?: string | undefined
  id: unknown
  link: CellOptions["link"]
}

function RelatedRecord({ target, title, description, id, link }: RelatedRecordProps) {
  const to = id === undefined || id === null ? undefined : link?.(target.paths.detail(id))
  if (!to) return title
  return (
    <HoverCard>
      <HoverCardTrigger
        href={to.href}
        onClick={(event) => {
          if (!isPlainClick(event.nativeEvent)) return
          event.preventDefault()
          to.follow()
        }}
      >
        {title}
      </HoverCardTrigger>
      <HoverCardContent>
        <p className="font-medium">{title}</p>
        {description === undefined ? null : <p className="text-muted-foreground">{description}</p>}
        <RelatedName target={target} />
      </HoverCardContent>
    </HoverCard>
  )
}

function RelatedName({ target }: { target: ReturnType<ResolvedRelation["target"]> }) {
  return <p className="text-caption text-muted-foreground">{useLocalized(target).label(1)}</p>
}

const ids = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])

/**
 * A relation's cell: the related record's title, a link to its page with a preview on hover (`belongsTo`), or its
 * records' titles (`manyToMany`). Before they're read, or when the session can't read them, the ids. A session that
 * may not see the field that names them reads "Hidden" for each, with the link if it may open the record.
 */
function RelationCell({ text, row, column, options }: FieldCellProps) {
  const { relation } = column
  if (relation === undefined || column.relationPath !== undefined) return text
  const target = relation.target()
  const readable = options.canRead?.(target) ?? true
  const shown = valueAt(row, relation.name)
  const id = relatedIdOf(relation, row)
  const hidden = hiddenNamesOf(column, row, options.reader)
  const link = column.link === false ? undefined : options.link
  const empty = <span className="text-muted-foreground">{column.empty ?? options.labels.notSet}</span>
  if (relation.kind === RelationKind.manyToMany) {
    const records = readable ? ids(shown).filter(isRecord) : []
    const titles =
      hidden ??
      (records.length > 0
        ? records.map((record) => relatedTitleOf(relation, record, options.reader))
        : ids(id).map(String))
    if (titles.length === 0) return empty
    return (
      <span className="flex flex-wrap gap-inline" aria-label={`${column.label}: ${titles.join(", ")}`}>
        {titles.map((title, index) => (
          <Badge key={stringOf(ids(id)[index] ?? title)} variant="secondary">
            {title}
          </Badge>
        ))}
      </span>
    )
  }
  const shared = { target, id, link: readable ? link : undefined }
  if (hidden?.[0] !== undefined) return <RelatedRecord {...shared} title={hidden[0]} />
  if (readable && isRecord(shown) && Object.keys(shown).length > 0) {
    const title = relatedTitleOf(relation, shown, options.reader)
    return <RelatedRecord {...shared} title={title} description={target.description(shown)} />
  }
  return id === undefined || id === null || id === "" ? empty : stringOf(id)
}

export { RelationCell }
