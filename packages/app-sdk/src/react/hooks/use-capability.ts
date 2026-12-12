"use client"

import type { Capability, CapabilityState } from "../../capability/capability.ts"
import type { PermissionTarget } from "../../permissions/permissions.ts"
import { useDataLayer } from "../data-layer.tsx"

export type UseCapabilityOptions = {
  /** What the capability's `requires` is asked about. */
  target?: PermissionTarget | undefined
}

/** Asks the session for the capability's `requires` first; the reason is in the `DataLayer`'s locale. */
export function useCapability<S>(
  capability: Capability<S>,
  subject: S,
  { target }: UseCapabilityOptions = {},
): CapabilityState {
  const { session, locale, labels } = useDataLayer()
  return capability.state(subject, { session, locale, notAllowed: labels.notAllowed, target })
}
