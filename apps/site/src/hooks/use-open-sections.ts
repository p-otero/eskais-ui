import { useState, useSyncExternalStore } from "react"

type Stored = Record<string, boolean>

const isStored = (value: unknown): value is Stored => typeof value === "object" && value !== null

function parse(text: string | null): Stored {
  try {
    const value: unknown = JSON.parse(text ?? "{}")
    return isStored(value) ? value : {}
  } catch {
    return {}
  }
}

function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const subscribeToNothing = () => () => {}

function lastOpened(stored: Stored) {
  return Object.entries(stored)
    .filter(([, open]) => open)
    .map(([name]) => name)
    .at(-1)
}

/**
 * The current page's section opens whenever the reader arrives in it, and one other section stays open: the last one
 * the reader opened, remembered under `key`, or `defaultOpen` until they open one. Opening a section closes the one
 * opened before it, so the sidebar never piles up open sections above the current page. The server and the first
 * client render know no choices.
 */
function useOpenSections(key: string, current: string | undefined, defaultOpen: string | undefined) {
  const saved = useSyncExternalStore(
    subscribeToNothing,
    () => read(key),
    () => null,
  )
  const [chosen, setChosen] = useState<Stored | undefined>(undefined)
  const [closedHere, setClosedHere] = useState(false)
  const [seen, setSeen] = useState(current)
  if (seen !== current) {
    setSeen(current)
    setClosedHere(false)
  }

  const stored = chosen ?? parse(saved)
  const hasChoice = Object.keys(stored).length > 0
  const extra = hasChoice ? lastOpened(stored) : defaultOpen
  const isOpen = (name: string) => (name === current ? !closedHere : name === extra)
  const setOpen = (name: string, open: boolean) => {
    if (name === current) {
      setClosedHere(!open)
      return
    }
    const next: Stored = { [name]: open }
    setChosen(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      // Spec: Web Storage throws when full or blocked; the sections still open and close for this visit.
    }
  }
  return { isOpen, setOpen }
}

export { useOpenSections }
