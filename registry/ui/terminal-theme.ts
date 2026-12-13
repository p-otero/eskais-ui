import type { ITheme } from "@xterm/xterm"

const themeVariables = [
  ["background", "--terminal-background"],
  ["foreground", "--terminal-foreground"],
  ["cursor", "--terminal-cursor"],
  ["cursorAccent", "--terminal-cursor-accent"],
  ["selectionBackground", "--terminal-selection"],
  ["selectionInactiveBackground", "--terminal-selection-inactive"],
  ["scrollbarSliderBackground", "--terminal-scrollbar"],
  ["scrollbarSliderHoverBackground", "--terminal-scrollbar-hover"],
  ["scrollbarSliderActiveBackground", "--terminal-scrollbar-active"],
  ["black", "--terminal-black"],
  ["red", "--terminal-red"],
  ["green", "--terminal-green"],
  ["yellow", "--terminal-yellow"],
  ["blue", "--terminal-blue"],
  ["magenta", "--terminal-magenta"],
  ["cyan", "--terminal-cyan"],
  ["white", "--terminal-white"],
  ["brightBlack", "--terminal-bright-black"],
  ["brightRed", "--terminal-bright-red"],
  ["brightGreen", "--terminal-bright-green"],
  ["brightYellow", "--terminal-bright-yellow"],
  ["brightBlue", "--terminal-bright-blue"],
  ["brightMagenta", "--terminal-bright-magenta"],
  ["brightCyan", "--terminal-bright-cyan"],
  ["brightWhite", "--terminal-bright-white"],
] as const satisfies readonly (readonly [keyof ITheme, `--terminal-${string}`])[]

const hex = (value: number) => value.toString(16).padStart(2, "0")

let canvas: CanvasRenderingContext2D | null | undefined

function paint(doc: Document, color: string) {
  if (canvas === undefined) {
    const element = doc.createElement("canvas")
    element.width = 1
    element.height = 1
    canvas = element.getContext("2d", { willReadFrequently: true })
  }
  if (!canvas) return undefined
  canvas.clearRect(0, 0, 1, 1)
  canvas.fillStyle = "#000"
  canvas.fillStyle = color
  canvas.fillRect(0, 0, 1, 1)
  const [r = 0, g = 0, b = 0, a = 255] = canvas.getImageData(0, 0, 1, 1).data
  return a === 255 ? `#${hex(r)}${hex(g)}${hex(b)}` : `#${hex(r)}${hex(g)}${hex(b)}${hex(a)}`
}

/**
 * xterm.js's theme from the `--terminal-*` custom properties on `element`, as `#rrggbb` (or `#rrggbbaa`): a probe
 * resolves each one (`var()`, `color-mix()`, relative colours) to a computed colour and a 2D canvas paints it into
 * sRGB, which xterm.js can parse. A property that's missing or doesn't resolve is left to xterm.js's default.
 */
function readTerminalTheme(element: HTMLElement): ITheme {
  const doc = element.ownerDocument
  const probe = doc.createElement("span")
  probe.hidden = true
  element.append(probe)
  const style = getComputedStyle(element)
  const resolved = getComputedStyle(probe)
  const theme: ITheme = {}
  for (const [key, variable] of themeVariables) {
    if (!style.getPropertyValue(variable).trim()) continue
    probe.style.color = `var(${variable})`
    const color = paint(doc, resolved.color)
    if (color) theme[key] = color
  }
  probe.remove()
  return theme
}

/** The font xterm.js measures with: `element`'s computed family and size, in CSS pixels. */
function readTerminalFont(element: HTMLElement) {
  const style = getComputedStyle(element)
  return { fontFamily: style.fontFamily, fontSize: Number.parseFloat(style.fontSize) || 14 }
}

const themeListeners = new Set<() => void>()
let stopWatching: (() => void) | undefined

function notifyTheme() {
  for (const listener of themeListeners) listener()
}

// Perf: `createAppearance` turns transitions off with this attribute around a switch; adding and removing it changes no
// colour, and each terminal reading its theme again forces a style recalculation.
function notifyOnLookChange(records: MutationRecord[]) {
  if (records.some((record) => record.attributeName !== "data-appearance-switching")) notifyTheme()
}

// Perf: one observer for every terminal: the theme, palette and density switch on <html> or <body>, and the system's
// colour scheme applies until a script sets one.
function watchTheme(doc: Document) {
  const observer = new MutationObserver(notifyOnLookChange)
  observer.observe(doc.documentElement, { attributes: true })
  const body = doc.querySelector("body")
  if (body) observer.observe(body, { attributes: true, attributeFilter: ["class", "data-theme", "style"] })
  const view = doc.defaultView
  const scheme =
    view && typeof view.matchMedia === "function" ? view.matchMedia("(prefers-color-scheme: dark)") : undefined
  scheme?.addEventListener("change", notifyTheme)
  return () => {
    observer.disconnect()
    scheme?.removeEventListener("change", notifyTheme)
  }
}

/** Calls `listener` whenever the page's theme, palette or density may have changed; returns the stop. */
function onTerminalThemeChange(doc: Document, listener: () => void) {
  themeListeners.add(listener)
  stopWatching ??= watchTheme(doc)
  return () => {
    themeListeners.delete(listener)
    if (themeListeners.size > 0) return
    stopWatching?.()
    stopWatching = undefined
  }
}

export { onTerminalThemeChange, readTerminalFont, readTerminalTheme, themeVariables }
