import { FitAddon } from "@xterm/addon-fit"
import { SearchAddon } from "@xterm/addon-search"
import { WebLinksAddon } from "@xterm/addon-web-links"
import { Terminal, type IBuffer, type ITerminalOptions } from "@xterm/xterm"

import type { TerminalEngine, TerminalSearchOptions, TerminalSize } from "@/components/ui/terminal-controller"
import { onTerminalThemeChange, readTerminalFont, readTerminalTheme } from "@/components/ui/terminal-theme"

/** xterm.js options `Terminal` doesn't set itself, like `cursorStyle` or `windowsPty` for ConPTY on Windows. */
type TerminalXtermOptions = Omit<
  ITerminalOptions,
  | "theme"
  | "fontFamily"
  | "fontSize"
  | "disableStdin"
  | "screenReaderMode"
  | "linkHandler"
  | "allowProposedApi"
  | "documentOverride"
>

/** What `Terminal` keeps current on a running engine. */
type TerminalEngineSettings = {
  /** CSS pixels; the element's own font size (the theme's `text-body`, which follows the density) when left out. */
  fontSize?: number
  readOnly: boolean
  screenReaderMode: boolean
  cursorBlink: boolean
  scrollback: number
  minimumContrastRatio: number
  /** Names xterm.js's text box. */
  prompt: string
  /** Announced in screen reader mode when output comes too fast to read; xterm.js keeps one for the page. */
  tooMuchOutput: string
  /** The id of the keyboard hint xterm.js's text box points at. */
  describedBy?: string
  xterm?: TerminalXtermOptions
}

type TerminalEngineEvents = {
  onData: (data: string) => void
  onResize: (size: TerminalSize) => void
  onTitleChange: (title: string) => void
  /** A link was activated: a URL in the output, or an OSC 8 link with Ctrl or ⌘ held. */
  onLink: (uri: string, event: MouseEvent) => void
}

const rowText = (buffer: IBuffer, y: number) => buffer.getLine(y)?.translateToString(true) ?? ""

function bufferText(buffer: IBuffer, start: number, end: number) {
  const rows: string[] = []
  for (let y = start; y < end; y++) rows.push(rowText(buffer, y))
  while (rows.length > 0 && rows.at(-1) === "") rows.pop()
  return rows.join("\n")
}

function rowAfterLastText(buffer: IBuffer) {
  let end = buffer.length
  while (end > 0 && rowText(buffer, end - 1) === "") end--
  return end
}

type TerminalRefresh = {
  /** Reads the font again and fits the grid to it. */
  restyle: () => void
  fit: () => void
}

// Perf: xterm.js measures every glyph again after a font change, each with a forced layout, and redraws every row when
// the grid loses rows, even while its renderer is paused off-screen. A new font reaches a terminal at once while it's
// within a screen of the viewport, and waits until it comes that near while it's off-screen or hidden.
function deferWhileHidden(host: HTMLElement, refresh: TerminalRefresh) {
  const view = host.ownerDocument.defaultView
  let near = true
  let restyle = false
  let fit = false
  const flush = () => {
    if (restyle) refresh.restyle()
    else if (fit) refresh.fit()
    restyle = false
    fit = false
  }
  const observer =
    view && typeof view.IntersectionObserver === "function"
      ? new view.IntersectionObserver(
          (entries) => {
            near = entries.at(-1)?.isIntersecting ?? near
            if (near) flush()
          },
          { rootMargin: "100%" },
        )
      : undefined
  observer?.observe(host)
  return {
    restyle: () => {
      restyle = true
      if (near) flush()
    },
    fit: () => {
      fit = true
      if (near) flush()
    },
    flush,
    dispose: () => observer?.disconnect(),
  }
}

/**
 * Opens xterm.js in `host` with the theme read from the page, fits it to `host`, and keeps the theme and font in step
 * with the page's colour scheme, palette and density.
 */
