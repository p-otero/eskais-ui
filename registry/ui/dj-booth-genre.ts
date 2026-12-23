/** A coarse hint of what a record is, from the voice model's genre classes. */
export const TrackGenre = { techno: "techno", house: "house", drumAndBass: "drum and bass" } as const
export type TrackGenre = (typeof TrackGenre)[keyof typeof TrackGenre]

const genreClasses = { techno: 14, trance: 15, house: 16, disco: 17, drumAndBass: 18, pop: 19, rock: 20 } as const
const minShare = 0.05

const mean = (rows: readonly Float64Array[], read: (row: Float64Array) => number) =>
  rows.reduce((sum, row) => sum + read(row), 0) / Math.max(1, rows.length)

// Spec: AudioSet's trance class fires on hard techno and misses vocal trance, so it counts as techno; house and disco
// are one hint; pop and rock win for a record that is neither. Tagged by genre, 32 of 40 test tracks matched.
/**
 * The record's genre hint from each bar's mean class probabilities: techno (with trance), house (with disco) or drum
 * and bass, whichever the record leans to most; null where pop or rock leans further, or nothing reaches 5 %.
 */
function readGenre(bars: readonly Float64Array[]): TrackGenre | null {
  const c = genreClasses
  const scores = [
    { genre: TrackGenre.techno, score: mean(bars, (row) => Math.max(row[c.techno]!, row[c.trance]!)) },
    {
      genre: TrackGenre.house,
      score: Math.max(
        mean(bars, (row) => row[c.house]!),
        mean(bars, (row) => row[c.disco]!),
      ),
    },
    { genre: TrackGenre.drumAndBass, score: mean(bars, (row) => row[c.drumAndBass]!) },
    { genre: null, score: mean(bars, (row) => Math.max(row[c.pop]!, row[c.rock]!)) },
  ] as const
  const best = scores.reduce<(typeof scores)[number]>((top, each) => (each.score > top.score ? each : top), scores[0])
  return best.score >= minShare ? best.genre : null
}

export { readGenre }
