"use client"

import type { Resource, View, ViewOptions } from "@eskais/app-sdk"
import { useDataLayer, useResourceCount } from "@eskais/app-sdk/react"

import { Badge } from "@/components/ui/badge"
import { useResolveText } from "@/components/ui/resource-kit"
import { Tabs, TabsList, TabsTab } from "@/components/ui/tabs"

type ScopeTabListProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  view: View<T, F, Id>
  /** The scope the view is in. */
  scope: string | undefined
}

function ScopeTab<T, Id, F>({
  resource,
  view,
  scope,
}: Omit<ScopeTabListProps<T, Id, F>, "scope"> & { scope: NonNullable<ViewOptions<F>["scopes"]>[number] }) {
  const { localeCode: locale } = useDataLayer()
  const text = useResolveText()
  const count = useResourceCount(resource, { ...view.options.baseFilter, ...scope.filter }, {}).count
  return (
    <TabsTab value={scope.id}>
      {text(scope.label)}
      {scope.count === true && count !== undefined ? (
        <Badge variant="secondary">{new Intl.NumberFormat(locale).format(count)}</Badge>
      ) : null}
    </TabsTab>
  )
}

/** A view's scopes as tabs, each with its count when the scope asks for one: choosing one sets the view's scope. */
function ScopeTabList<T, Id, F>({ resource, view, scope: current }: ScopeTabListProps<T, Id, F>) {
  return (
    <Tabs value={current ?? null} onValueChange={(next) => view.setScope(next ?? undefined)}>
      <TabsList>
        {view.scopes.map((scope) => (
          <ScopeTab key={scope.id} resource={resource} view={view} scope={scope} />
        ))}
      </TabsList>
    </Tabs>
  )
}

export { ScopeTabList }
export type { ScopeTabListProps }
