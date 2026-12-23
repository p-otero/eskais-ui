import { DecisionKind } from "@eskais/app-sdk"
import { DraftPersist } from "@eskais/app-sdk/features"
import { useDraft } from "@eskais/app-sdk/features/react"
import { useEffect, useState } from "react"

/** A project's unsent update, kept in this browser and put back on the next visit. */
export function useUpdateDraft(id: string) {
  const [text, setText] = useState("")
  const { draft, stored } = useDraft<{ text: string }>({ key: `projects:update:${id}`, persist: DraftPersist.local })
  useEffect(() => {
    if (stored !== undefined && draft?.checkRestore().kind === DecisionKind.allowed)
      setText(draft.restore().values.text)
  }, [stored, draft])
  const change = (next: string) => {
    setText(next)
    if (next === "") draft?.discard()
    else void draft?.save({ text: next })
  }
  return [text, change] as const
}
