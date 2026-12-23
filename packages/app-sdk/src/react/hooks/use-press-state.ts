"use client"

import { useState } from "react"

/** Which item's dialog is open and which items are running, for the hooks of a part's actions. */
export function usePressState() {
  const [opened, setOpened] = useState<string | undefined>()
  const [pending, setPendingIds] = useState<ReadonlySet<string>>(() => new Set())
  const setPending = (id: string, running: boolean) => {
    setPendingIds((current) => {
      const next = new Set(current)
      if (running) next.add(id)
      else next.delete(id)
      return next
    })
  }
  return { opened, setOpened, pending, setPending }
}
