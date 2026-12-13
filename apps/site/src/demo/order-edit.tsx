import { DraftPersist, FlushOn, type DraftOptions, type Resource } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { UserPenIcon } from "lucide-react"
import { useState } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { PageLayout } from "@/components/ui/page-layout"
import { ResourceForm } from "@/components/ui/resource-form"

import type { Order } from "./schemas"
import { orderService } from "./services"
import { useText } from "./use-text"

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
    const { router } = useDataLayer()
    const text = useText()
    const [saved, setSaved] = useState(false)
    const resource = resourceOf()
    const toDetail = () => router?.navigate(resource.paths.detail(id))
    return (
      <PageLayout>
        <div className="flex flex-col gap-group">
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
          <ResourceForm resource={resource} id={id} draft={draft} onSaved={toDetail} onCancel={toDetail} />
        </div>
      </PageLayout>
    )
  }
}
