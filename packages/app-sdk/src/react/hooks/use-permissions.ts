"use client"

import { canContextOf, type PermissionName } from "../../permissions/permissions.ts"
import { useDataLayer } from "../data-layer.tsx"

/** Whether the signed-in person holds `permission`, as `GET /me` sent it: false with no one signed in. */
export function usePermission(permission: PermissionName): boolean {
  const { session } = useDataLayer()
  return canContextOf(session).has(permission)
}
