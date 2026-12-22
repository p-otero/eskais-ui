import { DraftPersist, FlushOn, type DraftOptions } from "@eskais/app-sdk/features"
import { type Resource } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"

import { PageLayout } from "@/components/ui/page-layout"
import { ResourceForm } from "@/components/ui/resource-form"

const draft: Omit<DraftOptions, "key"> = {
  guard: true,
  persist: DraftPersist.local,
  flushOn: [FlushOn.routeChange, FlushOn.back, FlushOn.pagehide, FlushOn.sessionEnd],
}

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
