"use client"

import { useState, useSyncExternalStore, type KeyboardEvent } from "react"

import { LazyStatus, preloadOn, statusOf, useModuleOnceLoaded, type LazyModule } from "@/components/ui/use-lazy-module"

type LazyTriggerOptions = {
  /** What a press does once the module is here; without it, `pressed` says to open the part. */
  onPress?: () => void
  /** The module couldn't load, for a notice; the next press asks for it again. */
  onFailed?: () => void
  /** The button opens a menu, which the up and down arrows open too. */
  opensMenu?: boolean
}

/**
 * A button that opens a part whose module loads on its own (a menu, a popover): the button is there from the first
 * render, and the part takes its place once the module is here, but never under a focus or a press, which would lose
 * them. Spread `trigger` on a UI SDK Button: its press waits for the module, pending meanwhile, and fails with why it
 * couldn't load, for a person and for an agent.
 */
function useLazyTrigger<Module>(
  module: LazyModule<Module>,
  { onPress, onFailed, opensMenu = false }: LazyTriggerOptions = {},
) {
  const loaded = useModuleOnceLoaded(module)
  const [held, setHeld] = useState(false)
  const [pressed, setPressed] = useState(false)
  const preload = preloadOn(module)
  const press = () => {
    setPressed(true)
    onPress?.()
  }
  const release = () => {
    setHeld(false)
  }
  return {
    /** The module, once its part can take the button's place. */
    loaded: held && !pressed ? undefined : loaded,
    /** The button was pressed before the part was here, which opens as it's drawn. */
    pressed,
    trigger: {
      onPointerEnter: preload.onPointerEnter,
      onFocus: () => {
        setHeld(true)
        preload.onFocus()
      },
      onBlur: release,
      onPointerDown: () => {
        setHeld(true)
      },
      onPointerCancel: release,
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (!opensMenu || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return
        event.preventDefault()
        event.currentTarget.click()
      },
      onClick: () => {
        if (statusOf([module]) === LazyStatus.ready) {
          press()
          return undefined
        }
        // Spec: an agent presses without focusing; the part would take the button's place before the press is done.
        setHeld(true)
        return module.load().then(press, (error: unknown) => {
          onFailed?.()
          throw error
        })
      },
    },
  }
}

// Spec: React subscribes once the component is on the page, and reads again right after.
const createMount = () => {
  let drawn = false
  return {
    isDrawn: () => drawn,
    subscribe: (notify: () => void) => {
      drawn = true
      notify()
      return () => {}
    },
  }
}

/**
 * Whether a popup asked for before it was here is open: from the moment after it's drawn. UI SDK moves the focus into a
 * popup that opens, not into one drawn open, which would leave the arrow keys with nothing to move.
 */
function useOpenOnceDrawn(open: boolean) {
  const [mount] = useState(createMount)
  return useSyncExternalStore(mount.subscribe, mount.isDrawn, mount.isDrawn) && open
}

export { useLazyTrigger, useOpenOnceDrawn }
export type { LazyTriggerOptions }
