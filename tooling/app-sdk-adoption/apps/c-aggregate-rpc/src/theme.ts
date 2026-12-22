export const themeKey = "projects:theme"

export type Theme = "light" | "dark"

export function storedTheme(): Theme | undefined {
  const value = window.localStorage.getItem(themeKey)
  return value === "light" || value === "dark" ? value : undefined
}

export function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark")
  document.documentElement.style.colorScheme = theme
}

export function chooseTheme(theme: Theme) {
  window.localStorage.setItem(themeKey, theme)
  applyTheme(theme)
}

export const currentTheme = (): Theme => (document.documentElement.classList.contains("dark") ? "dark" : "light")
