"use client"

import { resolveText, ResourceScreen, type AnyResource, type Nav, type TrailEntry } from "@eskais/app-sdk"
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
  const labels = useLabels(resource)
  const label = resolveText(entry.label, locale)
  if (entry.screen === ResourceScreen.create)
    return resource?.createLabel ?? labels.create(resource ? resource.label(1) : "")
  if (entry.screen === ResourceScreen.edit) return labels.edit
  if (entry.record) return <RecordTitle resource={entry.record.resource} id={entry.record.id} fallback={label} />
  return label
}

/**
 * The trail to the current page from the manifest, with a record's name where the path has its id:
 * `Customers › Acme S.L. › Edit`. Each step but the last is a link that goes through the router.
 */
function NavBreadcrumb<Route>({ nav, className }: { nav: Nav<Route>; className?: string }) {
  const { labels } = useDataLayer()
  const state = useNav(nav)
  if (state.trail.length === 0) return null
  return (
    <Breadcrumb aria-label={labels.breadcrumb} className={className}>
      <BreadcrumbList>
        {state.trail.map((entry, index) => {
          const last = index === state.trail.length - 1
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
