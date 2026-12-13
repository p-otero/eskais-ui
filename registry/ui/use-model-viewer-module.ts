import { useEffect, useEffectEvent, useState } from "react"

type SceneModule = typeof import("@/components/ui/model-viewer-scene")

let loaded: SceneModule | undefined

const loadScene = () =>
  import("@/components/ui/model-viewer-scene").then((module) => {
    loaded = module
    return module
  })

/** The three.js scene, imported once a stage needs it. A failed import is reported, and tried again on the next mount. */
function useModelViewerModule(onFailed: (error: Error) => void) {
  const [module, setModule] = useState(loaded)
  const failed = useEffectEvent((error: unknown) => {
    onFailed(error instanceof Error ? error : new Error(String(error)))
  })
  useEffect(() => {
    if (module) return
    let left = false
    loadScene().then(
      (next) => {
        if (!left) setModule(next)
      },
      (error: unknown) => {
        if (!left) failed(error)
      },
    )
    return () => {
      left = true
    }
  }, [module])
  return module
}

export { loadScene, useModelViewerModule }
