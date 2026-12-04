"use client"

import { createSession, fromNextIntl, localPreferences } from "@eskais/app-sdk"
import { useNextRouter } from "@eskais/app-sdk/next"
import { DataLayer, useRoutedNav } from "@eskais/app-sdk/react"
import { useLocale, useTranslations } from "next-intl"
import { useMemo, useState, type ReactNode } from "react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavShell } from "@/components/ui/nav-shell"
import { createDataClient } from "@/components/ui/server-data"
import { ToastStack } from "@/components/ui/toast"

import { LanguageSwitch } from "./language-switch"
import { nav } from "./nav"
import { errors } from "./errors"
import { canFor, type User } from "./permissions"

function AdminShell({ children }: { children: ReactNode }) {
  const routed = useRoutedNav(nav)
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
      actions={<LanguageSwitch />}
      documentTitle={false}
    >
      <div className="flex flex-col gap-group p-inset-surface">
        <NavBreadcrumb nav={routed} />
        {children}
      </div>
    </NavShell>
  )
}

/** The browser's side of the app: the query cache, the Next.js router, the session from the server's user. */
export function AdminProviders({ user, children }: { user: User; children: ReactNode }) {
  const router = useNextRouter()
  const [client] = useState(() => createDataClient())
  const [preferences] = useState(() => localPreferences("next-example"))
  const code = useLocale()
  const t = useTranslations("eskais")
  const app = useTranslations("app")
  const locale = useMemo(() => fromNextIntl(t, { locale: code }), [t, code])
  const words = useMemo(
    () => ({ adminOnly: app("permissions.adminOnly"), readOnly: app("permissions.readOnly") }),
    [app],
  )
  const session = useMemo(() => createSession({ user, can: canFor(user.role, words) }), [user, words])
  return (
    <DataLayer
      client={client}
      session={session}
      router={router}
      locale={locale}
      preferences={preferences}
      errors={errors}
    >
      <AdminShell>{children}</AdminShell>
      <ToastStack labels={{ close: app("close") }} />
    </DataLayer>
  )
}
