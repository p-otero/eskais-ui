import { localPreferences, type PreferencesStore } from "../view/preferences.ts"

/**
 * Preferences in this tab's `sessionStorage`, under `prefix:key`: they outlive a reload and leave with the tab. Like
 * `localPreferences`, reads and writes never throw, and storage is only touched on a read or a write.
 */
export function sessionPreferences(prefix = "app-sdk"): PreferencesStore {
  return localPreferences(prefix, {
    getItem: (key) => globalThis.sessionStorage.getItem(key),
    setItem: (key, value) => globalThis.sessionStorage.setItem(key, value),
  })
}
