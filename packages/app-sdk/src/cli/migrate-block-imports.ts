import {
  applyEdits,
  argumentsAt,
  codeOnly,
  rewriteImports,
  rootEntry,
  type Edit,
  type MigrationNote,
} from "./migrate-source.ts"

const reactEntry = `${rootEntry}/react`

/** Spec: what 0.12's `resource-actions` block exported and 0.13's package does. */
const moved = ["runActionNow", "runsAtOnce"]
const notice = "showNotice"

const blockImport = /import\s*\{([^{}]*)\}\s*from\s*(["'])([^"'\n]*\/resource-actions)\2[ \t]*;?/gu

function argumentStart(code: string, open: number, index: number): number | undefined {
  let depth = 0
  let commas = 0
  for (let at = open + 1; at < code.length; at += 1) {
    const char = code[at] ?? ""
    if ("([{".includes(char)) depth += 1
    else if (")]}".includes(char)) {
      if (depth === 0) return undefined
      depth -= 1
    } else if (char === "," && depth === 0) {
      commas += 1
      if (commas === index) return at + 1 + (/^\s*/u.exec(code.slice(at + 1))?.[0].length ?? 0)
    }
  }
  return undefined
}

function blockImports(source: string) {
  const code = codeOnly(source)
  return [...source.matchAll(blockImport)].filter((match) => code.startsWith("import", match.index))
}

export function importsMovedBlockNames(source: string): boolean {
  return blockImports(source).some((match) =>
    (match[1] ?? "").split(",").some((part) => moved.includes(part.trim().split(/\s+as\s+/u)[0] ?? "")),
  )
}

/**
 * `runActionNow` and `runsAtOnce` come from the package now: 0.12's block took `onDone` fifth, and 0.13's `notify`,
 * so each call passes the block's `showNotice` there, which shows its notice as 0.12's did.
 */
export function migrateBlockImports(source: string): { source: string; notes: MigrationNote[] } {
  const code = codeOnly(source)
  const edits: Edit[] = []
  const added: { name: string; entry: string; type: boolean; alias?: string }[] = []
  for (const match of blockImports(source)) {
    const parts = (match[1] ?? "")
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part !== "")
    const names = parts.map((part) => {
      const [name = "", alias = name] = part.split(/\s+as\s+/u)
      return { part, name: name.replace(/^type\s+/u, ""), alias }
    })
    const leaving = names.filter((name) => moved.includes(name.name))
    if (leaving.length === 0) continue
    const runner = leaving.find((name) => name.name === "runActionNow")
    let notifies = false
    if (runner !== undefined)
      for (const call of code.matchAll(new RegExp(`(?<![\\w$.])${runner.alias}\\s*\\(`, "gu"))) {
        const open = call.index + call[0].length - 1
        const parsed = argumentsAt(source, code, open)
        if (parsed === undefined || parsed.args.length < 4 || parsed.args.length > 5) continue
        notifies = true
        const close = parsed.end - 1
        const fifth = argumentStart(code, open, 4)
        edits.push(
          fifth === undefined
            ? { start: close, end: close, text: `, ${notice}` }
            : { start: fifth, end: fifth, text: `${notice}, ` },
        )
      }
    const kept = names.filter((name) => !moved.includes(name.name)).map((name) => name.part)
    const withNotice = notifies && !names.some((name) => name.alias === notice) ? [...kept, notice] : kept
    const text =
      withNotice.length === 0
        ? ""
        : `import { ${withNotice.join(", ")} } from ${match[2] ?? '"'}${match[3] ?? ""}${match[2] ?? '"'}`
    edits.push({ start: match.index, end: match.index + match[0].length, text })
    for (const name of leaving)
      added.push({
        name: name.name,
        entry: reactEntry,
        type: false,
        ...(name.alias === name.name ? {} : { alias: name.alias }),
      })
  }
  if (edits.length === 0) return { source, notes: [] }
  return { source: rewriteImports(applyEdits(source, edits), new Set(), added), notes: [] }
}
