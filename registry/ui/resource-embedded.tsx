"use client"

import {
  ColumnKind,
  type AnyResource,
  type DataLabels,
  type Relations,
  type ResolvedColumn,
  type Session,
  type StandardSchema,
} from "@eskais/app-sdk"
import { isListSchema, isNamedTo, RelationKind, schemaFields, valueAt } from "@eskais/app-sdk/blocks"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DescriptionDetails, DescriptionItem, DescriptionList, DescriptionTerm } from "@/components/ui/description-list"
import { renderCell } from "@/components/ui/resource-cell"
import { permitted } from "@/components/ui/resource-kit"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

type ResourceEmbeddedProps = {
  relations: Relations
  row: unknown
  /** A relation's title, the schema property's by default. */
  titleOf: (name: string) => string
  /** A subdocument field's label (`shipping.city`); the schema's by default. */
  labelOf?: (path: string) => string | undefined
  labels: DataLabels
  locale: string | undefined
  /**
   * The record's resource: its fields show as its `embeddedColumns` do, formatted like a table's columns (currency,
   * numbers, dates). Without it, as text.
   */
  resource?: AnyResource
  /** Whose view it is: what a field's `can` hides from the person is left out. */
  session?: Session | undefined
}

function plainColumns(
  name: string,
  schema: StandardSchema,
  labelOf: ((path: string) => string | undefined) | undefined,
): ResolvedColumn<unknown>[] {
  return schemaFields(schema).map((field) => ({
    key: field.key,
    label: labelOf?.(`${name}.${field.key}`) ?? field.label,
    kind: ColumnKind.text,
    hidden: false,
    field: field.kind,
  }))
}

/** A record's `embeds` on its page: a subdocument as a card of its fields, a list as a small table. */
function ResourceEmbedded({
  relations,
  row,
  titleOf,
  labelOf,
  labels,
  locale,
  resource,
  session,
}: ResourceEmbeddedProps) {
  const embedded = Object.entries(relations).flatMap(([name, relation]) =>
    relation.kind === RelationKind.embeds && (resource === undefined || isNamedTo(resource, name, session))
      ? [{ name, schema: relation.schema }]
      : [],
  )
  const options = { labels, reader: { session, locale: resource?.locale }, locale, parent: row }
  return embedded.map(({ name, schema }) => {
    const columns = permitted(
      resource ? resource.embeddedColumns(name) : plainColumns(name, schema, labelOf),
      session,
    ).filter((column) => !column.hidden)
    const value = valueAt(row, name)
    const title = titleOf(name)
    const list: readonly unknown[] = Array.isArray(value) ? value : []
    return (
      <Card key={name} data-slot="resource-embedded">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <CardContent>
          {isListSchema(schema) ? (
            <Table aria-label={title}>
              <TableHeader>
                <TableRow>
                  {columns.map((column) => (
                    <TableHead key={column.key} data-align={column.align} className="data-[align=end]:text-end">
                      {column.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((entry, index) => (
                  // oxlint-disable-next-line react/no-array-index-key -- an embedded list's entries have no id; each is its place
                  <TableRow key={index}>
                    {columns.map((column) => (
                      <TableCell key={column.key} data-align={column.align} className="data-[align=end]:text-end">
                        {renderCell(column, entry, options)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <DescriptionList layout="grid" labels={{ empty: labels.notSet }}>
              {columns.map((column) => (
                <DescriptionItem key={column.key}>
                  <DescriptionTerm>{column.label}</DescriptionTerm>
                  <DescriptionDetails>
                    {value === undefined || value === null ? null : renderCell(column, value, options)}
                  </DescriptionDetails>
                </DescriptionItem>
              ))}
            </DescriptionList>
          )}
        </CardContent>
      </Card>
    )
  })
}

export { ResourceEmbedded }
export type { ResourceEmbeddedProps }
