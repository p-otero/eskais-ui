import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"

type NotificationMatrixChoice = { value: string; label: string }

type NotificationMatrixRow = NotificationMatrixChoice & { on: Record<string, boolean> }

type NotificationMatrixHandle = {
  /** `labels.refusal`: the refusal's sentence in the reader's language. */
  refusal?: UnavailableWording
  kinds: readonly NotificationMatrixChoice[]
  columns: readonly NotificationMatrixChoice[]
  rows(): NotificationMatrixRow[]
  isOn(kind: string, column: string): boolean
  /** Why no box can change now, like a session that may not change the settings. */
  locked(): string | undefined
  set(kind: string, column: string, on: boolean): void
}

const listed = (choices: readonly NotificationMatrixChoice[]) =>
  choices.map((choice) => JSON.stringify(choice.value)).join(", ")

function pick(choices: readonly NotificationMatrixChoice[], input: unknown) {
  if (typeof input !== "string") return undefined
  const wanted = input.trim().toLocaleLowerCase()
  return (
    choices.find((choice) => choice.value === input) ??
    choices.find((choice) => choice.label.toLocaleLowerCase() === wanted)
  )
}

// Security: the agent bridge passes arguments unchecked; a kind and a column must be ones the matrix shows.
const notificationMatrixAgent = definePrimitive({
  name: "notification-matrix",
  options: { handle: "value" },
  state: (_options: { handle?: NotificationMatrixHandle }) => ({}),
  api: (context) => {
    return {
      /** Each kind with, per column, whether its box is checked. */
      cells: () => context.options().handle?.rows() ?? [],
      /** Checks (`on`, the default) or clears one kind's box in one column, each by value or label. */
      setCell: (kind?: unknown, column?: unknown, on?: unknown) => {
        const handle = context.options().handle
        if (!handle) return unavailable("setCell", "isn't available: the preferences aren't ready")
        const row = pick(handle.kinds, kind)
        if (!row)
          return unavailable("setCell", `has no kind ${JSON.stringify(kind)}; the kinds are ${listed(handle.kinds)}`)
        const cell = pick(handle.columns, column)
        if (!cell)
          return unavailable(
            "setCell",
            `has no column ${JSON.stringify(column)}; the columns are ${listed(handle.columns)}`,
          )
        if (on !== undefined && typeof on !== "boolean")
          return unavailable("setCell", `takes true or false to check or clear the box, not ${JSON.stringify(on)}`)
        const checked = on ?? true
        if (handle.isOn(row.value, cell.value) === checked) return true
        const why = handle.locked()
        if (why !== undefined) return unavailableBecause("setCell", why, handle.refusal)
        handle.set(row.value, cell.value, checked)
        return true
      },
    }
  },
  slots: (slot) => ({ root: slot({}) }),
  agent: { actions: ["cells", "setCell"], items: (api) => api.cells() },
})

export { notificationMatrixAgent }
export type { NotificationMatrixChoice, NotificationMatrixHandle, NotificationMatrixRow }
