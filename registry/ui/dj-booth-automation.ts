import {
  lane,
  laneEnd,
  moveLane,
  sampled,
  settleLane,
  shortestMove,
  valueAt,
  type Lane,
} from "@/components/ui/dj-booth-lanes"

const scheduleLeadSeconds = 0.005
const curveGapSeconds = 0.0005
const fewestPointsPerSecond = 500
const mostPointsPerSecond = 8000
const pointsPerShortestMove = 16
const mostPoints = 200_000

type HoldingParam = AudioParam & { cancelAndHoldAtTime?: (time: number) => AudioParam }

function holdFrom(param: HoldingParam, time: number, value: number) {
  // Workaround: Firefox has no cancelAndHoldAtTime, so it drops every scheduled value and sets the current one.
  if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(time)
  else {
    param.cancelScheduledValues(0)
    param.setValueAtTime(value, time)
  }
}

type Binding = { param: AudioParam; lanes: readonly string[]; read: (time: number) => number }

/**
 * Lanes by name, and the AudioParams that follow them. A move reschedules every param bound to its lane as one value
 * curve from now to the end of its lanes' last move, so the audio thread plays it to the sample.
 */
function createAutomation(clock: () => number) {
  const lanes = new Map<string, Lane>()
  const bindings = new Set<Binding>()

  const read = (name: string, time: number) => {
    const found = lanes.get(name)
    return found ? valueAt(found, time) : 0
  }

  const schedule = (binding: Binding) => {
    const now = clock() + scheduleLeadSeconds
    const watched = binding.lanes.map((name) => lanes.get(name) ?? lane(0))
    const end = Math.max(...watched.map(laneEnd))
    holdFrom(binding.param, now, binding.param.value)
    binding.param.setValueAtTime(binding.read(now), now)
    const start = now + curveGapSeconds
    if (end <= start) {
      if (end > now) binding.param.setValueAtTime(binding.read(end), end)
      return
    }
    const shortest = Math.min(...watched.map((watching) => shortestMove(watching, now)))
    const density = Math.min(mostPointsPerSecond, Math.max(fewestPointsPerSecond, pointsPerShortestMove / shortest))
    const count = Math.min(mostPoints, Math.max(pointsPerShortestMove, Math.ceil((end - start) * density) + 1))
    binding.param.setValueCurveAtTime(sampled(binding.read, start, end, count), start, end - start)
  }

  return {
    /** Starts a lane at `value` if it has none yet. */
    define(name: string, value: number) {
      if (!lanes.has(name)) lanes.set(name, lane(value))
    },
    read,
    lane: (name: string) => lanes.get(name),
    /** Moves a lane to `value` from `at`, over `over` seconds, and reschedules the params that follow it. */
    move(name: string, value: number, at: number, over = 0) {
      const now = clock()
      const current = settleLane(lanes.get(name) ?? lane(value), now)
      lanes.set(name, moveLane(current, value, Math.max(at, now), over))
      for (const binding of bindings) if (binding.lanes.includes(name)) schedule(binding)
    },
    /** Makes `param` follow `read` of these lanes from now on; returns how to stop. */
    bind(param: AudioParam, names: readonly string[], reader: (time: number) => number) {
      const binding: Binding = { param, lanes: names, read: reader }
      bindings.add(binding)
      schedule(binding)
      return () => {
        bindings.delete(binding)
      }
    },
    /** Whether a lane is moving or has a move to come. */
    busy: (name: string) => laneEnd(lanes.get(name) ?? lane(0)) > clock(),
  }
}

type Automation = ReturnType<typeof createAutomation>

export { createAutomation }
export type { Automation }
