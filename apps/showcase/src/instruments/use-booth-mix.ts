import type { createAgent } from "@ui-sdk/react/agent"
import { useEffect, useEffectEvent, useState } from "react"

import type { BoothStatus } from "@/components/ui/dj-booth-agent"
import { useDjCrate, type DjLoop } from "@/components/ui/use-dj-crate"
import { isRecord } from "@/lib/narrow"

import { createAgentMix, type Letter } from "./dj-booth-mix"

type Agent = ReturnType<typeof createAgent>

const loops: readonly DjLoop[] = [
  { title: "Loop 01", bpm: 126, bars: 64, root: 57, seed: 0 },
  { title: "Loop 02", bpm: 124, bars: 64, root: 53, seed: 1 },
]

const records: Record<Letter, string> = { A: "Loop 01", B: "Loop 02" }
const boothLabel = "DJ booth"
const tickMs = 120

const isStatus = (value: unknown): value is BoothStatus =>
  isRecord(value) && isRecord(value.A) && isRecord(value.B) && typeof value.powered === "boolean"

function boothStatus(agent: Agent) {
  const entry = agent.snapshot().find((component) => component.component === "dj-booth")
  return entry && isStatus(entry.value) ? entry.value : null
}

/**
 * Presses the crate, and once `start` is called plays a set through `agent`, the page's bridge, as any agent would: it
 * reads the booth from the snapshot and sends `load`, `start`, `move`… steps by the booth's label.
 */
function useBoothMix(agent: Agent) {
  const crate = useDjCrate(loops)
  const [mixing, setMixing] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const failed = useEffectEvent((message: string) => {
    setFailure(message)
  })

  useEffect(() => {
    if (!mixing) return
    const mix = createAgentMix(records)
    let busy = false
    const id = setInterval(() => {
      const status = boothStatus(agent)
      if (busy || !status?.powered) return
      const steps = mix.next(status)
      if (steps.length === 0) return
      busy = true
      void agent
        .act({ steps: steps.map(({ action, args }) => ({ ref: boothLabel, action, args })) })
        .then((result) => {
          if (!result.ok) failed(result.error?.message ?? "A step failed.")
        })
        .finally(() => {
          busy = false
        })
    }, tickMs)
    return () => {
      clearInterval(id)
    }
  }, [agent, mixing])

  return {
    crate,
    mixing,
    failure,
    start: () => {
      setMixing(true)
    },
  }
}

export { boothLabel, useBoothMix }
