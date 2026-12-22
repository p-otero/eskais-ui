"use client"

import { dataLabelsOf } from "@eskais/app-sdk"
import { useDataLayer, useLabels } from "@eskais/app-sdk/react"
import { type useDraft } from "@eskais/app-sdk/features/react"
import { createParts } from "@ui-sdk/react/primitive"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { useFormInstance } from "@/components/ui/form"
import type { Values } from "@/components/ui/resource-form-values"
import { resourceDraft, type ResourceDraftHandle } from "@/components/ui/resource-primitive"
import { useResourceDraftSync } from "@/components/ui/use-resource-draft"
import { DecisionKind } from "@eskais/app-sdk"

const { Root: DraftRoot } = createParts(resourceDraft, { root: "div" })

function DraftControls({ draft, label }: { draft: ReturnType<typeof useDraft<Values>>; label: string }) {
  const { localeCode: locale } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const form = useFormInstance()
  useResourceDraftSync(draft.draft)
  const stored = draft.stored
  const restore = (): string | undefined => {
    const given = draft.draft
    if (given === undefined || given.checkRestore().kind !== DecisionKind.allowed) return labels.noDraft
    form.reset(given.restore().values, { keepDefaultValues: true })
    return undefined
  }
  const discard = (): string | undefined => {
    draft.draft?.discard()
    return undefined
  }
  const handle: ResourceDraftHandle = { restore, discard, refusal: labels.refusal }
  return (
    <DraftRoot handle={handle} aria-label={label} className="empty:absolute">
      {stored ? (
        <Alert tone="info">
          <AlertDescription className="flex flex-wrap items-center gap-items">
            {labels.draftFound(stored.savedAt, locale)}
            <Button size="sm" variant="outline" onClick={() => restore()}>
              {labels.restoreDraft}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => discard()}>
              {labels.discardDraft}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
    </DraftRoot>
  )
}

export { DraftControls }
