import { createThemeEditorStore } from "../../showcase/src/theme-editor-store"
import { storageKeys } from "./appearance-settings"

function savedSidebar() {
  try {
    return localStorage.getItem(storageKeys.sidebar)
  } catch {
    return null
  }
}

/**
 * Before the first paint of a prerendered page, after `appearanceScript`: what `themeEditor.apply()` sets, and whether
 * the reader left the docs sidebar collapsed.
 */
function applyEarlyAppearance() {
  document.documentElement.toggleAttribute("data-sidebar-collapsed", savedSidebar() === "collapsed")
  createThemeEditorStore({ storageKey: storageKeys.themeEditor }).apply()
}

export { applyEarlyAppearance }
