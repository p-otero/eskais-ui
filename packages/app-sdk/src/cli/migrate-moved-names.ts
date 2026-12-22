import { applyEdits, codeOnly, type Edit, type MigrationNote } from "./migrate-source.ts"

/** Spec: what a 0.12 block's file exported and another file of 0.13 does, by the file it was in. */
export const movedNames: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "resource-screen": {
    ResourceOwnScreen: "resource-own-screen",
    ResourceOwnScreenProps: "resource-own-screen",
    ResourceRecordMissing: "resource-own-screen",
    ResourceRecordMissingProps: "resource-own-screen",
  },
  "resource-cell": { durationText: "field-duration-text", textOf: "field-format" },
  "resource-relation-cell": { RelationLink: "field-format" },
  "resource-export": { isExportFormat: "resource-agent-asked" },
  "resource-selection-bar": { SelectionBarVisibility: "resource-table" },
}

const blockImport = /import\s+(type\s+)?\{([^{}]*)\}\s*from\s*(["'])([^"'\n]*\/)([\w-]+)(\.tsx?)?\3/gu

const importsOf = (source: string) => {
  const code = codeOnly(source)
  return [...source.matchAll(blockImport)].flatMap((match) => {
    const [whole, type = "", list = "", quote = '"', folder = "", file = "", extension = ""] = match
    const moved = movedNames[file]
    if (moved === undefined || !code.startsWith("import", match.index)) return []
    const names = list
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part !== "")
      .map((part) => ({ part, to: moved[part.replace(/^type\s+/u, "").split(/\s+as\s+/u)[0] ?? ""] }))
    if (names.every(({ to }) => to === undefined)) return []
    return [{ start: match.index, end: match.index + whole.length, type, names, quote, folder, file, extension }]
  })
}

export const importsMovedNames = (source: string): boolean => importsOf(source).length > 0

/** Imports each name a block's file no longer exports from the file that has it now. */
export function migrateMovedNames(source: string): { source: string; notes: MigrationNote[] } {
  const edits: Edit[] = importsOf(source).map(({ start, end, type, names, quote, folder, file, extension }) => {
    const files = [...new Set(names.map(({ to }) => to ?? file))]
    const text = files.map((each) => {
      const list = names.filter(({ to }) => (to ?? file) === each).map(({ part }) => part)
      return `import ${type === "" ? "" : "type "}{ ${list.join(", ")} } from ${quote}${folder}${each}${extension}${quote}`
    })
    return { start, end, text: text.join("\n") }
  })
  return { source: applyEdits(source, edits), notes: [] }
}
