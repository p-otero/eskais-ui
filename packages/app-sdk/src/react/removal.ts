import type { ActionOverrides, ConfirmWords } from "./action-notice.ts"
import { NoticeTone, type Notify } from "./notice.ts"

/** What a part's own confirmation of a removal says and does. */
export type RemovalConfirm = ConfirmWords & {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** What an agent's step asks its person before it removes. */
  agentConfirm: string
  /** Removes it and tells the person; rejects with the failure, for the dialog to show. */
  confirm: () => Promise<void>
}

type RemovalParts = {
  open: boolean
  setOpen: (open: boolean) => void
  words: ConfirmWords
  agentConfirm: string
  overrides: ActionOverrides | undefined
  remove: () => Promise<void>
  /** The notice's sentence once it's removed. */
  removed: string
  notify: Notify | undefined
}

/**
 * The removal a part confirms, with the screen's `confirm.remove` and `success.remove`. Without a confirmation, a press
 * removes at once and the item carries `data-agent-confirm`, so an agent's step still asks its person.
 */
export function removalOf(parts: RemovalParts): {
  removal: RemovalConfirm
  press: () => Promise<unknown> | undefined
  agentConfirm: string | undefined
} {
  const own = parts.overrides?.confirm?.["remove"]
  const said = parts.overrides?.success?.["remove"]
  const confirm = async () => {
    await parts.remove()
    if (said !== false) parts.notify?.({ tone: NoticeTone.success, title: said ?? parts.removed })
  }
  return {
    removal: {
      ...parts.words,
      ...(own === false ? {} : own),
      open: parts.open,
      onOpenChange: parts.setOpen,
      agentConfirm: parts.agentConfirm,
      confirm,
    },
    press:
      own === false
        ? confirm
        : () => {
            parts.setOpen(true)
            return undefined
          },
    agentConfirm: own === false ? parts.agentConfirm : undefined,
  }
}
