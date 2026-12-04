"use client"

import { localPreferences } from "@eskais/app-sdk"
import { useDialogs, useRoutedNav } from "@eskais/app-sdk/react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { NavGuard } from "@/components/ui/nav-screen"
import { toast } from "@/components/ui/toast"

import { nav } from "./nav"

const preferences = localPreferences("next-example")

function ForgetBrowser() {
  const dialogs = useDialogs()
  const t = useTranslations("app.settings")
  const forget = async () => {
    const confirmed = await dialogs.confirm({
      title: t("forgetTitle"),
      description: t("forgetDescription"),
      confirmLabel: t("forget"),
      destructive: true,
    })
    if (!confirmed) return
    await Promise.all(["nav:favorites", "nav:recents", "nav:collapsed"].map((key) => preferences.set(key, [])))
    toast.success(t("forgotten"))
  }
  return (
    <Button variant="outline" onClick={() => void forget()}>
      {t("forget")}
    </Button>
  )
}

/** The settings route of its own, behind the nav's guard: only a role that may `configure` opens it. */
export function SettingsPanel() {
  const routed = useRoutedNav(nav)
  return (
    <NavGuard nav={routed} headingLevel={2}>
      <ForgetBrowser />
    </NavGuard>
  )
}
