import { internalNames, movedNames } from "./migrate-entries-table.ts"
import { appSdkImports, lineAt, rewriteImports, rootEntry, type MigrationNote } from "./migrate-source.ts"

const reactEntry = `${rootEntry}/react`
const blocksEntry = "blocks"

const entryOf = new Map(
  Object.entries(movedNames).flatMap(([entry, names]) =>
    names
      .split(/\s+/u)
      .filter((name) => name !== "")
      .map((name) => [name, entry] as const),
  ),
)
const internal = new Set(internalNames.split(/\s+/u).filter((name) => name !== ""))

/**
 * Step 3 of the 0.13 migration: a name `@eskais/app-sdk` or `/react` no longer exports is imported from the entry
 * that does (`defineJob` from `@eskais/app-sdk/live`), and one no entry exports is listed.
 */
export function migrateEntries(source: string): { source: string; notes: MigrationNote[] } {
  const removed = new Set<string>()
  const added: { name: string; entry: string; type: boolean; alias?: string }[] = []
  const notes: MigrationNote[] = []
  for (const declaration of appSdkImports(source)) {
    if (declaration.entry !== rootEntry && declaration.entry !== reactEntry) continue
    const line = lineAt(source, declaration.start)
    for (const name of declaration.names) {
      const entry = entryOf.get(name.name)
      if (entry !== undefined) {
        removed.add(name.alias)
        added.push({
          name: name.name,
          entry: `${rootEntry}/${entry}`,
          type: declaration.type || name.type,
          ...(name.alias === name.name ? {} : { alias: name.alias }),
        })
        if (entry.startsWith(blocksEntry))
          notes.push({
            line,
            message: `${name.name} is plumbing for Eskais UI's blocks now (\`${rootEntry}/${entry}\`), with no stability guarantee across minors: use the hook or block that does this.`,
          })
      } else if (internal.has(name.name))
        notes.push({
          line,
          message: `${name.name} isn't exported in 0.13: it was an internal. Use the define…, hook or block that does this.`,
        })
    }
  }
  if (removed.size === 0) return { source, notes }
  return { source: rewriteImports(source, removed, added), notes }
}
