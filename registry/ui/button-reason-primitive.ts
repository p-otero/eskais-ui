import { definePrimitive } from "@ui-sdk/core"
import type { ButtonState } from "@ui-sdk/core/button"

/**
 * A button that's off and says why. A person's press does nothing but show the reason, a form doesn't submit through
 * it, and an agent reads the reason as its description. Workaround: UI SDK's bridge (0.1.0-beta.25) refuses a press on
 * a disabled component with its own sentence before any of the component's code runs, so the reason reaches an agent
 * through the snapshot only.
 */
const buttonReason = definePrimitive({
  name: "button",
  options: { type: "string" },
  state: (options: { type?: string }) => ({ type: options.type ?? "button" }),
  sync: (options) => ({ type: options.type ?? "button" }),
  api: () => ({}),
  slots: (slot) => ({
    root: slot<{}, ButtonState>({
      role: "button",
      focus: "native",
      press: () => false,
      state: () => ({ disabled: true, pending: false, error: null }),
      attrs: (state) => ({ type: state.type, "aria-disabled": "true", "data-disabled": "" }),
      on: {
        click: (event) => {
          event.preventDefault()
        },
      },
    }),
    description: slot({}),
  }),
  agent: { actions: [] },
})

export { buttonReason }
