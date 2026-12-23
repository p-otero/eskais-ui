import { defineValues, TextFormat } from "@eskais/app-sdk"
import { defineNotificationPreferences } from "@eskais/app-sdk/live"
import { defineSettings, memoryPreferences } from "@eskais/app-sdk/settings"

import { choice, number, text } from "@/components/ui/fields"
import { NavSettings } from "@/components/ui/nav-settings"
import { SettingsSection } from "@/components/ui/settings-page"

import { Backoffice } from "./app-sdk-backoffice"

const density = defineValues({ comfortable: "Comfortable", compact: "Compact" })

const preferences = defineSettings({
  id: "preferences",
  label: "Preferences",
  fields: {
    density: choice(density, { label: "Density", required: true }),
    pageSize: number({ label: "Rows per page", required: true, integer: true, min: 10, max: 100 }),
    email: text({
      label: "Notification email",
      description: "Where order alerts go.",
      format: TextFormat.email,
    }),
  },
  defaults: { density: density.values.comfortable, pageSize: 25, email: "" },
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
