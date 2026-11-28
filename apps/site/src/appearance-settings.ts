import { densities, radii } from "@/lib/appearance-state"

const colorSchemes = ["system", "light", "dark"] as const
const themes = ["default", "compact", "glass"] as const
const palettes = ["neutral", "blue", "violet", "green", "orange"] as const

const storageKeys = {
  colorScheme: "eskais-site-scheme",
  theme: "eskais-site-theme",
  palette: "eskais-site-palette",
  density: "eskais-site-density",
  radius: "eskais-site-radius",
  sidebar: "eskais-site-sidebar",
  themeEditor: "eskais-site-theme-editor",
}

/** The attributes on `<html>`, each with the choices it takes; the first one is the default. */
const axes = [
  { attribute: "data-theme", key: storageKeys.theme, values: themes },
  { attribute: "data-palette", key: storageKeys.palette, values: palettes },
  { attribute: "data-density", key: storageKeys.density, values: densities },
  { attribute: "data-radius", key: storageKeys.radius, values: radii },
] as const

export { axes, colorSchemes, palettes, storageKeys, themes }
