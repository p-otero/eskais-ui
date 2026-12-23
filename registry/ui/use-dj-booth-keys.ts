import { useEffect, useState } from "react"

import { isRecord } from "@/lib/narrow"

type LayoutMap = { get: (code: string) => string | undefined }

const hasLayoutMap = (keyboard: unknown): keyboard is { getLayoutMap: () => Promise<LayoutMap> } =>
  isRecord(keyboard) && typeof keyboard.getLayoutMap === "function"

const letterOf = (code: string) => code.replace(/^Key/, "")

/**
 * The letter each key code prints on this person's keyboard, from the Keyboard Map API where the browser has it (so Q
 * reads A on an AZERTY keyboard), or the US letter.
 */
function useKeyLetters(): (code: string) => string {
  const [layout, setLayout] = useState<LayoutMap | null>(null)
  useEffect(() => {
    const keyboard: unknown = Reflect.get(navigator, "keyboard")
    if (!hasLayoutMap(keyboard)) return
    let live = true
    keyboard.getLayoutMap().then(
      (map) => {
        if (live) setLayout(map)
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [])
  return (code) => layout?.get(code)?.toUpperCase() ?? letterOf(code)
}

export { useKeyLetters }
