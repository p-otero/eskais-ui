"use client"

import { useMemo } from "react"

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

/**
 * Whether the `DataLayer`'s session allows an operation, on a resource and a row: `usePermission(Op.approve,
 * { resource: orders, row })`. A refusal carries its reason, or the catalog's "not allowed".
 */
export function usePermission(operation: RegisteredOperation, target: PermissionTarget = {}): Allowed {
  const { session, labels } = useDataLayer()
  return allows(session, operation, target, labels.notAllowed)
}

/**
 * The session a server made, rebuilt in the browser from its payload (`sessionPayload(session)` in a server
 * component): the same rules over the same claims, so both answer alike. `null` is nobody.
 */
export function usePermissionSession<Ops extends Operations, Claims, User>(
  permissions: Permissions<Ops, Claims>,
  payload: SessionPayload<User, Claims> | null,
  locale?: Locale,
): PermissionSession<User, Claims> | undefined {
  return useMemo(
    () => (payload === null ? undefined : permissions.session({ ...payload, locale })),
    [permissions, payload, locale],
  )
}
