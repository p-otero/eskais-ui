"use client"

import { useEffect, useEffectEvent } from "react"

import type { AppError, Reauthenticate } from "../../errors/define-errors.ts"
import { useDataLayer } from "../data-layer.tsx"

/**
 * While mounted, calls that fail with `unauthorized` or `session-expired` wait for `handler`, and run again once it
 * resolves `true`. An inline `handler` keeps its place: the latest one runs.
 */
export function useReauthenticate(handler: Reauthenticate) {
  const { errors } = useDataLayer()
  const latest = useEffectEvent((error: AppError) => handler(error))
  useEffect(() => errors.onReauthenticate((error) => latest(error)), [errors])
}
