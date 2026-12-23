"use client"

import { localPreferences } from "@eskais/app-sdk/settings"
import { useDialogs, useRoutedNav } from "@eskais/app-sdk/react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { NavGuard } from "@/components/ui/nav-screen"
import { NavSettings } from "@/components/ui/nav-settings"
import { toast } from "@/components/ui/toast"

import { nav } from "./nav"
import { preferences as appPreferences } from "./preferences"
import { storeSettings } from "./store-settings"

const preferences = localPreferences("next-example")

function ForgetBrowser() {
  const dialogs = useDialogs()
  const t = useTranslations("app.settings")
  const forget = async () => {
    const confirmed = await dialogs.confirm({
      title: t("forgetTitle"),
      description: t("forgetDescription"),
      confirmLabel: t("forget"),
      tone: "destructive",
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

export function SettingsPanel() {
  const routed = useRoutedNav(nav)
  return (
    <NavGuard nav={routed} headingLevel={2}>
      <div className="flex max-w-xl flex-col gap-section">
        <NavSettings settings={appPreferences} />
        <NavSettings settings={storeSettings} />
        <ForgetBrowser />
      </div>
    </NavGuard>
  )
}
