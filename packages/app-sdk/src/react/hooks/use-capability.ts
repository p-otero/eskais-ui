"use client"

import type { Capability, CapabilityState } from "../../capability/capability.ts"
import type { PermissionTarget } from "../../permissions/permissions.ts"
import { useDataLayer } from "../data-layer.tsx"

/**
 * Whether a feature is on for `subject`, and why not, for a button and its tooltip: the `DataLayer`'s session is asked
 * for the capability's `permission` first, then the capability, with its reason in the `DataLayer`'s locale.
 */
export function useCapability<S>(capability: Capability<S>, subject: S, target?: PermissionTarget): CapabilityState {
  const { session, i18n, labels } = useDataLayer()
  return capability.state(subject, { session, locale: i18n, notAllowed: labels.notAllowed, target })
}
