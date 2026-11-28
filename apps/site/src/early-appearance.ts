import { createThemeEditorStore } from "../../showcase/src/theme-editor-store"
import { axes, colorSchemes, storageKeys } from "./appearance-settings"

function saved(key: string, values: readonly string[]) {
  let value: string | null = null
  try {
    value = localStorage.getItem(key)
  } catch {
    // Spec: Web Storage throws when blocked; the page then shows its defaults.
  }
  return value !== null && values.includes(value) ? value : values[0]!
}

/**
 * Before the first paint of a prerendered page: what `appearance.apply()` and `themeEditor.apply()` set, without UI SDK so it
 * stays small enough to inline, and whether the reader left the docs sidebar collapsed.
 */
function applyEarlyAppearance() {
  const html = document.documentElement
  const scheme = saved(storageKeys.colorScheme, colorSchemes)
  const dark = scheme === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : scheme === "dark"
  html.classList.toggle("dark", dark)
  html.setAttribute("data-color-scheme", scheme)
  for (const { attribute, key, values } of axes) {
    const value = saved(key, values)
    if (value === "default") html.removeAttribute(attribute)
    else html.setAttribute(attribute, value)
  }
  html.toggleAttribute("data-sidebar-collapsed", saved(storageKeys.sidebar, ["expanded", "collapsed"]) === "collapsed")
  createThemeEditorStore({ storageKey: storageKeys.themeEditor }).apply()
}

export { applyEarlyAppearance }
