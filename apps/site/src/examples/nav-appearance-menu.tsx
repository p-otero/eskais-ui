import { defineAppearance } from "@eskais/app-sdk/appearance"
import { memoryPreferences } from "@eskais/app-sdk/settings"
import { useAppearance } from "@eskais/app-sdk/settings/react"

import { NavAppearanceMenu } from "@/components/ui/nav-appearance-menu"
import { cn } from "@/lib/utils"

const appearance = defineAppearance({
  id: "docs-appearance-menu",
  storage: memoryPreferences(),
  themes: ["default", "glass"],
  palettes: ["default"],
  crossTab: false,
})

export default function NavAppearanceMenuDemo() {
  const { className, ...attributes } = appearance.attributes(useAppearance(appearance))
  return (
    <div
      {...attributes}
      className={cn(
        "flex items-center justify-end rounded-surface bg-background p-inset-surface text-foreground",
        className,
      )}
    >
      <NavAppearanceMenu
        appearance={appearance}
        label="Appearance"
        fields={{
          colorScheme: { label: "Colours", options: { system: "System", light: "Light", dark: "Dark" } },
          theme: { label: "Theme", options: { default: "Plain", glass: "Glass" } },
          density: { label: "Density", options: { default: "Comfortable", compact: "Compact" } },
        }}
      />
    </div>
  )
}
