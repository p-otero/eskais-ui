import { useState } from "react"

const keyOf = (id: string) => `projects:draft:${id}`

/** A text kept in this browser until it's sent: a reload or a closed tab doesn't lose it. */
export function useDraft(id: string) {
  const [text, setText] = useState(() => window.localStorage.getItem(keyOf(id)) ?? "")
  const change = (next: string) => {
    setText(next)
    if (next === "") window.localStorage.removeItem(keyOf(id))
    else window.localStorage.setItem(keyOf(id), next)
  }
  return [text, change] as const
}
