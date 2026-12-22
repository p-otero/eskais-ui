import type { Project } from "./project.ts"

const lists = /\bcolumns\s*(?:[:=]\s*\{?\s*)\[/gu
const words = /(["'])([\w$.]+)\1/gu

/** The keys the app's exports and tables name in their own `columns`, by the definition the file uses. */
export class ShownKeys {
  readonly #project: Project
  readonly #files: readonly string[]
  #lists: { readonly code: string; readonly keys: ReadonlySet<string> }[] | undefined

  constructor(project: Project, files: readonly string[]) {
    this.#project = project
    this.#files = files
  }

  of(resource: string): ReadonlySet<string> {
    this.#lists ??= this.#files.flatMap((file) => this.#listsIn(file))
    const uses = new RegExp(`(?<![\\w$.])${resource.replaceAll("$", "\\$")}(?![\\w$])`, "u")
    return new Set(this.#lists.flatMap(({ code, keys }) => (uses.test(code) ? [...keys] : [])))
  }

  #listsIn(file: string) {
    const { text, code } = this.#project.module(file)
    const keys = new Set(
      [...code.matchAll(lists)].flatMap((match) => {
        const from = match.index + match[0].length
        let depth = 1
        let end = from
        for (; end < code.length && depth > 0; end += 1) depth += { "[": 1, "]": -1 }[code[end] ?? ""] ?? 0
        return [...text.slice(from, end).matchAll(words)].map((found) => found[2] ?? "")
      }),
    )
    return keys.size === 0 ? [] : [{ code, keys }]
  }
}
