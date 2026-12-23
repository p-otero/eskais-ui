import { spawnSync } from "node:child_process"
import { join } from "node:path"

const root = join(import.meta.dirname, "..")

function gitGrep(options: readonly string[], pattern: string, paths: readonly string[]): string {
  const args = ["grep", "--null", "--untracked", "--text", ...options, "-e", pattern, "--", ...paths]
  const { status, stdout, stderr } = spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 2 ** 26 })
  // Spec: git grep exits with 1 when nothing matches.
  if (status !== 0 && status !== 1) throw new Error(`git grep failed: ${stderr}`)
  return stdout
}

/**
 * The files git tracks or would add under `paths` that match, read by one process: opening some 2,400 of them one by
 * one took seconds beside a virus scanner.
 */
export const filesMatching = (options: readonly string[], pattern: string, paths: readonly string[]): string[] =>
  gitGrep(["--files-with-matches", ...options], pattern, paths)
    .split("\0")
    .filter(Boolean)

/** Every match in those files, by file. */
export function matchesByFile(
  options: readonly string[],
  pattern: string,
  paths: readonly string[],
): Map<string, string[]> {
  const found = new Map<string, string[]>()
  for (const line of gitGrep(["--only-matching", ...options], pattern, paths).split("\n")) {
    const [file = "", match] = line.split("\0")
    if (match !== undefined) found.set(file, [...(found.get(file) ?? []), match])
  }
  return found
}
