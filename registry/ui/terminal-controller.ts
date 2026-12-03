/** A terminal's grid, in character cells. */
type TerminalSize = { cols: number; rows: number }

type TerminalSearchOptions = {
  caseSensitive?: boolean
  wholeWord?: boolean
  regex?: boolean
}

/** What the xterm.js engine does once it has loaded. `Terminal` attaches it to its controller. */
type TerminalEngine = {
  write: (data: string | Uint8Array) => void
  clear: () => void
  focus: () => void
  /** Fits the grid to its element; `undefined` while the element has no size (hidden, not laid out). */
  fit: () => TerminalSize | undefined
  size: () => TerminalSize
  scrollToBottom: () => void
  /** The rows in view, as text, without trailing blank rows. */
  readScreen: () => string
  /** The last `lines` rows of the scrollback and the screen, as text, without trailing blank rows. */
  readBuffer: (lines?: number) => string
  /** The selected text, or an empty string. */
  selection: () => string
  findNext: (query: string, options?: TerminalSearchOptions) => boolean
  findPrevious: (query: string, options?: TerminalSearchOptions) => boolean
  clearSearch: () => void
  dispose: () => void
}

/**
 * Drives a `Terminal` from outside: output to show, focus, fit, search, and what's on screen. Create it once
 * (`useState(createTerminalController)`) and pass it as `controller`, or read the one `ref` gives. Output written
 * before the terminal has loaded is kept and shown once it has.
 */
type TerminalController = {
  /** Shows output from the process: text, or bytes as the PTY sent them (UTF-8). */
  write: (data: string | Uint8Array) => void
  /** Clears the screen and the scrollback, keeping the prompt's row. */
  clear: () => void
  focus: () => void
  /** Fits the grid to the element again, after a change ResizeObserver doesn't see (a font that loaded late). */
  fit: () => void
  scrollToBottom: () => void
  /** The rows in view, as text; an empty string until the terminal has loaded. */
  readScreen: () => string
  /** The last `lines` rows (all of them by default), as text; an empty string until the terminal has loaded. */
  readBuffer: (lines?: number) => string
  selection: () => string
  /** Selects the next match of `query` and scrolls to it; `false` when there's none. */
  findNext: (query: string, options?: TerminalSearchOptions) => boolean
  findPrevious: (query: string, options?: TerminalSearchOptions) => boolean
  clearSearch: () => void
  /** The grid's size, or `null` until the terminal has loaded. */
  size: () => TerminalSize | null
  /** Whether the xterm.js engine has loaded and attached. */
  ready: () => boolean
  /** Attaches the engine and shows the output kept until then; returns the detach. `Terminal` calls it. */
  attach: (engine: TerminalEngine) => () => void
}

function createTerminalController(): TerminalController {
  let engine: TerminalEngine | undefined
  let pending: (string | Uint8Array)[] = []
  return {
    write(data) {
      if (engine) engine.write(data)
      else pending.push(data)
    },
    clear() {
      if (engine) engine.clear()
      else pending = []
    },
    focus: () => engine?.focus(),
    fit: () => void engine?.fit(),
    scrollToBottom: () => engine?.scrollToBottom(),
    readScreen: () => engine?.readScreen() ?? "",
    readBuffer: (lines) => engine?.readBuffer(lines) ?? "",
    selection: () => engine?.selection() ?? "",
    findNext: (query, options) => engine?.findNext(query, options) ?? false,
    findPrevious: (query, options) => engine?.findPrevious(query, options) ?? false,
    clearSearch: () => engine?.clearSearch(),
    size: () => engine?.size() ?? null,
    ready: () => engine !== undefined,
    attach(next) {
      engine = next
      for (const data of pending) next.write(data)
      pending = []
      return () => {
        if (engine === next) engine = undefined
      }
    },
  }
}

const httpLink = /^https?:\/\//i

/** Opens an http(s) link in a new tab with no `opener`, as a terminal does by default; other schemes are ignored. */
function openTerminalLink(uri: string, event: MouseEvent) {
  // Security: a process can print any URL; only web links open, and the new page can't reach this one.
  if (!httpLink.test(uri)) return
  const view = event.view ?? globalThis.window
  view.open(uri, "_blank", "noopener,noreferrer")
}

export { createTerminalController, openTerminalLink }
export type { TerminalController, TerminalEngine, TerminalSearchOptions, TerminalSize }
