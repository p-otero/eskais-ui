import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"

type BoardCardEntry = { value: string; label: string }

type ResourceBoardHandle = {
  refusal?: UnavailableWording | undefined
  /** Why the card can't go to the column, or `undefined`; throws the refusal of an unknown card or column. */
  checkMove(card: unknown, column: unknown): string | undefined
  move(card: unknown, column: unknown, input: unknown): Promise<unknown>
  /** Why the card can't open, or `undefined`. */
  checkOpen(card: unknown): string | undefined
  open(card: unknown): void
  cards(column: unknown): readonly { id: string; title: string; column: string }[]
  items(): readonly BoardCardEntry[]
}

const notReady = "isn't available: the board isn't ready"

// Security: the agent bridge passes arguments unchecked; the handle resolves cards and columns by id or name, and the
// service validates the update.
const resourceBoard = definePrimitive({
  name: "resource-board",
  options: { handle: "value" },
  state: (_options: { handle?: ResourceBoardHandle }) => ({}),
  api: (context) => {
    const handle = () => context.options().handle
    return {
      /**
       * Moves the card (id or title) to the column (value or label), as a drop would: saved, refused with why. `input`
       * is what the column asks, by field: `{ reason: "Too late" }`.
       */
      move(card?: unknown, column?: unknown, input?: unknown) {
        const current = handle()
        if (!current) return unavailable("move", notReady)
        const refused = current.checkMove(card, column)
        if (refused !== undefined) return unavailableBecause("move", refused, current.refusal)
        return current.move(card, column, input)
      },
      /** Opens the card's record. */
      open(card?: unknown) {
        const current = handle()
        if (!current) return unavailable("open", notReady)
        const refused = current.checkOpen(card)
        if (refused !== undefined) return unavailableBecause("open", refused, current.refusal)
        current.open(card)
        return true
      },
      /** The cards of one column (value or label), or of every column. */
      cards(column?: unknown) {
        const current = handle()
        if (!current) return unavailable("cards", notReady)
        return current.cards(column)
      },
      items: () => handle()?.items() ?? [],
    }
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["move", "open", "cards"], items: (api) => api.items() },
})

export { resourceBoard }
export type { BoardCardEntry, ResourceBoardHandle }
