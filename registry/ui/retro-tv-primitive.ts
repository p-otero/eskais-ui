import { definePrimitive } from "@ui-sdk/core"
import type { ToggleController } from "@ui-sdk/core/toggle"

import { settled, unavailable } from "@/lib/action-refusal"

type RetroTvSwitch = Pick<ToggleController, "isPressed" | "setPressed">

type RetroTvOptions = {
  power?: RetroTvSwitch
  disabled?: boolean
}

function switchTo(options: RetroTvOptions, on: boolean, action: string, event: Event | undefined) {
  if (options.disabled) return unavailable(action, "isn't available while the set is disabled", { event })
  if (!options.power) return unavailable(action, "isn't available: the power button isn't ready", { event })
  if (options.power.isPressed() === on) return true
  return settled(options.power.setPressed(on, { reason: "imperative", event }), action, { event })
}

// Spec: registered as lengths, the screen's size computes to pixels on the picture, so a container inside it reads the
// screen's size and not its own. An `@property` in the item's css would be appended again by every `shadcn add`.
let screenSizeRegistered = false
function registerScreenSize() {
  if (screenSizeRegistered || typeof CSS === "undefined" || !("registerProperty" in CSS)) return
  screenSizeRegistered = true
  for (const name of ["--retro-tv-screen-width", "--retro-tv-screen-height"]) {
    try {
      CSS.registerProperty({ name, syntax: "<length>", inherits: true, initialValue: "0px" })
    } catch {}
  }
}

/** A retro TV's agent surface: the power button is UI SDK's toggle, pressed while the set is on. */
const retroTv = definePrimitive({
  name: "retro-tv",
  options: { power: "value", disabled: "value" },
  // Workaround: not `disabled`: the bridge would hide every action from a disabled part without saying why.
  state: (options: RetroTvOptions) => ({ inert: Boolean(options.disabled) }),
  sync: (options) => ({ inert: Boolean(options.disabled) }),
  api: (context) => ({
    /** Turns the set on; `true` when it already is. */
    powerOn(event?: Event) {
      return switchTo(context.options(), true, "powerOn", event)
    },
    /** Turns the set off, with the picture collapsing to a dot; `true` when it already is. */
    powerOff(event?: Event) {
      return switchTo(context.options(), false, "powerOff", event)
    },
  }),
  slots: (slot) => ({
    root: slot({
      role: "group",
      bind: () => {
        registerScreenSize()
        return undefined
      },
      attrs: (state) => ({ "data-disabled": state.inert ? "" : undefined }),
    }),
  }),
  agent: { actions: ["powerOn", "powerOff"] },
})

export { retroTv }
export type { RetroTvOptions, RetroTvSwitch }
