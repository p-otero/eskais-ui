import { useEffect, useState, type RefObject } from "react"

function useNearViewport(target: RefObject<Element | null>, margin = "400px") {
  const [near, setNear] = useState(false)
  useEffect(() => {
    const element = target.current
    if (near || !element) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true)
      },
      { rootMargin: margin },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [target, margin, near])
  return near
}

export { useNearViewport }
