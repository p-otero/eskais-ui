import { useEffect, useState } from "react"

/** True from the second frame after mount, once the browser has laid out and painted what the first render showed. */
function useFirstPaint(enabled = true) {
  const [painted, setPainted] = useState(false)
  useEffect(() => {
    if (!enabled || painted) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        setPainted(true)
      })
    })
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [enabled, painted])
  return painted
}

export { useFirstPaint }
