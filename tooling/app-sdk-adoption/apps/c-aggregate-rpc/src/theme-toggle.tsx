import { useState } from "react"

import { chooseTheme, currentTheme } from "./theme"

export function ThemeToggle() {
  const [theme, setTheme] = useState(currentTheme)
  return (
    <button
      type="button"
      aria-pressed={theme === "dark"}
      onClick={() => {
        const next = theme === "dark" ? "light" : "dark"
        chooseTheme(next)
        setTheme(next)
      }}
    >
      Dark mode
    </button>
  )
}
