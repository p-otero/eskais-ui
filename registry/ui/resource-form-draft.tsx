"use client"

import { isStoredDraft } from "@eskais/app-sdk"
import { useDataLayer, type useDraft } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { useFormInstance } from "@/components/ui/form"
import type { Values } from "@/components/ui/resource-form-values"
import { resourceDraft, type ResourceDraftHandle } from "@/components/ui/resource-primitive"
import { useResourceDraftSync } from "@/components/ui/use-resource-draft"

const { Root: DraftRoot } = createParts(resourceDraft, { root: "div" })

function DraftControls({ draft, label }: { draft: ReturnType<typeof useDraft<Values>>; label: string }) {
  const { labels, localeCode: locale } = useDataLayer()
  const form = useFormInstance()
  useResourceDraftSync(draft.draft)
  const stored = draft.stored
  const restore = (): string | undefined => {
    const found = draft.draft?.restore()
    if (found === undefined || !isStoredDraft(found)) return labels.noDraft
    form.reset(found.values, { keepDefaultValues: true })
    return undefined
  }
  const discard = (): string | undefined => {
    draft.draft?.discard()
    return undefined
  }
  const handle: ResourceDraftHandle = { restore, discard }
  return (
    <DraftRoot handle={handle} aria-label={label} data-slot="resource-form-draft">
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
