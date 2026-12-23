import type { ActionTarget, AnyAction } from "@eskais/app-sdk"

import { targetRow } from "@/components/ui/resource-kit"

// Spec: what a person confirms names the record, "Refund: A-1", so an agent's confirmation says which one it acts on.
function confirmText(action: AnyAction, target: ActionTarget<unknown>): string {
  const row = targetRow(target)
  const label = action.labelFor(row)
  const described = action.confirmFor(target)?.description
  if (described !== undefined) return described
  const title = row === undefined ? "" : (action.options.resource?.title(row) ?? "")
  return title === "" ? label : `${label}: ${title}`
}

export { confirmText }
