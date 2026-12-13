import { definePrimitive, dispatch, isFocusFromKeyboard, type ChangeDetails } from "@ui-sdk/core"

import type { TerminalController } from "@/components/ui/terminal-controller"
import { settled, unavailable } from "@/lib/action-refusal"

/** `idle` before the xterm.js chunk starts loading, `error` when it couldn't load. */
const terminalStatuses = { idle: "idle", loading: "loading", ready: "ready", error: "error" } as const

type TerminalStatus = (typeof terminalStatuses)[keyof typeof terminalStatuses]

/** Keys a person typed or pasted into the terminal, or a call: an agent's `sendInput` or `run`, app code. */
const terminalInputReasons = { typing: "typing", imperative: "imperative" } as const

type TerminalInputReason = (typeof terminalInputReasons)[keyof typeof terminalInputReasons]

type TerminalOptions = { handle?: TerminalController; readOnly?: boolean }

const terminalStateOf = (options: TerminalOptions) => ({ readOnly: Boolean(options.readOnly) })

const terminal = definePrimitive({
  name: "terminal",
  options: { handle: "value", readOnly: "boolean" },
  state: (options: TerminalOptions) => ({
    ...terminalStateOf(options),
    status: terminalStatuses.idle as TerminalStatus,
    title: "",
  }),
  sync: terminalStateOf,
  api: (context) => {
    const loaded = (action: string, event?: Event) => {
      const controller = context.options().handle
      const { status } = context.store.get()
      if (controller?.ready()) return controller
      unavailable(action, `isn't available until the terminal has loaded (status: ${status})`, { event })
      return undefined
    }
    return {
      /** The rows in view, as text. */
      readScreen: () => loaded("readScreen")?.readScreen() ?? "",
      /** The last `lines` rows of the scrollback and the screen (all of them by default), as text. */
      readBuffer: (lines?: unknown) =>
        loaded("readBuffer")?.readBuffer(lines === undefined ? undefined : Number(lines)) ?? "",
      /** Clears the screen and the scrollback. The process keeps running. */
      clear(event?: Event) {
        const controller = loaded("clear", event)
        if (!controller) return false
        controller.clear()
        return true
      },
      focus(event?: Event) {
        const controller = loaded("focus", event)
        if (!controller) return false
        controller.focus()
        return true
      },
      scrollToBottom(event?: Event) {
        const controller = loaded("scrollToBottom", event)
        if (!controller) return false
        controller.scrollToBottom()
        return true
      },
      /** Selects the next match of `query` in the output and scrolls to it. */
      search(query: unknown, event?: Event) {
        const controller = loaded("search", event)
        if (!controller) return false
        const text = String(query)
        if (text === "") return unavailable("search", "needs text to look for", { event })
        return controller.findNext(text) || unavailable("search", `found no match for "${text}"`, { event })
      },
      setStatus: (status: TerminalStatus) => {
        context.store.set({ status })
      },
      setTitle: (title: string) => {
        context.store.set({ title })
      },
    }
  },
  slots: (slot) => ({
    root: slot<{}, { status: TerminalStatus; readOnly: boolean }>({
      role: "group",
      state: (state) => ({ status: state.status, readOnly: state.readOnly }),
      attrs: (state) => ({
        "data-status": state.status,
        "data-readonly": state.readOnly ? "" : undefined,
        "aria-busy": state.status === terminalStatuses.loading ? "true" : undefined,
      }),
    }),
  }),
  agent: { actions: ["readScreen", "readBuffer", "clear", "focus", "scrollToBottom", "search"] },
})

type TerminalInputOptions = {
  /** Keystrokes for the process. Cancel `details` to drop them, like an agent's when the app doesn't allow it. */
  onData?: (data: string, details: ChangeDetails<TerminalInputReason>) => void
  readOnly?: boolean
  /** The `data-agent-confirm` sentence: an agent's keystrokes wait for a person. */
  agentConfirm?: string
}

const inputStateOf = (options: TerminalInputOptions) => ({
  readOnly: Boolean(options.readOnly),
  agentConfirm: options.agentConfirm,
})

const terminalInput = definePrimitive({
  name: "terminal-input",
  options: { onData: "callback", readOnly: "boolean", agentConfirm: "string" },
  state: (options: TerminalInputOptions) => ({ ...inputStateOf(options), keyboardFocus: false }),
  sync: inputStateOf,
  api: (context) => {
    const send = (action: string, text: string, event?: Event) => {
      if (context.store.get().readOnly)
        return unavailable(action, "isn't available: the terminal is read-only", { event })
      if (!context.options().onData)
        return unavailable(action, "isn't available: the terminal isn't connected", { event })
      return settled(!dispatch(context, "onData", text, { reason: terminalInputReasons.imperative, event }), action, {
        event,
      })
    }
    return {
      /** Sends `text` to the process as if typed, control characters included (`\r` is Enter, `\u0003` Ctrl+C). */
      sendInput: (text: unknown, event?: Event) => send("sendInput", String(text), event),
      /** Types `command` and presses Enter. */
      run: (command: unknown, event?: Event) => send("run", `${String(command)}\r`, event),
      /** What a person typed or pasted, from xterm.js. */
      typed(data: string) {
        if (context.store.get().readOnly) return false
        return !dispatch(context, "onData", data, { reason: terminalInputReasons.typing, source: "keyboard" })
      },
    }
  },
  slots: (slot) => ({
    root: slot({
      role: "group",
      attrs: (state) => ({
        "data-agent-confirm": state.readOnly ? undefined : state.agentConfirm,
        "data-readonly": state.readOnly ? "" : undefined,
        "data-focus-visible": state.keyboardFocus ? "" : undefined,
      }),
      // Spec: xterm.js types into a textarea, which matches :focus-visible on any focus, a click included; the ring
      // shows only when focus came from the keyboard.
      bind: (el, part) => {
        const focusIn = () => {
          part.store.set({ keyboardFocus: isFocusFromKeyboard() })
        }
        const focusOut = (event: FocusEvent) => {
          if (!(event.relatedTarget instanceof Node && el.contains(event.relatedTarget))) {
            part.store.set({ keyboardFocus: false })
          }
        }
        el.addEventListener("focusin", focusIn)
        el.addEventListener("focusout", focusOut)
        return () => {
          el.removeEventListener("focusin", focusIn)
          el.removeEventListener("focusout", focusOut)
        }
      },
    }),
  }),
  agent: { actions: ["sendInput", "run"], shown: (state) => !state.readOnly },
})

export { terminal, terminalInput, terminalInputReasons, terminalStatuses }
export type { TerminalInputOptions, TerminalInputReason, TerminalOptions, TerminalStatus }
