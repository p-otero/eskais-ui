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

/**
 * The current page's section opens whenever the reader arrives in it; every other section keeps the reader's last
 * choice, remembered under `key`. The server and the first client render know no choices.
 */
function useOpenSections(key: string, current: string | undefined, defaultOpen: string | undefined) {
  const saved = useSyncExternalStore(
    subscribeToNothing,
    () => read(key),
    () => null,
  )
  const [chosen, setChosen] = useState<Stored>({})
  const [closedHere, setClosedHere] = useState(false)
  const [seen, setSeen] = useState(current)
  if (seen !== current) {
    setSeen(current)
    setClosedHere(false)
  }

  const stored = { ...parse(saved), ...chosen }
  const isOpen = (name: string) => (name === current ? !closedHere : (stored[name] ?? name === defaultOpen))
  const setOpen = (name: string, open: boolean) => {
    if (name === current) setClosedHere(!open)
    setChosen((choices) => ({ ...choices, [name]: open }))
    try {
      localStorage.setItem(key, JSON.stringify({ ...stored, [name]: open }))
    } catch {
      // Spec: Web Storage throws when full or blocked; the sections still open and close for this visit.
    }
  }
  return { isOpen, setOpen }
}

export { useOpenSections }
