import { localPreferences } from "@eskais/app-sdk/settings"
import { AppearancePalette, AppearanceTheme, defineAppearance } from "@eskais/app-sdk/appearance"

export const appearance = defineAppearance({
  themes: [AppearanceTheme.default],
  palettes: [AppearancePalette.neutral],
  storage: localPreferences("projects"),
})
