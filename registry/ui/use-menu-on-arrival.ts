"use client"

import { createMenuController } from "@ui-sdk/react/menu"
import { useEffect, useEffectEvent, useRef, useState } from "react"

/**
 * The controller of a menu that may have been `asked` for before it was here: it opens as soon as it's drawn, with the
 * focus on its first item. UI SDK moves no focus into a menu drawn open, which would leave the arrow keys with nothing
 * to move.
 */
function useMenuOnArrival(asked: boolean) {
  const [controller] = useState(() => createMenuController())
  useEffect(() => {
    if (asked) void controller.open({ focus: "first" })
  }, [asked, controller])
  return controller
}

/** Runs what a button does as soon as it's drawn, when it was `asked` for before it was here. */
function usePressOnArrival(asked: boolean, press: () => void) {
  const onArrival = useEffectEvent(press)
  const isDone = useRef(false)
  useEffect(() => {
    if (!asked || isDone.current) return
    isDone.current = true
    onArrival()
  }, [asked])
}

export { useMenuOnArrival, usePressOnArrival }
