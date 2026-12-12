"use client"

import { useEffect, useState, useSyncExternalStore } from "react"

import type { Locale } from "../../i18n/locale.ts"
import { isTenantMessages, type TenantCatalog, type TenantMessages } from "../../i18n/tenant-messages.ts"
import type { AnyTenant } from "../../tenant/tenant.ts"

export type UseTenantLocaleOptions = {
  /** The overrides the server rendered with (`nextTenantLocale(…).overrides`), so hydration matches. */
  initial?: TenantCatalog | undefined
}

const noSubscription = () => () => {}

/**
 * `base` with `tenant`'s overrides: `base` until they load, then the merged `Locale`; an `invalidate` loads them again.
 * Pass it to `DataLayer` as `locale`, inside the `LocaleProvider` that holds the app's languages.
 */
export function useTenantLocale(
  source: AnyTenant | TenantMessages | undefined,
  tenant: string | undefined,
  base: Locale,
  options: UseTenantLocaleOptions = {},
): Locale {
  const messages = source === undefined ? undefined : isTenantMessages(source) ? source : source.messages
  const [primed] = useState(() => {
    if (messages && tenant !== undefined && options.initial !== undefined)
      messages.prime(tenant, base.code, options.initial)
    return true
  })
  const read = () => (messages && tenant !== undefined && primed ? (messages.peek(tenant, base) ?? base) : base)
  const shown = useSyncExternalStore(messages ? messages.subscribe : noSubscription, read, read)
  useEffect(() => {
    if (messages && tenant !== undefined && shown === base) void messages.locale(tenant, base).catch(() => undefined)
  }, [messages, tenant, base, shown])
  return shown
}
