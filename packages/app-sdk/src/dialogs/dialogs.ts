import { isString } from "../core/guards.ts"
import type { Text } from "../i18n/locale.ts"
import type { ToneName } from "../resource/resource-types.ts"

export const DialogKind = { confirm: "confirm", alert: "alert", prompt: "prompt" } as const
export type DialogKind = (typeof DialogKind)[keyof typeof DialogKind]

/** Each text may be a message (`msg("orders.approveTitle")`), worded in the `DataLayer`'s locale. */
export type DialogTexts = {
  title: Text
  description?: Text
  /** Default the catalog's `confirm`, or `ok` for an alert. */
  confirmLabel?: Text
}

export type ConfirmRequest = DialogTexts & {
  /** `destructive`: red, and the confirm button carries `data-agent-confirm`, so an agent asks a person first. */
  tone?: ToneName
  /** The sentence an agent shows before confirming a destructive one: its description, or its title, by default. */
  agentConfirm?: Text
  cancelLabel?: Text
}

export type AlertRequest = DialogTexts

export type PromptRequest = DialogTexts & {
  /** Default the title. */
  label?: Text
  defaultValue?: string
  placeholder?: Text
  /** Confirming needs some text. Default false. */
  required?: boolean
  cancelLabel?: Text
}

export type DialogEntry =
  | { id: number; kind: typeof DialogKind.confirm; request: ConfirmRequest }
  | { id: number; kind: typeof DialogKind.alert; request: AlertRequest }
  | { id: number; kind: typeof DialogKind.prompt; request: PromptRequest }

/** What a dialog resolves with: `confirm` true or false, `prompt` the text or `null`, `alert` nothing. */
export type DialogAnswer = boolean | string | null | undefined

export type DialogsSnapshot = {
  /** One at a time; the others wait in order. */
  current: DialogEntry | undefined
  waiting: number
  /** The first host attached. */
  host: object | undefined
}

export type Dialogs = {
  confirm(request: ConfirmRequest): Promise<boolean>
  alert(request: AlertRequest): Promise<void>
  prompt(request: PromptRequest): Promise<string | null>
}

export type DialogQueue = Dialogs & {
  getSnapshot(): DialogsSnapshot
  subscribe(listener: () => void): () => void
  /** A dialog answered twice keeps its first answer. */
  settle(id: number, answer: DialogAnswer): void
  /** Only the first host attached draws. Returns detach. */
  attach(host: object): () => void
  /** Answers every dialog as dismissed: `false`, `null` or nothing. */
  clear(): void
}

type Waiting = { entry: DialogEntry; resolve: (answer: DialogAnswer) => void }

const dismissed = { [DialogKind.confirm]: false, [DialogKind.alert]: undefined, [DialogKind.prompt]: null } as const

/** A request made while one is open waits for it. */
export function createDialogQueue(): DialogQueue {
  const waiting: Waiting[] = []
  const hosts: object[] = []
  const listeners = new Set<() => void>()
  let nextId = 1
  let snapshot: DialogsSnapshot = { current: undefined, waiting: 0, host: undefined }

  const publish = () => {
    snapshot = { current: waiting[0]?.entry, waiting: Math.max(0, waiting.length - 1), host: hosts[0] }
    for (const listener of listeners) listener()
  }

  function open(entry: DialogEntry): Promise<DialogAnswer> {
    if (hosts.length === 0)
      return Promise.reject(
        new Error("useDialogs needs a dialog host under the <DataLayer>: render <NavDialogs /> from the blocks."),
      )
    return new Promise<DialogAnswer>((resolve) => {
      waiting.push({ entry, resolve })
      publish()
    })
  }

  const id = () => nextId++

  return {
    confirm: (request) => open({ id: id(), kind: DialogKind.confirm, request }).then((answer) => answer === true),
    alert: (request) => open({ id: id(), kind: DialogKind.alert, request }).then(() => undefined),
    prompt: (request) =>
      open({ id: id(), kind: DialogKind.prompt, request }).then((answer) => (isString(answer) ? answer : null)),
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    settle(target, answer) {
      const index = waiting.findIndex((item) => item.entry.id === target)
      if (index === -1) return
      const [item] = waiting.splice(index, 1)
      item?.resolve(answer)
      publish()
    },
    attach(host) {
      hosts.push(host)
      publish()
      return () => {
        const index = hosts.indexOf(host)
        if (index === -1) return
        hosts.splice(index, 1)
        publish()
      }
    },
    clear() {
      const all = waiting.splice(0)
      for (const item of all) item.resolve(dismissed[item.entry.kind])
      publish()
    },
  }
}
