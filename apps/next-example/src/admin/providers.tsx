"use client"

import { LiveStatus } from "@eskais/app-sdk/live"
import { useNextRouter } from "@eskais/app-sdk/next"
import { AppTestHarness, DataLayer, useRoutedNav } from "@eskais/app-sdk/react"
import { useLive } from "@eskais/app-sdk/live/react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { useCallback, type ReactNode } from "react"

import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavIdleTimeout } from "@/components/ui/nav-idle-timeout"
import { NavJobs } from "@/components/ui/nav-jobs"
import { NavLocale } from "@/components/ui/nav-locale"
import { NavShell } from "@/components/ui/nav-shell"
import { NavSignOut } from "@/components/ui/nav-sign-in"
import { StatusPill } from "@/components/ui/status-pill"
import { ToastStack, toast } from "@/components/ui/toast"
import { Tone } from "@/lib/tone"

import { account } from "./account"
import { app } from "./app"
import { DensityScope } from "./density-scope"
import { jobs } from "./jobs"
import { ordersLive } from "./live"
import { nav } from "./nav"
import { errors } from "./errors"
import type { User } from "./permissions"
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

function AdminShell({ user, children }: { user: User; children: ReactNode }) {
  const { role } = user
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
          const signedOut = await app.as(user).run(account.signOut, { check: false })
          if (signedOut.ok) router.replace("/signed-out")
        }}
      />
    </NavShell>
  )
}

export function AdminProviders({ user, children }: { user: User; children: ReactNode }) {
  const router = useNextRouter()
  const t = useTranslations("app")
  const resetToasts = useCallback(() => {
    toast.dismiss()
  }, [])
  const harnessEnabled = process.env.NEXT_PUBLIC_E2E_HARNESS === "1" || process.env.NODE_ENV !== "production"
  return (
    <DataLayer app={app} user={user} router={router} preferences="next-example" errors={errors}>
      <AppTestHarness enabled={harnessEnabled} onReset={resetToasts}>
        <DensityScope>
          <AdminShell user={user}>{children}</AdminShell>
        </DensityScope>
      </AppTestHarness>
      <ToastStack labels={{ close: t("close") }} />
    </DataLayer>
  )
}
