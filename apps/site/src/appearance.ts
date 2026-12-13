import { createLocalStorage } from "@ui-sdk/core"

import { createAppearance } from "@/components/ui/appearance"

import { createThemeEditorStore } from "../../showcase/src/theme-editor-store"
import { palettes, storageKeys, themes } from "./appearance-settings"

type Theme = (typeof themes)[number]
type Palette = (typeof palettes)[number]

const appearance = createAppearance<Theme, Palette>({
  colorScheme: "system",
  themes,
  palette: "neutral",
  radius: "none",
  palettes,
  storage: {
    colorScheme: createLocalStorage(storageKeys.colorScheme),
    theme: createLocalStorage(storageKeys.theme),
    palette: createLocalStorage(storageKeys.palette),
    density: createLocalStorage(storageKeys.density),
    radius: createLocalStorage(storageKeys.radius),
  },
})

const themeEditor = createThemeEditorStore({ storageKey: storageKeys.themeEditor })

export { appearance, palettes, themeEditor, themes }
export type { Palette, Theme }
