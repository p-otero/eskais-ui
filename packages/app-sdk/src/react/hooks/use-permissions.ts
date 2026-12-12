"use client"

import { use, useMemo } from "react"

import type { Allowed } from "../../core/refusal.ts"
import type { Locale } from "../../i18n/locale.ts"
import {
  allows,
  type Operations,
  type Permissions,
  type PermissionSession,
  type PermissionTarget,
  type RegisteredOperation,
  type SessionPayload,
} from "../../permissions/permissions.ts"
import { useDataLayer } from "../data-layer.tsx"
import { LocaleContext } from "../locale.tsx"

/** A refusal carries its reason, or the catalog's `notAllowed`. */
export function usePermission(operation: RegisteredOperation, target: PermissionTarget = {}): Allowed {
  const { session, labels } = useDataLayer()
  return allows(session, operation, target, labels.notAllowed)
}

/**
 * Rebuilds a server's session from `sessionPayload(session)`, so both answer alike. `null` is nobody. Its refusals are
 * worded in `locale`, else the enclosing `LocaleProvider`'s, so the server and the browser render the same reason.
 */
export function usePermissionSession<Ops extends Operations, Claims, User>(
  permissions: Permissions<Ops, Claims>,
  payload: SessionPayload<User, Claims> | null,
  locale?: Locale,
): PermissionSession<User, Claims> | undefined {
  const words = locale ?? use(LocaleContext)?.locale
  return useMemo(
    () => (payload === null ? undefined : permissions.session({ ...payload, locale: words })),
    [permissions, payload, words],
  )
}
