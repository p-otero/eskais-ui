import { useEffect, useEffectEvent, useLayoutEffect, useRef, type RefObject } from "react"

import {
  createSafeVaultStage,
  supportsSafeVaultStage,
  type SafeVaultStage,
  type VaultInput,
} from "@/components/ui/safe-vault-stage"
import type { SafeVaultRenderer } from "@/components/ui/use-safe-vault-motion"

/**
 * Puts the 3D safe behind the dial in `host` as soon as it's near the viewport, with the plaque in `layer` on its back
 * wall, and hands it each motion. `onRenderer` says `3d` once it shows and `drawn` when there's no WebGL or it fails.
 */
function useSafeVaultStage(
  host: RefObject<HTMLElement | null>,
  layer: RefObject<HTMLElement | null>,
  input: VaultInput & { onRenderer: (renderer: SafeVaultRenderer) => void },
) {
  const stage = useRef<SafeVaultStage | null>(null)
  const { motion, numbers, onRenderer } = input
  const rendered = useEffectEvent((renderer: SafeVaultRenderer) => {
    onRenderer(renderer)
  })

  useLayoutEffect(() => {
    const element = host.current
    const contents = layer.current
    if (!element || !contents) return
    if (!supportsSafeVaultStage()) {
      rendered("drawn")
      return
    }
    const created = createSafeVaultStage(element, {
      layer: contents,
      onRenderer: (webgl) => {
        rendered(webgl ? "3d" : "drawn")
      },
    })
    stage.current = created
    return () => {
      created.dispose()
      stage.current = null
      rendered("pending")
    }
  }, [host, layer])

  useEffect(() => {
    stage.current?.update({ motion, numbers })
  }, [motion, numbers])
}

export { useSafeVaultStage }
