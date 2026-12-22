import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type ActionCall, type UnavailableWording } from "@/lib/action-refusal"

type ResourceUploadAnswer = true | string

type ResourceUploadHandle = {
  /** `labels.refusal`: the refusal's sentence in the reader's language. */
  refusal?: UnavailableWording
  /** The files: the ones being sent, then the stored ones, each by its id and a label with its state. */
  entries(): { value: string; label: string }[]
  cancel(file: string): ResourceUploadAnswer
  retry(file: string): ResourceUploadAnswer
  remove(file: string): ResourceUploadAnswer
}

/** What an agent can do to one upload. */
export const ResourceUploadAction = {
  cancel: "cancel",
  retry: "retry",
  remove: "remove",
} as const
export type ResourceUploadAction = (typeof ResourceUploadAction)[keyof typeof ResourceUploadAction]

function act(action: ResourceUploadAction, handle: ResourceUploadHandle | undefined, file: unknown, call: ActionCall) {
  if (!handle) return unavailable(action, "isn't available: the upload isn't ready", call)
  if (typeof file !== "string" || file === "")
    return unavailable(action, "isn't available: it needs a file's id or name", call)
  const answer = handle[action](file)
  return answer === true ? true : unavailableBecause(action, answer, handle.refusal, call)
}

// Security: the agent bridge passes arguments unchecked; the handle finds the file by its id or name, or refuses.
const resourceUpload = definePrimitive({
  name: "resource-upload",
  options: { handle: "value" },
  state: (_options: { handle?: ResourceUploadHandle }) => ({}),
  api: (context) => ({
    cancel: (file?: unknown, call?: ActionCall) => act("cancel", context.options().handle, file, call),
    retry: (file?: unknown, call?: ActionCall) => act("retry", context.options().handle, file, call),
    remove: (file?: unknown, call?: ActionCall) => act("remove", context.options().handle, file, call),
    entries: () => context.options().handle?.entries() ?? [],
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["cancel", "retry", "remove"], items: (api) => api.entries() },
})

export { resourceUpload }
export type { ResourceUploadAnswer, ResourceUploadHandle }
