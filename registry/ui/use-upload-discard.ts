"use client"

import { useEffect, useEffectEvent } from "react"

/**
 * With `discardOnClose`, a form that closes without saving removes the files it sent from storage. A form that keeps
 * a draft leaves them, since the draft points at them.
 */
function useUploadDiscard(tracker: { discard(): void }, discardOnClose: boolean) {
  const close = useEffectEvent(() => {
    if (discardOnClose) tracker.discard()
  })
  useEffect(
    () => () => {
      close()
    },
    [],
  )
}

export { useUploadDiscard }
