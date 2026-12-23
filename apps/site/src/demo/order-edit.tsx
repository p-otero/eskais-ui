import { DraftPersist, FlushOn, type DraftOptions } from "@eskais/app-sdk/features"
import { FormLayout, type Resource } from "@eskais/app-sdk"
import { useResource, useResourceLayer, useText } from "@eskais/app-sdk/react"
import { UserPenIcon } from "lucide-react"
import { useState } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout } from "@/components/ui/page-layout"
import { ResourceForm } from "@/components/ui/resource-form"

import type { Order } from "./schemas"
import { orderService } from "./services"

const draft: Omit<DraftOptions, "key"> = {
  guard: true,
  persist: DraftPersist.local,
  flushOn: [FlushOn.routeChange, FlushOn.back, FlushOn.pagehide, FlushOn.sessionEnd],
}

async function colleagueSaves(id: number) {
  const signal = new AbortController().signal
  const current = await orderService.get(id, { signal })
  await orderService.update(id, { total: current.total + 10 }, { signal })
}

/**
 * The order's edit page: a guarded draft that survives a reload and asks before leaving, and a button that plays the
 * colleague whose save makes this one an edit conflict. It takes the resource lazily, since the resource names it.
 */
export function orderEditScreen(resourceOf: () => Resource<Order, number>) {
  return function OrderEdit({ id }: { id: number }) {
    const { labels, router, resource } = useResourceLayer(resourceOf())
    const text = useText()
    const [saved, setSaved] = useState(false)
    const order = useResource(resource, id)
    const toDetail = () => router?.navigate(resource.paths.detail(id))
    return (
      <PageLayout variant="workspace" className="max-w-2xl">
        <div className="flex flex-col gap-section">
          <PageHeader
            title={labels.editRecord(order.row === undefined ? resource.label(1) : resource.title(order.row))}
          />
          <ResourceForm
            resource={resource}
            id={id}
            layout={FormLayout.grid}
            draft={draft}
            onSaved={toDetail}
            onCancel={toDetail}
          />
          <Alert
            tone="info"
            action={
              <Button
                variant="outline"
                size="sm"
                disabled={saved}
                onClick={() => void colleagueSaves(id).then(() => setSaved(true))}
              >
                <UserPenIcon />
                {text("demo.orderEdit.colleague")}
              </Button>
            }
          >
            <AlertDescription>
              {saved ? text("demo.orderEdit.colleagueSaved") : text("demo.orderEdit.hint")}
            </AlertDescription>
          </Alert>
        </div>
      </PageLayout>
    )
  }
}
