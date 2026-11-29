import { definePrimitive } from "@ui-sdk/core"

const none: readonly never[] = []

type SetTableRemovalOptions = {
  /** Removes a set by its id, name or number. */
  onRemove?: (set: unknown, event?: Event) => unknown
  items?: readonly { value: string; label: string }[]
}

// Security: `remove` apart from the table's other actions, so it carries `data-agent-confirm` and they don't.
const setTableRemoval = definePrimitive({
  name: "set-table-removal",
  options: { onRemove: "action", items: "value" },
  state: (options: SetTableRemovalOptions) => ({ items: options.items ?? none }),
  sync: (options) => ({ items: options.items ?? none }),
  api: (context) => ({
    remove(set: unknown, event?: Event) {
      return context.options().onRemove?.(set, event) ?? false
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["remove"] },
})

export { setTableRemoval }
