"use client"

import { isListSchema, RelationKind, schemaFields, valueAt, type DataLabels, type Relations } from "@eskais/app-sdk"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DescriptionDetails, DescriptionItem, DescriptionList, DescriptionTerm } from "@/components/ui/description-list"
import { textOf } from "@/components/ui/resource-cell"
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
}

/**
 * What a record keeps inside it (`embeds`), on its page: a subdocument as a card of its fields, a list as a small
 * table. One that's empty says so.
 */
function ResourceEmbedded({ relations, row, titleOf, labelOf, labels, locale }: ResourceEmbeddedProps) {
  const embedded = Object.entries(relations).flatMap(([name, relation]) =>
    relation.kind === RelationKind.embeds ? [{ name, schema: relation.schema }] : [],
  )
  return embedded.map(({ name, schema }) => {
    const fields = schemaFields(schema).map((field) => ({
      ...field,
      label: labelOf?.(`${name}.${field.key}`) ?? field.label,
    }))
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
                  {fields.map((field) => (
                    <TableHead key={field.key}>{field.label}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((entry, index) => (
                  // oxlint-disable-next-line react/no-array-index-key -- an embedded list's entries have no id; each is its place
                  <TableRow key={index}>
                    {fields.map((field) => (
                      <TableCell key={field.key}>{textOf(valueAt(entry, field.key), locale)}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <DescriptionList layout="grid" labels={{ empty: labels.notSet }}>
              {fields.map((field) => (
                <DescriptionItem key={field.key}>
                  <DescriptionTerm>{field.label}</DescriptionTerm>
                  <DescriptionDetails>{textOf(valueAt(value, field.key), locale)}</DescriptionDetails>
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
