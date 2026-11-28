import { useEffect, useRef } from "react"

/** Keeps the title, description, canonical and social tags on the page shown; the first page's are in its HTML. */
function usePageHead(route: string) {
  const shown = useRef(import.meta.env.DEV ? undefined : route)
  useEffect(() => {
    if (shown.current === route) return
    shown.current = route
    void import("../seo/apply-head").then(({ applyHead }) => {
      if (shown.current === route) applyHead(route)
    })
  }, [route])
}

export { usePageHead }
