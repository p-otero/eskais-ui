import type { Resource, View } from "@eskais/app-sdk"
import { parentFilter, pathsOf } from "@eskais/app-sdk/blocks"
import { useDataLayer } from "@eskais/app-sdk/react"
import { useMemo } from "react"

import { permitted, useResourceSource } from "@/components/ui/resource-kit"

/** What `ResourceList` draws of a resource: the columns the session may see, and its source under the view's scope. */
function useResourceCards<T, Id, F>(resource: Resource<T, Id, F>, view: View<T, F, Id>, filter?: Partial<F>) {
  const { session } = useDataLayer()
  const { scope: current } = view.getSnapshot().state
  const scopeFilter = view.scopes.find((scope) => scope.id === current)?.filter
  const fixed = useMemo(
    () => ({ ...parentFilter(resource), ...view.options.baseFilter, ...scopeFilter, ...filter }),
    [resource, view, scopeFilter, filter],
  )
  const columns = permitted(resource.columns(), session)
  const shown = columns.filter((column) => column.mobile !== undefined && column.mobile !== false)
  return { columns, source: useResourceSource(resource, fixed, pathsOf(shown)) }
}

export { useResourceCards }
