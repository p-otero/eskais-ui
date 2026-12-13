import { defineNotificationPreferences, defineSettings, memoryPreferences } from "@eskais/app-sdk"
import { z } from "zod"

import { NavSettings } from "@/components/ui/nav-settings"
import { SettingsSection } from "@/components/ui/settings-page"

import { Backoffice } from "./app-sdk-backoffice"

const Density = { comfortable: "comfortable", compact: "compact" } as const

const preferences = defineSettings({
  id: "preferences",
  label: "Preferences",
  schema: z.object({
    density: z.enum(Density).meta({ title: "Density" }),
    pageSize: z.number().int().min(10).max(100).meta({ title: "Rows per page" }),
    email: z.email().or(z.literal("")).meta({ title: "Notification email", description: "Where order alerts go." }),
  }),
  defaults: { density: Density.comfortable, pageSize: 25, email: "" },
  storage: memoryPreferences(),
  crossTab: false,
})

const AlertKind = { orderDue: "orderDue", mention: "mention", digest: "digest" } as const
const AlertChannel = { email: "email", push: "push" } as const

const alerts = defineNotificationPreferences({
  id: "alerts",
  kinds: { [AlertKind.orderDue]: { tone: "warning" }, [AlertKind.mention]: {}, [AlertKind.digest]: {} },
  channels: [AlertChannel.email, AlertChannel.push],
  storage: memoryPreferences(),
})

export default function NavSettingsDemo() {
  return (
    <Backoffice>
      {() => (
        <div className="flex max-w-xl flex-col gap-section">
          <SettingsSection id="preferences" title="Preferences">
            <NavSettings settings={preferences} className="py-inset-surface" />
          </SettingsSection>
          <SettingsSection id="alerts" title="Alerts">
            <NavSettings settings={alerts} className="py-inset-surface" />
          </SettingsSection>
        </div>
      )}
    </Backoffice>
  )
}
