import type { PrimitiveHandle } from "@ui-sdk/react/primitive"
import { useEffect, useEffectEvent } from "react"

import type { scheduleGantt } from "@/components/ui/schedule-gantt-primitive"

/** Runs `reveal` when focus moves to a bar that isn't rendered: the row has to render before it can take focus. */
function useGanttReveal({ api }: PrimitiveHandle<typeof scheduleGantt>, reveal: (task: string, row: number) => void) {
  const onReveal = useEffectEvent(reveal)
  useEffect(() => api.revealWith(onReveal), [api])
}

export { useGanttReveal }
