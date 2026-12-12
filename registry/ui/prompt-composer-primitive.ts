import { definePrimitive } from "@ui-sdk/core"

import { unavailable, type ActionCall } from "@/lib/action-refusal"

/** Where the reply is: `submitted` and `streaming` while it's on its way, `stopping` while the app stops it. */
const PromptComposerStatus = {
  ready: "ready",
  submitted: "submitted",
  streaming: "streaming",
  stopping: "stopping",
} as const
type PromptComposerStatus = (typeof PromptComposerStatus)[keyof typeof PromptComposerStatus]

/** What the composer's parts do for its actions: the token input, the file input and sending. */
type PromptComposerBridge = {
  /** Whether there is text or a file to send, read when asked. */
  hasText: () => boolean
  setText: (text: string) => void
  /** Inserts a mention by its value or label; throws when nothing matches. */
  mention: (who: string) => void
  /** Puts a command at the start, with its arguments in order; throws for one that isn't listed or is missing one. */
  runCommand: (command: string, args: readonly string[]) => void
  /** Adds a file; returns why it was left out, or null. */
  attach: (file: File) => string | null
  send: (event: Event | undefined) => void
  stop: (event: Event | undefined) => void
}

type PromptComposerOptions = {
  bridge?: PromptComposerBridge
  status?: PromptComposerStatus
  disabled?: boolean
  canStop?: boolean
  canMention?: boolean
  canRunCommands?: boolean
  canAttach?: boolean
}

type PromptComposerCall = { event?: Event }

function text(value: unknown, action: string, what: string) {
  if (typeof value !== "string" || value.trim() === "") throw new TypeError(`\`${action}\` needs ${what}.`)
  return value
}

const busy = (status: PromptComposerStatus) => status !== PromptComposerStatus.ready

const callOf = (call: PromptComposerCall | undefined): ActionCall =>
  call?.event ? { reason: "item-press", event: call.event } : { reason: "imperative" }

/**
 * A chat prompt's actions for agents: write the text, mention someone, start a command, attach a text file, send and
 * stop. Each throws with why when the composer doesn't offer it right now.
 */
const promptComposer = definePrimitive({
  name: "prompt-composer",
  options: {
    bridge: "value",
    status: "string",
    disabled: "boolean",
    canStop: "boolean",
    canMention: "boolean",
    canRunCommands: "boolean",
    canAttach: "boolean",
  },
  state: (options: PromptComposerOptions) => ({
    status: options.status ?? PromptComposerStatus.ready,
    disabled: options.disabled ?? false,
  }),
  sync: (options) => ({
    status: options.status ?? PromptComposerStatus.ready,
    disabled: options.disabled ?? false,
  }),
  api: (context) => {
    const bridgeFor = (action: string, call: ActionCall): PromptComposerBridge | false => {
      const { bridge } = context.options()
      if (!bridge) return unavailable(action, "isn't available before the composer renders", call)
      if (context.store.get().disabled)
        return unavailable(action, "isn't available while the composer is disabled", call)
      return bridge
    }
    return {
      /** Replaces the message with plain text. */
      setText(value: string, call?: PromptComposerCall) {
        const resolved = callOf(call)
        if (typeof value !== "string") throw new TypeError("`setText` needs the text to write.")
        const bridge = bridgeFor("setText", resolved)
        if (!bridge) return false
        bridge.setText(value)
        return true
      },
      /** Mentions someone listed, by value or name. */
      mention(who: string, call?: PromptComposerCall) {
        const resolved = callOf(call)
        const name = text(who, "mention", "who to mention")
        if (!context.options().canMention)
          return unavailable("mention", "isn't available: this composer lists no one to mention", resolved)
        const bridge = bridgeFor("mention", resolved)
        if (!bridge) return false
        bridge.mention(name)
        return true
      },
      /** Starts the message with a command, followed by its arguments in order. */
      runCommand(command: string, ...args: string[]) {
        const resolved = callOf(undefined)
        const name = text(command, "runCommand", "the command to run")
        if (!context.options().canRunCommands)
          return unavailable("runCommand", "isn't available: this composer has no commands", resolved)
        const bridge = bridgeFor("runCommand", resolved)
        if (!bridge) return false
        bridge.runCommand(name.replace(/^\//, ""), args.map(String))
        return true
      },
      /** Attaches a text file an agent writes, like notes or a snippet; agents can't pick files from the disk. */
      attach(name: string, content: string, type = "text/plain") {
        const resolved = callOf(undefined)
        const fileName = text(name, "attach", "the file's name")
        if (typeof content !== "string") throw new TypeError("`attach` needs the file's text.")
        if (!context.options().canAttach)
          return unavailable("attach", "isn't available: this composer takes no attachments", resolved)
        const bridge = bridgeFor("attach", resolved)
        if (!bridge) return false
        const rejected = bridge.attach(new File([content], fileName, { type }))
        if (rejected !== null) return unavailable("attach", `left the file out: ${rejected}`, resolved)
        return true
      },
      send(call?: PromptComposerCall) {
        const resolved = callOf(call)
        if (busy(context.store.get().status))
          return unavailable("send", "isn't available while a reply is on its way", resolved)
        const bridge = bridgeFor("send", resolved)
        if (!bridge) return false
        if (!bridge.hasText()) return unavailable("send", "has nothing to send: the message is empty", resolved)
        bridge.send(call?.event)
        return true
      },
      /** Stops the reply on its way. */
      stop(call?: PromptComposerCall) {
        const resolved = callOf(call)
        const { status } = context.store.get()
        if (status === PromptComposerStatus.stopping) return true
        if (!busy(status)) return unavailable("stop", "isn't available: no reply is on its way", resolved)
        if (!context.options().canStop)
          return unavailable("stop", "isn't available: this composer can't stop a reply", resolved)
        const bridge = bridgeFor("stop", resolved)
        if (!bridge) return false
        bridge.stop(call?.event)
        return true
      },
    }
  },
  slots: (slot) => ({
    root: slot<{}, { status: PromptComposerStatus }>({
      state: (state) => ({ status: state.status }),
      attrs: (state) => ({
        role: "group",
        "data-status": state.status,
        "data-disabled": state.disabled ? "" : undefined,
      }),
    }),
  }),
  agent: { actions: ["setText", "mention", "runCommand", "attach", "send", "stop"] },
})

export { PromptComposerStatus, promptComposer }
export type { PromptComposerBridge, PromptComposerCall, PromptComposerOptions }
