import { createLocalStorage, type ColorSchemeValue } from "@ui-sdk/core"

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

/** The resolved colour scheme the site's dark toggles read. */
const DARK_SCHEME = "dark" satisfies ColorSchemeValue

const themeEditor = createThemeEditorStore({ storageKey: storageKeys.themeEditor })

export { appearance, DARK_SCHEME, palettes, themeEditor, themes }
export type { Palette, Theme }
