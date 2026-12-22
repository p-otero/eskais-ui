"use client"

import { numberFormat, type CellOptions } from "@/components/ui/field-format"
import { useNow } from "@/components/ui/use-now"

const durationUnits = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
] as const

function stateDuration(milliseconds: number, locale: string | undefined) {
  const [unit, size] = durationUnits.find(([, each]) => milliseconds >= each) ?? durationUnits[2]
  const amount = Math.max(1, Math.floor(milliseconds / size))
  return numberFormat(locale, { style: "unit", unit, unitDisplay: "long" }).format(amount)
}

type InStateForProps = Pick<CellOptions, "labels" | "locale" | "now"> & { state: string; at: Date | undefined }

/** A state and how long the record has been in it: "Paid for 3 days". */
function InStateFor({ state, at, labels, locale, now: given }: InStateForProps) {
  const now = useNow({ now: given, intervalMs: 60_000 })
  if (at === undefined) return state
  return labels.inStateFor(state, stateDuration(now - at.getTime(), locale))
}

export { InStateFor }
