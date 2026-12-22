import { execFileSync } from "node:child_process"

import { newestDates, pageDates, type Dated } from "./page-dates.ts"
import { readItems, root } from "./registry-data.ts"

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] })

/** Dates for the sitemap, or none in a shallow clone, where every file would carry its one commit's date. */
function lastModified(routes: readonly Dated[]): Record<string, string> {
  let shallow: string
  try {
    shallow = git("rev-parse", "--is-shallow-repository").trim()
  } catch {
    console.warn("sitemap.xml: no git history, so no lastmod")
    return {}
  }
  if (shallow !== "false") {
    console.warn("sitemap.xml: a shallow clone, so no lastmod; check out the full history (fetch-depth: 0)")
    return {}
  }
  const itemFiles = new Map(readItems().map((item) => [item.name, (item.files ?? []).map((file) => file.path)]))
  return pageDates(routes, newestDates(git("log", "--format=%x00%cI", "--name-only", "--no-renames")), itemFiles)
}

export { lastModified }
