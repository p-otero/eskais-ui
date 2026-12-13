import { useEffect, useEffectEvent } from "react"

/** Ends ModelScan's transition at once, where its chunk didn't load: the model shows without it. */
function useModelScanSkip({ onHandOff, onDone }: { onHandOff: () => void; onDone: () => void }) {
  const skip = useEffectEvent(() => {
    onHandOff()
    onDone()
  })
  useEffect(() => {
    skip()
  }, [])
}

export { useModelScanSkip }
