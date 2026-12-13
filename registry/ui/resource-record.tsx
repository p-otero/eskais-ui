"use client"

import { ColumnKind, permitted, type ResolvedColumn, type Resource } from "@eskais/app-sdk"
import { useResourceLayer } from "@eskais/app-sdk/react"
import { isValidElement, type ReactNode } from "react"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DescriptionDetails, DescriptionItem, DescriptionList, DescriptionTerm } from "@/components/ui/description-list"
import { renderCell } from "@/components/ui/resource-cell"
import { useCanRead, useRelationLink } from "@/components/ui/resource-kit"
import { useNow } from "@/components/ui/use-now"
import { cn } from "@/lib/utils"

type RecordSection<T> = { id: string; title?: string; fields?: readonly string[]; content?: (row: T) => unknown }

type ResourceRecordProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  row: T
  /** Cards of fields, or of content of their own. One card of `fields` by default. */
  sections?: readonly RecordSection<T>[]
  /** The fields of the default card: the resource's visible columns by default. */
  fields?: readonly string[]
  className?: string
}

const fieldsInOneColumn = 8

function listLayout(fields: readonly string[] | undefined) {
  return (fields?.length ?? 0) > fieldsInOneColumn ? "grid" : "inline"
}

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

/**
 * A record's values, formatted as the resource's columns show them, in cards of description lists: what a role that
 * can't edit sees in place of the form, and the body of a record's page.
 */
function ResourceRecord<T, Id, F>({
  resource: resourceProp,
  row,
  sections,
  fields,
  className,
}: ResourceRecordProps<T, Id, F>) {
  const { labels, localeCode: locale, session, resource } = useResourceLayer(resourceProp)
  const now = useNow()
  const link = useRelationLink()
  const canRead = useCanRead()
  const columns = permitted(resource.columns(), session, resource)
  const shown: readonly RecordSection<T>[] = sections ?? [
    { id: "main", fields: fields ?? columns.filter((column) => !column.hidden).map((column) => column.key) },
  ]
  const columnOf = (key: string): ResolvedColumn<T> => {
    const column = columns.find((entry) => entry.key === key)
    if (column === undefined)
      return { key, label: resource.fieldLabel(key) ?? key, kind: ColumnKind.text, hidden: false }
    return column.kind === ColumnKind.relativeTime ? { ...column, kind: ColumnKind.datetime } : column
  }
  return (
    <div data-slot="resource-record" className={cn("flex min-w-0 flex-col gap-group", className)}>
      {shown.map((section) => (
        <Card key={section.id} data-slot="resource-record-section">
          {section.title === undefined ? null : (
            <CardHeader>
              <CardTitle>{section.title}</CardTitle>
            </CardHeader>
          )}
          <CardContent>
            {section.content ? (
              nodeOf(section.content(row))
            ) : (
              <DescriptionList layout={listLayout(section.fields)} labels={{ empty: labels.notSet }}>
                {(section.fields ?? []).map((key) => {
                  const column = columnOf(key)
                  return (
                    <DescriptionItem key={key}>
                      <DescriptionTerm>{column.label}</DescriptionTerm>
                      <DescriptionDetails>
                        {renderCell(column, row, { labels, locale, now, link, canRead })}
                      </DescriptionDetails>
                    </DescriptionItem>
                  )
                })}
              </DescriptionList>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

export { nodeOf, ResourceRecord }
export type { RecordSection, ResourceRecordProps }
