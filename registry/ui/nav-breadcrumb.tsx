"use client"

import { resolveText, type AnyResource, type Nav, type TrailEntry } from "@eskais/app-sdk"
import { ScreenKind } from "@eskais/app-sdk"
import { dataLabelsOf } from "@eskais/app-sdk"
import { useDataLayer, useLabels, useNav, useResource } from "@eskais/app-sdk/react"
import { Fragment } from "react"

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"

function RecordTitle({ resource, id, fallback }: { resource: AnyResource; id: string; fallback: string }) {
  const row: unknown = useResource(resource, resource.parseId(id)).row
  return row === undefined ? fallback : resource.title(row)
}

function EntryLabel({ entry }: { entry: TrailEntry }) {
  const { locale } = useDataLayer()
  const resource = entry.item?.resource?.in(locale)
  const labels = useLabels(dataLabelsOf, resource)
  const label = resolveText(entry.label, locale)
  if (entry.screen === ScreenKind.create)
    return resource?.createLabel ?? labels.create(resource ? resource.label(1) : "")
  if (entry.screen === ScreenKind.edit) return labels.edit
  if (entry.record) return <RecordTitle resource={entry.record.resource} id={entry.record.id} fallback={label} />
  return label
}

type NavBreadcrumbProps<Route> = {
  nav: Nav<Route>
  /** Ends the trail with the current page, not a link, for a page whose title doesn't name it. Default false. */
  currentPage?: boolean
  className?: string
}

/**
 * The way back up from the current page, from the manifest, with a record's name where the path has its id:
 * `Customers › Acme S.L.` on that customer's edit page. Each step is a link that goes through the router. Nothing on a
 * top-level page, whose title already says where it is.
 */
function NavBreadcrumb<Route>({ nav, currentPage = false, className }: NavBreadcrumbProps<Route>) {
  const labels = useLabels(dataLabelsOf)
  const state = useNav(nav)
  if (state.trail.length < 2) return null
  const steps = currentPage ? state.trail : state.trail.slice(0, -1)
  return (
    <Breadcrumb aria-label={labels.breadcrumb} className={className}>
      <BreadcrumbList>
        {steps.map((entry, index) => {
          const last = currentPage && index === steps.length - 1
          return (
            <Fragment key={entry.id}>
              {index > 0 ? <BreadcrumbSeparator /> : null}
              <BreadcrumbItem>
                {last ? (
                  <BreadcrumbPage>
                    <EntryLabel entry={entry} />
                  </BreadcrumbPage>
                ) : (
                  <BreadcrumbLink
                    href={state.router.href(entry.to)}
                    onNavigate={() => {
                      state.router.navigate(entry.to)
                    }}
                  >
                    <EntryLabel entry={entry} />
                  </BreadcrumbLink>
                )}
              </BreadcrumbItem>
            </Fragment>
          )
        })}
      </BreadcrumbList>
    </Breadcrumb>
  )
}

export { NavBreadcrumb }
export type { NavBreadcrumbProps }
