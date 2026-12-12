"use client"

import { createSession } from "@eskais/app-sdk"
import { useNextRouter } from "@eskais/app-sdk/next"
import { DataLayer, useRoutedNav } from "@eskais/app-sdk/react"
import { useState, type ReactNode } from "react"

import { NavShell } from "@/components/ui/nav-shell"
import { NavSignOut } from "@/components/ui/nav-sign-in"
import { createDataClient } from "@/components/ui/server-data"
import { ToastStack } from "@/components/ui/toast"

import { account, type Account } from "./account"
import { errors } from "./backend-errors"
import { appName, locale } from "./messages"
import { nav } from "./nav"

function AppShell({ children }: { children: ReactNode }) {
  const routed = useRoutedNav(nav)
  return (
    <NavShell
      nav={routed}
      brand={<span className="text-title-sm">{appName}</span>}
      actions={<NavSignOut session={account} size="sm" />}
      documentTitle={false}
    >
      <div className="flex flex-col gap-group p-inset-surface">{children}</div>
    </NavShell>
  )
}

export function AppProviders({ user, children }: { user: Account; children: ReactNode }) {
  const router = useNextRouter()
  const [client] = useState(() => createDataClient())
  const [session] = useState(() => createSession({ user }))
  return (
    <DataLayer client={client} session={session} router={router} locale={locale} errors={errors}>
      <AppShell>{children}</AppShell>
      <ToastStack />
    </DataLayer>
  )
}
