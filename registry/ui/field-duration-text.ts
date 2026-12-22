const pad = (part: number) => String(part).padStart(2, "0")

const isoDuration = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/u

/** Whole seconds, or an ISO 8601 duration (`PT1H30M`), as `1:30:00`. */
function durationText(value: unknown): string | undefined {
  let seconds: number | undefined
  if (typeof value === "number" && Number.isFinite(value)) seconds = Math.round(value)
  else if (typeof value === "string") {
    const match = isoDuration.exec(value)
    if (match)
      seconds =
        Number(match[1] ?? 0) * 86_400 +
        Number(match[2] ?? 0) * 3600 +
        Number(match[3] ?? 0) * 60 +
        Math.round(Number(match[4] ?? 0))
  }
  if (seconds === undefined) return undefined
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  return hours > 0 ? `${String(hours)}:${pad(minutes)}:${pad(rest)}` : `${String(minutes)}:${pad(rest)}`
}

export { durationText }
