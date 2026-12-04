"use client"

import { useEffect } from "react"

import type { Reauthenticate } from "../../errors/define-errors.ts"
import { useDataLayer } from "../data-layer.tsx"

/**
 * While mounted, calls that fail with `unauthorized` or `session-expired` wait for `handler`, and run again once it
 * resolves `true`.
 */
export function useReauthenticate(handler: Reauthenticate) {
  const { errors } = useDataLayer()
  useEffect(() => errors.onReauthenticate(handler), [errors, handler])
}
