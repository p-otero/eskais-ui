"use client"

import { ActionTargetKind, LiveStatus, localPreferences, type SessionPayload } from "@eskais/app-sdk"
import { useNextRouter } from "@eskais/app-sdk/next"
import { AppTestHarness, DataLayer, useLive, usePermissionSession, useRoutedNav } from "@eskais/app-sdk/react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { useCallback, useState, type ReactNode } from "react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavIdleTimeout } from "@/components/ui/nav-idle-timeout"
import { NavJobs } from "@/components/ui/nav-jobs"
import { NavLocale } from "@/components/ui/nav-locale"
import { NavShell } from "@/components/ui/nav-shell"
import { NavSignOut } from "@/components/ui/nav-sign-in"
import { createDataClient } from "@/components/ui/server-data"
import { StatusPill } from "@/components/ui/status-pill"
import { ToastStack, toast } from "@/components/ui/toast"
import { Tone } from "@/lib/tone"

import { account } from "./account"
import { DensityScope } from "./density-scope"
import { jobs } from "./jobs"
import { ordersLive } from "./live"
import { nav } from "./nav"
import { errors } from "./errors"
import { permissions, type Claims, type Role, type User } from "./permissions"
import { RoleSwitch } from "./role-switch"

const minute = 60_000

function LiveOrders() {
  const live = useLive(ordersLive)
  const t = useTranslations("app.live")
  const tone =
    live.status === LiveStatus.live ? Tone.success : live.status === LiveStatus.error ? Tone.warning : Tone.neutral
  return (
    <StatusPill dot tone={tone} title={live.errorText}>
      {live.status === LiveStatus.live
        ? t("on")
        : live.status === LiveStatus.error
          ? t("reconnecting")
          : t("connecting")}
    </StatusPill>
  )
}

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
          <LiveOrders />
          <NavJobs jobs={jobs} />
          <RoleSwitch role={role} />
          <NavLocale />
          <NavSignOut session={account} size="sm" />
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
          await account.signOut.execute({ kind: ActionTargetKind.none })
          router.replace("/signed-out")
        }}
      />
    </NavShell>
  )
}

export function AdminProviders({ payload, children }: { payload: SessionPayload<User, Claims>; children: ReactNode }) {
  const router = useNextRouter()
  const [client] = useState(() => createDataClient())
  const [preferences] = useState(() => localPreferences("next-example"))
  const app = useTranslations("app")
  const session = usePermissionSession(permissions, payload)
  const resetToasts = useCallback(() => {
    toast.dismiss()
  }, [])
  const harnessEnabled = process.env.NEXT_PUBLIC_E2E_HARNESS === "1" || process.env.NODE_ENV !== "production"
  return (
    <DataLayer client={client} session={session} router={router} preferences={preferences} errors={errors}>
      <AppTestHarness enabled={harnessEnabled} onReset={resetToasts}>
        <DensityScope>
          <AdminShell role={payload.claims.role}>{children}</AdminShell>
        </DensityScope>
      </AppTestHarness>
      <ToastStack labels={{ close: app("close") }} />
    </DataLayer>
  )
}
