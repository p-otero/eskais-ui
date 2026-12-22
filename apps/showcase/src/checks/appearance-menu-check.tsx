import { defineAppearance } from "@eskais/app-sdk/appearance"
import { localPreferences } from "@eskais/app-sdk/settings"

import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { NavAppearanceMenu } from "@/components/ui/nav-appearance-menu"
import { NavAppearanceProvider } from "@/components/ui/nav-appearance-provider"

const appearance = defineAppearance({
  id: "appearance-menu-check",
  storage: localPreferences("appearance-menu-check"),
  themes: ["default", "glass"],
  palettes: ["default"],
  crossTab: false,
})

function AppearanceMenuCheck() {
  return (
    <NavAppearanceProvider appearance={appearance}>
      <main className="flex flex-col gap-section p-section">
        <header className="flex items-center justify-between gap-items">
          <h1 className="text-display-sm">Board</h1>
          <NavAppearanceMenu
            appearance={appearance}
            label="Appearance"
            fields={{
              colorScheme: { label: "Colours", options: { system: "System", light: "Light", dark: "Dark" } },
              theme: { label: "Theme", options: { default: "Plain", glass: "Glass" } },
              density: { label: "Density", options: { default: "Comfortable", compact: "Compact" } },
            }}
          />
        </header>
        <Card>
          <CardHeader>
            <CardTitle headingLevel={2}>Tasks</CardTitle>
            <CardDescription>Three tasks are waiting for review.</CardDescription>
          </CardHeader>
        </Card>
      </main>
    </NavAppearanceProvider>
  )
}

export { AppearanceMenuCheck }
