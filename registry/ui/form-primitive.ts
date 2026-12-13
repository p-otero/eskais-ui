import { definePrimitive } from "@ui-sdk/core"

import { unavailable } from "@/lib/action-refusal"

type FormRootOptions = {
  /** Without an accessible name, agents don't see the form. */
  named?: boolean
  /** A destructive submit needs a person: agents then press the submit button instead. */
  confirm?: boolean
  /** Why submit is held (an upload still running): an agent's submit is refused with it. */
  blocked?: string | undefined
  onResetRequest?: () => void
}

const formRoot = definePrimitive({
  name: "form",
  options: { named: "boolean", confirm: "boolean", blocked: "string", onResetRequest: "callback" },
  state: (options: FormRootOptions) => ({ named: Boolean(options.named), confirm: Boolean(options.confirm) }),
  sync: (options) => ({ named: Boolean(options.named), confirm: Boolean(options.confirm) }),
  api: (context) => ({
    submit() {
      const form = context.element("root")
      if (!(form instanceof HTMLFormElement))
        return unavailable("submit", "isn't available: the form isn't on the page")
      const blocked = context.options().blocked
      if (blocked !== undefined && blocked !== "")
        return unavailable("submit", `isn't available: ${blocked.replace(/\.$/u, "")}`)
      form.requestSubmit()
      return true
    },
    reset() {
      const onResetRequest = context.options().onResetRequest
      if (!onResetRequest) return unavailable("reset", "isn't offered: there is no onResetRequest")
      onResetRequest()
      return true
    },
  }),
  slots: (slot) => ({
    root: slot({}),
  }),
  agent: { actions: ["submit", "reset"], shown: (state) => state.named && !state.confirm },
})

export { formRoot }
export type { FormRootOptions }
