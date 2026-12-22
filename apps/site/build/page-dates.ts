type Dated = { path: string }

const componentPrefix = "/docs/components/"
const catalogue = "/docs/components"
const site = "apps/site/src/"

/** The newest commit date of every file in `git log --format=%x00%cI --name-only`, in UTC without milliseconds. */
function newestDates(log: string) {
  const dates = new Map<string, string>()
  for (const entry of log.split("\0").slice(1)) {
    const [stamp = "", ...files] = entry.split("\n")
    const date = new Date(stamp.trim()).toISOString().replace(/\.\d{3}Z$/, "Z")
    for (const file of files) {
      const seen = dates.get(file)
      if (file !== "" && (seen === undefined || seen < date)) dates.set(file, date)
    }
  }
  return dates
}

function ownSources(path: string, itemFiles: ReadonlyMap<string, string[]>): string[] {
  if (path === "/") return [`${site}landing/`]
  if (path === catalogue) return [`${site}docs/components-index.tsx`, `${site}content/categories.ts`]
  if (path.startsWith(componentPrefix)) {
    const name = path.slice(componentPrefix.length)
    return [...(itemFiles.get(name) ?? []), `${site}examples/${name}.tsx`, `${site}examples/${name}/`]
  }
  const slug = path.slice("/docs/".length)
  return [`${site}guides/${slug}.tsx`, `${site}guides/${slug}/`]
}

function newestOf(sources: string[], dates: ReadonlyMap<string, string>) {
  let newest: string | undefined
  for (const [file, date] of dates) {
    const matches = sources.some((source) => (source.endsWith("/") ? file.startsWith(source) : file === source))
    if (matches && (newest === undefined || newest < date)) newest = date
  }
  return newest
}

/**
 * When each page last changed, by route, from the commits to its own sources (`itemFiles` lists a component's, by
 * item name); the catalogue, with any component.
 */
function pageDates(
  routes: readonly Dated[],
  dates: ReadonlyMap<string, string>,
  itemFiles: ReadonlyMap<string, string[]>,
) {
  const result: Record<string, string> = {}
  for (const { path } of routes) {
    const date = newestOf(ownSources(path, itemFiles), dates)
    if (date !== undefined) result[path] = date
  }
  const components = Object.entries(result).filter(([path]) => path.startsWith(componentPrefix))
  for (const [, date] of components) {
    const current = result[catalogue]
    if (current === undefined || current < date) result[catalogue] = date
  }
  return result
}

export { newestDates, pageDates }
export type { Dated }
