import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type ActionCall, type UnavailableWording } from "@/lib/action-refusal"

type ResourceLinesAnswer = true | string

type ResourceLinesHandle = {
  /** `labels.refusal`: the refusal's sentence in the reader's language. */
  refusal?: UnavailableWording
  /** Each line by its number from 1, with a label that names it and its values. */
  entries(): { value: string; label: string }[]
  add(values: unknown): ResourceLinesAnswer
  remove(line: string): ResourceLinesAnswer
  moveUp(line: string): ResourceLinesAnswer
  moveDown(line: string): ResourceLinesAnswer
}

const lineOf = (line: unknown) => (typeof line === "number" ? String(line) : typeof line === "string" ? line : "")

/** What an agent can do to one line. */
export const ResourceLinesAction = {
  remove: "remove",
  moveUp: "moveUp",
  moveDown: "moveDown",
} as const
export type ResourceLinesAction = (typeof ResourceLinesAction)[keyof typeof ResourceLinesAction]

function act(action: ResourceLinesAction, handle: ResourceLinesHandle | undefined, line: unknown, call: ActionCall) {
  if (!handle) return unavailable(action, "isn't available: the lines aren't ready", call)
  const named = lineOf(line).trim()
  if (named === "") return unavailable(action, "isn't available: it needs a line's number", call)
  const answer = handle[action](named)
  return answer === true ? true : unavailableBecause(action, answer, handle.refusal, call)
}

// Security: the agent bridge passes arguments unchecked; the handle finds the line by its number and keeps only the
// values of the lines' own fields.
const resourceLines = definePrimitive({
  name: "resource-lines",
  options: { handle: "value" },
  state: (_options: { handle?: ResourceLinesHandle }) => ({}),
  api: (context) => ({
    add(values?: unknown, call?: ActionCall) {
      const handle = context.options().handle
      if (!handle) return unavailable("add", "isn't available: the lines aren't ready", call)
      const answer = handle.add(values)
      return answer === true ? true : unavailableBecause("add", answer, handle.refusal, call)
    },
    remove: (line?: unknown, call?: ActionCall) => act("remove", context.options().handle, line, call),
    moveUp: (line?: unknown, call?: ActionCall) => act("moveUp", context.options().handle, line, call),
    moveDown: (line?: unknown, call?: ActionCall) => act("moveDown", context.options().handle, line, call),
    entries: () => context.options().handle?.entries() ?? [],
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["add", "remove", "moveUp", "moveDown"], items: (api) => api.entries() },
})

export { resourceLines }
export type { ResourceLinesAnswer, ResourceLinesHandle }
