"use client"

import type { Capability, CapabilityState } from "../../capability/capability.ts"
import { isRecord } from "../../core/guards.ts"
import type { PermissionTarget } from "../../permissions/permissions.ts"
import { useDataLayer } from "../data-layer.tsx"

export type CapabilityHookOptions = {
  /** What the capability's `permission` is asked about. */
  target?: PermissionTarget | undefined
}

const isHookOptions = (value: unknown): value is CapabilityHookOptions => isRecord(value) && "target" in value

/** Asks the session for the capability's `permission` first; the reason is in the `DataLayer`'s locale. */
export function useCapability<S>(
  capability: Capability<S>,
  subject: S,
  options?: CapabilityHookOptions,
): CapabilityState
/** @deprecated Pass `{ target }`. */
export function useCapability<S>(capability: Capability<S>, subject: S, target: PermissionTarget): CapabilityState
export function useCapability<S>(
  capability: Capability<S>,
  subject: S,
  given?: CapabilityHookOptions | PermissionTarget,
): CapabilityState {
  const { session, i18n, labels } = useDataLayer()
  const target = isHookOptions(given) ? given.target : given
  return capability.state(subject, { session, locale: i18n, notAllowed: labels.notAllowed, target })
}
