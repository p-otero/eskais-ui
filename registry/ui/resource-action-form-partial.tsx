"use client"

import type { ActionFormState } from "@eskais/app-sdk/react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"

function PartialNotice({ form, retry }: { form: ActionFormState<unknown, string | number>; retry: () => unknown }) {
  const partial = form.partial
  if (!partial) return null
  return (
    <Alert tone="warning" live data-slot="action-form-partial">
      <AlertDescription className="flex flex-wrap items-center gap-items">
        {partial.message}
        {partial.retryLabel === undefined ? null : (
          <Button type="button" size="sm" variant="outline" loading={form.isPending} onClick={() => void retry()}>
            {partial.retryLabel}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}

export { PartialNotice }
