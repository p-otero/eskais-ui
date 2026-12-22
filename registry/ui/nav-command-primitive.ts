import type { PaletteEntry } from "@eskais/app-sdk/features"
import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"

type NavCommandHandle = {
  refusal?: UnavailableWording
  /** Lists what the palette offers for `text`, records found included, as the group's items once they're read. */
  search(text: string): Promise<readonly PaletteEntry[]>
  /** The last search's entries; what the palette offers with no text before any. */
  entries(): readonly PaletteEntry[]
  /** Why `value` can't run through this group, or nothing. */
  refuse(value: string, approved: boolean): string | undefined
  run(value: string): Promise<unknown>
}

const notReady = "isn't available: the palette isn't ready"

function runThrough(handle: NavCommandHandle | undefined, value: unknown, approved: boolean) {
  if (!handle) return unavailable("run", notReady)
  const why = handle.refuse(String(value), approved)
  return why === undefined ? handle.run(String(value)) : unavailableBecause("run", why, handle.refusal)
}

// Security: the agent bridge passes arguments unchecked; the handle runs only an entry the palette offers.
const navCommand = definePrimitive({
  name: "nav-command",
  options: { handle: "value" },
  state: (_options: { handle?: NavCommandHandle }) => ({}),
  api: (context) => ({
    search(text?: unknown) {
      const handle = context.options().handle
      return handle ? handle.search(typeof text === "string" ? text : "") : unavailable("search", notReady)
    },
    run: (value?: unknown) => runThrough(context.options().handle, value, false),
    entries: () => context.options().handle?.entries() ?? [],
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["search", "run"], items: (api) => api.entries() },
})

// Security: the agent bridge passes arguments unchecked; the handle runs only a command that needs approval.
const navCommandConfirm = definePrimitive({
  name: "nav-command-confirm",
  options: { handle: "value" },
  state: (_options: { handle?: NavCommandHandle }) => ({}),
  api: (context) => ({
    run: (value?: unknown) => runThrough(context.options().handle, value, true),
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["run"] },
})

export { navCommand, navCommandConfirm }
export type { NavCommandHandle }
