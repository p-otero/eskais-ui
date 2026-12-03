/** A seeded random source: the same seed gives the same sequence, everywhere. */
export type Rng = {
  /** A number in [0, 1). */
  next(): number
  /** An integer in [min, max], both included. */
  int(min: number, max: number): number
  pick<T>(values: readonly T[]): T
  bool(probability?: number): boolean
}

// Perf: mulberry32, a 32-bit generator that is fast, small and good enough for fixtures; never for secrets.
export function createRng(seed = 1): Rng {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1))
  return {
    next,
    int,
    pick<T>(values: readonly T[]): T {
      if (values.length === 0) throw new RangeError("Can't pick from an empty list.")
      return values[int(0, values.length - 1)]!
    },
    bool: (probability = 0.5) => next() < probability,
  }
}
