import { DraftPersist, FlushOn, type DraftOptions, type Resource } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"

import { PageLayout } from "@/components/ui/page-layout"
import { ResourceForm } from "@/components/ui/resource-form"

// Spec: the edits outlive a closed tab, a route change and an idle sign-out, and leaving with unsaved changes asks first.
const draft: Omit<DraftOptions, "key"> = {
  guard: true,
  persist: DraftPersist.local,
  flushOn: [FlushOn.routeChange, FlushOn.back, FlushOn.pagehide, FlushOn.sessionEnd],
}

/**
 * An edit page whose `ResourceForm` keeps a guarded draft in this browser. It takes the resource lazily, since the
 * resource names it as its own edit screen. Not a client module: the resource calls it on the server too, and only
 * `NavScreen`, a client component, renders what it returns.
 */
export function guardedEditScreen<T, Id, F>(resourceOf: () => Resource<T, Id, F>) {
  return function GuardedEdit({ id }: { id: Id }) {
    const { router } = useDataLayer()
    const resource = resourceOf()
    const toDetail = () => router?.navigate(resource.paths.detail(id))
    return (
      <PageLayout>
        <ResourceForm resource={resource} id={id} draft={draft} onSaved={toDetail} onCancel={toDetail} />
      </PageLayout>
    )
  }
}
