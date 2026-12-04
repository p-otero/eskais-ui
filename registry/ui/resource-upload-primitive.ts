import { definePrimitive } from "@ui-sdk/core"

import { unavailable, type ActionCall } from "@/lib/action-refusal"

/** A file's action answers `true`, or why it can't run (`invoice.pdf isn't waiting or uploading`). */
type ResourceUploadAnswer = true | string

type ResourceUploadHandle = {
  /** The files: the ones being sent, then the stored ones, each by its id and a label with its state. */
  entries(): { value: string; label: string }[]
  cancel(file: string): ResourceUploadAnswer
  retry(file: string): ResourceUploadAnswer
  remove(file: string): ResourceUploadAnswer
}

const sentence = (why: string) => why.trim().replace(/[.!?…]\s*$/u, "")

function act(
  action: "cancel" | "retry" | "remove",
  handle: ResourceUploadHandle | undefined,
  file: unknown,
  call: ActionCall,
) {
  if (!handle) return unavailable(action, "isn't available: the upload isn't ready", call)
  if (typeof file !== "string" || file === "")
    return unavailable(action, "isn't available: it needs a file's id or name", call)
  const answer = handle[action](file)
  return answer === true ? true : unavailable(action, `isn't available: ${sentence(answer)}`, call)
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
