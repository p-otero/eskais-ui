"use client"

import { useEffect } from "react"

import type { Reauthenticate } from "../../errors/define-errors.ts"
import { useDataLayer } from "../data-layer.tsx"

/**
 * Makes `handler` the way the person signs in again while the component is mounted: a re-login or MFA dialog that
 * resolves `true` once they did. Calls that failed with `unauthorized` or `session-expired` wait for it, then run again.
 */
export function useReauthenticate(handler: Reauthenticate) {
  const { errors } = useDataLayer()
  useEffect(() => errors.onReauthenticate(handler), [errors, handler])
}
