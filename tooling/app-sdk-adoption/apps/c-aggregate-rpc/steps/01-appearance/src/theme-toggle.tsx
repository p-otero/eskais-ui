import { AppearanceColorScheme } from "@eskais/app-sdk/appearance"
import { useAppearance } from "@eskais/app-sdk/settings/react"

import { appearance } from "./appearance"

export function ThemeToggle() {
  const { colorScheme } = useAppearance(appearance)
  const dark =
    colorScheme === AppearanceColorScheme.dark ||
    (colorScheme === AppearanceColorScheme.system && document.documentElement.classList.contains("dark"))
  return (
    <button
      type="button"
      aria-pressed={dark}
      onClick={() =>
        void appearance.user?.set({ colorScheme: dark ? AppearanceColorScheme.light : AppearanceColorScheme.dark })
      }
    >
      Dark mode
    </button>
  )
}
