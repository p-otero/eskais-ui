"use client"

import { defineView, ResourceAction, DecisionKind, type ListableResource, type Text } from "@eskais/app-sdk"
import { useErrorText, useResourceLayer, useResourceList } from "@eskais/app-sdk/react"
import { useId, useState } from "react"

import { ErrorState } from "@/components/ui/error-state"
import { Link } from "@/components/ui/link"
import { LoadingState } from "@/components/ui/loading-state"
import { useRecordLink, useResolveText } from "@/components/ui/resource-kit"
import { cn } from "@/lib/utils"

type RelatedListProps<T, Id, F> = {
  resource: ListableResource<T, Id, F>
  /** The section's heading: "Recent orders". */
  title: Text
  /** Which records: `{ customer_id: row.id }`, by the resource's filters. */
  filter: Partial<F>
  /** How many, in the resource's `defaultSort`. */
  size: number
  headingLevel?: 2 | 3
  className?: string
}

/** The first few records that match, under a heading, each a link to its page: a customer's latest orders. */
function RelatedList<T, Id, F>({
  resource: resourceProp,
  title,
  filter,
  size,
  headingLevel = 2,
  className,
}: RelatedListProps<T, Id, F>) {
  const { labels, session, errors, resource } = useResourceLayer(resourceProp)
  const text = useResolveText()
  const errorText = useErrorText()
  const link = useRecordLink(resource)
  const headingId = useId()
  const [view] = useState(() => defineView(resource, { size, url: false }))
  const readable = resource.check(ResourceAction.list, undefined, { session }).kind === DecisionKind.allowed
  const { rows, isLoading, error, refetch } = useResourceList(resource, { view, filter, enabled: readable })
  if (!readable) return null
  const Heading = `h${headingLevel}` as const
  const other = resource.label(2)
  return (
    <section
      data-slot="resource-related-list"
      aria-labelledby={headingId}
      className={cn("flex min-w-0 flex-col gap-items", className)}
    >
      <Heading id={headingId} className="text-title">
        {text(title)}
      </Heading>
      {isLoading ? (
        <LoadingState label={labels.loading} size="inline" />
      ) : error !== undefined && rows.length === 0 ? (
        <ErrorState
          size="inline"
          title={labels.errorTitle(other)}
          message={errorText(errors.classify(error))}
          onRetry={refetch}
          labels={{ retry: labels.retry }}
        />
      ) : rows.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">{labels.empty(other)}</p>
      ) : (
        <ul className="flex flex-col gap-items text-body">
          {rows.map((row) => {
            const to = link?.(row)
            const name = resource.title(row)
            return (
              <li key={resource.idKey(resource.idOf(row))}>
                {to === undefined ? (
                  name
                ) : (
                  <Link href={to.href} onFollow={to.follow}>
                    {name}
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export { RelatedList }
export type { RelatedListProps }
