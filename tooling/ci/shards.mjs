import { pathToFileURL } from "node:url"

import { checks } from "./checks.mjs"

/** Packs checks into shards of about `target` minutes, longest first, each into the shortest shard so far. */
function shard(selected, suite, target = 6, max = 8) {
  const total = selected.reduce((sum, check) => sum + check.minutes, 0)
  const count = Math.min(max, Math.max(1, Math.ceil(total / target)), selected.length)
  const shards = Array.from({ length: count }, () => ({ minutes: 0, checks: [] }))
  const ordered = selected.toSorted((a, b) => b.minutes - a.minutes || a.id.localeCompare(b.id))
  for (const check of ordered) {
    const shortest = shards.reduce((best, entry) => (entry.minutes < best.minutes ? entry : best))
    shortest.checks.push(check.id)
    shortest.minutes += check.minutes
  }
  return shards
    .filter((entry) => entry.checks.length > 0)
    .map((entry, index) => ({
      suite,
      shard: `${suite}-${String(index + 1)}`,
      checks: entry.checks.join(","),
      minutes: Math.round(entry.minutes * 10) / 10,
    }))
}

/** Every check of both suites, in shards: the CI matrix when nothing narrows what runs. */
function allShards() {
  return ["showcase", "compiler"].flatMap((suite) =>
    shard(
      checks.filter((check) => check.suites.includes(suite)),
      suite,
    ),
  )
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) console.log(JSON.stringify({ include: allShards() }))

export { allShards, shard }
