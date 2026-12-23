import { createChange, definePrimitive, type ChangeDetails, type ChangeOptions } from "@ui-sdk/core"

import { settled } from "@/lib/action-refusal"
import { ChangeReason } from "@/lib/change-reason"

/**
 * Why the selection changed: `item-press` a row was opened, `focus-in` focus moved to another row while the detail
 * followed it, `close-press` Close or Back, `escape-key` Escape, `restore` the URL changed (Back, a deep link).
 */
type MasterDetailSelectReason =
  | typeof ChangeReason.itemPress
  | typeof ChangeReason.focusIn
  | typeof ChangeReason.closePress
  | typeof ChangeReason.escapeKey
  | typeof ChangeReason.restore
  | typeof ChangeReason.imperative

type MasterDetailEntry = { id: string; label: string }

type MasterDetailOptions = {
  selected?: string | null
  defaultSelected?: string | null
  onSelectedChange?: (id: string | null, details: ChangeDetails<MasterDetailSelectReason>) => void
  /** The items `open` takes, for agents. Without them, `open` takes any id. */
  entries?: readonly MasterDetailEntry[]
}

function refusalReason(options: unknown): { reason: MasterDetailSelectReason; event?: Event } {
  if (typeof options !== "object" || options === null) return { reason: "imperative" }
  const { reason = "imperative", event } = options as ChangeOptions<MasterDetailSelectReason>
  return { reason, event: event instanceof Event ? event : undefined }
}

/** The selection of a list with a detail pane: `open(id)` shows an item's detail, `close()` goes back to the list. */
const masterDetail = definePrimitive({
  name: "master-detail",
  options: { selected: "value", defaultSelected: "value", onSelectedChange: "callback", entries: "value" },
  state: (options: MasterDetailOptions) => ({
    selected: options.selected !== undefined ? options.selected : (options.defaultSelected ?? null),
  }),
  sync: (options) => (options.selected === undefined ? {} : { selected: options.selected }),
  controlled: ["selected"],
  api: (context) => {
    const change = createChange(context)
    const entries = () => context.options().entries
    return {
      // Security: the agent bridge passes arguments unchecked.
      open(id: unknown, options?: ChangeOptions<MasterDetailSelectReason>) {
        const known = entries()
        if (typeof id !== "string" || (known !== undefined && !known.some((entry) => entry.id === id))) {
          const ids = known?.map((entry) => entry.id).join(", ")
          throw new RangeError(`No item "${String(id)}".${ids ? ` Items: ${ids}.` : ""}`)
        }
        if (context.store.get().selected === id) return true
        return settled(change("selected", id, refusalReason(options)), "open", refusalReason(options))
      },
      close(options?: ChangeOptions<MasterDetailSelectReason>) {
        if (context.store.get().selected === null) return true
        return settled(change("selected", null, refusalReason(options)), "close", refusalReason(options))
      },
      items: () => (entries() ?? []).map((entry) => ({ value: entry.id, label: entry.label })),
    }
  },
  slots: (slot) => ({
    root: slot({
      role: "group",
      attrs: (state) => ({ "data-has-selection": state.selected === null ? undefined : "" }),
    }),
  }),
  agent: { actions: ["open", "close"], items: (api) => api.items() },
})

export { masterDetail }
export type { MasterDetailEntry, MasterDetailOptions, MasterDetailSelectReason }