function createTerminalEngine(
  host: HTMLElement,
  settings: TerminalEngineSettings,
  events: TerminalEngineEvents,
): TerminalEngine & { update: (settings: TerminalEngineSettings) => void; requestFit: () => void } {
  const font = readTerminalFont(host)
  Terminal.strings.promptLabel = settings.prompt
  Terminal.strings.tooMuchOutput = settings.tooMuchOutput
  const xterm = new Terminal({
    ...settings.xterm,
    fontFamily: font.fontFamily,
    fontSize: settings.fontSize ?? font.fontSize,
    cursorBlink: settings.cursorBlink,
    scrollback: settings.scrollback,
    disableStdin: settings.readOnly,
    screenReaderMode: settings.screenReaderMode,
    minimumContrastRatio: settings.minimumContrastRatio,
    theme: readTerminalTheme(host),
    linkHandler: {
      // Security: an OSC 8 link's text can differ from its target, so it opens only with Ctrl or ⌘ held.
      activate: (event, uri) => {
        if (event.ctrlKey || event.metaKey) events.onLink(uri, event)
      },
    },
  })
  const fitAddon = new FitAddon()
  const searchAddon = new SearchAddon()
  xterm.loadAddon(fitAddon)
  xterm.loadAddon(searchAddon)
  xterm.loadAddon(
    new WebLinksAddon((event, uri) => {
      events.onLink(uri, event)
    }),
  )
  const subscriptions = [
    xterm.onData((data) => {
      events.onData(data)
    }),
    xterm.onResize((size) => {
      events.onResize({ cols: size.cols, rows: size.rows })
    }),
    xterm.onTitleChange((title) => {
      events.onTitleChange(title)
    }),
  ]
  let escaped = false
  // Spec: Tab belongs to the shell (completion), so Escape then Tab leaves the terminal, as WCAG 2.1.2 asks of a
  // component that keeps Tab; `labels.keyboard` describes it.
  xterm.attachCustomKeyEventHandler((event) => {
    if (event.type !== "keydown") return true
    const leave = escaped && event.key === "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey
    escaped = event.key === "Escape"
    return !leave
  })
  xterm.open(host)
  xterm.textarea?.setAttribute("aria-label", settings.prompt)
  if (settings.describedBy) xterm.textarea?.setAttribute("aria-describedby", settings.describedBy)

  let current = settings
  let disposed = false
  const size = () => ({ cols: xterm.cols, rows: xterm.rows })
  const fitNow = () => {
    if (disposed) return undefined
    const proposed = fitAddon.proposeDimensions()
    if (!proposed || !Number.isFinite(proposed.cols) || !Number.isFinite(proposed.rows)) return undefined
    if (proposed.cols !== xterm.cols || proposed.rows !== xterm.rows) fitAddon.fit()
    return size()
  }
  const restyleNow = () => {
    const next = readTerminalFont(host)
    if (xterm.options.fontFamily !== next.fontFamily) xterm.options.fontFamily = next.fontFamily
    const fontSize = current.fontSize ?? next.fontSize
    if (xterm.options.fontSize !== fontSize) xterm.options.fontSize = fontSize
    fitNow()
  }
  const deferred = deferWhileHidden(host, { restyle: restyleNow, fit: fitNow })
  const fit = () => {
    deferred.flush()
    return fitNow()
  }
  // Spec: the colours change everywhere at once, since the rows stay in the DOM where assistive tech and contrast
  // checks read them; xterm.js only rewrites its stylesheet for them, and draws the rows once it's in view.
  const stopTheme = onTerminalThemeChange(host.ownerDocument, () => {
    xterm.options.theme = readTerminalTheme(host)
    deferred.restyle()
  })

  const search = (query: string, options: TerminalSearchOptions | undefined, forward: boolean) => {
    const found = forward ? searchAddon.findNext(query, options) : searchAddon.findPrevious(query, options)
    if (!found) xterm.clearSelection()
    return found
  }

  return {
    write: (data) => {
      xterm.write(data)
    },
    clear: () => {
      xterm.clear()
    },
    focus: () => {
      xterm.focus()
    },
    fit,
    requestFit: deferred.fit,
    size,
    scrollToBottom: () => {
      xterm.scrollToBottom()
    },
    readScreen() {
      const buffer = xterm.buffer.active
      return bufferText(buffer, buffer.viewportY, buffer.viewportY + xterm.rows)
    },
    readBuffer(lines) {
      const buffer = xterm.buffer.active
      const end = rowAfterLastText(buffer)
      const count = lines === undefined ? end : Math.max(0, Math.floor(lines))
      return bufferText(buffer, Math.max(0, end - count), end)
    },
    selection: () => xterm.getSelection(),
    findNext: (query, options) => search(query, options, true),
    findPrevious: (query, options) => search(query, options, false),
    clearSearch() {
      searchAddon.clearDecorations()
      xterm.clearSelection()
    },
    update(next) {
      if (disposed) return
      const previous = current
      current = next
      if (next.readOnly !== previous.readOnly) xterm.options.disableStdin = next.readOnly
      if (next.screenReaderMode !== previous.screenReaderMode) xterm.options.screenReaderMode = next.screenReaderMode
      if (next.cursorBlink !== previous.cursorBlink) xterm.options.cursorBlink = next.cursorBlink
      if (next.scrollback !== previous.scrollback) xterm.options.scrollback = next.scrollback
      if (next.minimumContrastRatio !== previous.minimumContrastRatio) {
        xterm.options.minimumContrastRatio = next.minimumContrastRatio
      }
      if (next.prompt !== previous.prompt) xterm.textarea?.setAttribute("aria-label", next.prompt)
      if (next.xterm !== previous.xterm && next.xterm) xterm.options = { ...next.xterm }
      if (next.fontSize !== previous.fontSize) deferred.restyle()
    },
    dispose() {
      if (disposed) return
      disposed = true
      stopTheme()
      deferred.dispose()
      for (const subscription of subscriptions) subscription.dispose()
      xterm.dispose()
    },
  }
}

/**
 * Waits for the font the terminal measures with, then opens xterm.js in `host`: xterm.js measures a cell once, so a
 * webfont that arrived later would leave the grid on the fallback's metrics.
 */
async function openTerminalEngine(host: HTMLElement, settings: TerminalEngineSettings, events: TerminalEngineEvents) {
  const font = readTerminalFont(host)
  const { fonts } = host.ownerDocument
  // Workaround: jsdom has no `document.fonts`, which the DOM types always give.
  if (typeof fonts === "object")
    await fonts.load(`${String(settings.fontSize ?? font.fontSize)}px ${font.fontFamily}`).catch(() => undefined)
  return createTerminalEngine(host, settings, events)
}

export { createTerminalEngine, openTerminalEngine }
export type { TerminalEngineEvents, TerminalEngineSettings, TerminalXtermOptions }
