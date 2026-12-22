import { readdirSync } from "node:fs"
import { join, relative } from "node:path"

const repo = join(import.meta.dirname, "..")
// Spec: the folders tests make their temporary projects in, beside the repository's root.
const watched = [repo, join(repo, "apps", "showcase")]

function entries(): Set<string> {
  return new Set(watched.flatMap((dir) => readdirSync(dir).map((name) => join(dir, name))))
}

/** The run fails when a test leaves a file or folder in the repository's root, or a temporary project beside it. */
export default function setup() {
  const before = entries()
  return () => {
    const left = [...entries()].filter((path) => !before.has(path))
    if (left.length > 0) {
      const names = left.map((path) => relative(repo, path).replaceAll("\\", "/")).join(", ")
      throw new Error(`a test left ${names} in the repository; write under a temporary folder and remove it`)
    }
  }
}
