"use client"

import { fromNextIntl, localPreferences, type SessionPayload } from "@eskais/app-sdk"
import { useNextRouter } from "@eskais/app-sdk/next"
import { DataLayer, usePermissionSession, useRoutedNav } from "@eskais/app-sdk/react"
import { useRouter } from "next/navigation"
import { useLocale, useTimeZone, useTranslations } from "next-intl"
import { useMemo, useState, type ReactNode } from "react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavIdleTimeout } from "@/components/ui/nav-idle-timeout"
import { NavShell } from "@/components/ui/nav-shell"
import { createDataClient } from "@/components/ui/server-data"
import { ToastStack } from "@/components/ui/toast"

import { DensityScope } from "./density-scope"
import { LanguageSwitch } from "./language-switch"
import { nav } from "./nav"
import { errors } from "./errors"
import { permissions, type Claims, type Role, type User } from "./permissions"
import { RoleSwitch } from "./role-switch"
import { signOut } from "./sign-out"

const minute = 60_000

function AdminShell({ role, children }: { role: Role; children: ReactNode }) {
  const routed = useRoutedNav(nav)
  const router = useRouter()
  const t = useTranslations("app.shell")
  const labels = {
    sidebar: t("sidebar"),
    mobileNav: t("mobileNav"),
    openSearch: t("openSearch"),
    palette: t("palette"),
    search: t("search"),
    empty: t("empty"),
    more: t("more"),
    skipToContent: t("skipToContent"),
    openNavigation: t("openNavigation"),
    closeNavigation: t("closeNavigation"),
    collapseSidebar: t("collapseSidebar"),
    expandSidebar: t("expandSidebar"),
  }
  return (
    <NavShell
      nav={routed}
      brand={<span className="text-title-sm">Backoffice</span>}
      storageKey="next-example-sidebar"
      labels={labels}
      actions={
        <div className="flex items-center gap-items">
          <RoleSwitch role={role} />
          <LanguageSwitch />
        </div>
      }
      documentTitle={false}
    >
      <div className="flex flex-col gap-group p-inset-surface">
        <NavBreadcrumb nav={routed} />
        {children}
      </div>
      <NavIdleTimeout
        after={5 * minute}
        warnFor={minute}
        onIdle={async () => {
          await signOut()
          router.replace("/signed-out")
        }}
      />
    </NavShell>
  )
}

/**
 * The browser's side of the app: the query cache, the Next.js router, and the session rebuilt from the server's
 * payload, so the same permissions hide what the server would refuse.
 */
export function AdminProviders({ payload, children }: { payload: SessionPayload<User, Claims>; children: ReactNode }) {
  const router = useNextRouter()
  const [client] = useState(() => createDataClient())
  const [preferences] = useState(() => localPreferences("next-example"))
  const code = useLocale()
  const timeZone = useTimeZone()
  const t = useTranslations("eskais")
  const app = useTranslations("app")
  const locale = useMemo(
    () => fromNextIntl(t, { locale: code, ...(timeZone === undefined ? {} : { timeZone }) }),
    [t, code, timeZone],
  )
  const session = usePermissionSession(permissions, payload, locale)
  return (
    <DataLayer
      client={client}
      session={session}
      router={router}
      locale={locale}
      preferences={preferences}
      errors={errors}
    >
      <DensityScope>
        <AdminShell role={payload.claims.role}>{children}</AdminShell>
      </DensityScope>
      <ToastStack labels={{ close: app("close") }} />
    </DataLayer>
  )
}
