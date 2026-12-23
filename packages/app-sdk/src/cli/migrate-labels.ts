import {
  appSdkImports,
  applyEdits,
  argumentsAt,
  codeOnly,
  lineAt,
  rewriteImports,
  rootEntry,
  type Edit,
  type MigrationNote,
} from "./migrate-source.ts"

// Spec: the sections 0.12's `DataLabels` held that are a feature's own labels in 0.13, each with its `…LabelsOf`.
const features = [
  "flow",
  "consent",
  "palette",
  "upload",
  "lines",
  "board",
  "dashboard",
  "schedule",
  "history",
  "thread",
  "series",
  "workflow",
  "assignee",
  "governance",
  "work",
  "editConflict",
  "session",
  "language",
  "tenant",
  "viewSharing",
  "handler",
  "settingsScreen",
  "notificationsScreen",
  "appearanceScreen",
]
const featureSet = new Set(features)
const partOf = (feature: string) => `${feature}LabelsOf`
const recordsPart = "dataLabelsOf"
const part = /^[A-Za-z_$][\w$]*LabelsOf$/u

const sectionNote = (name: string, feature: string) =>
  `\`${name}.${feature}\` is the ${feature} feature's own labels now: \`const ${feature} = useLabels(${partOf(feature)})\` (with the resource as a second argument where it was given), from \`${rootEntry}\`.`
const layerNote =
  "`useDataLayer()` has no `labels` in 0.13: `useLabels(dataLabelsOf)` (from `@eskais/app-sdk`) gives the records' and actions' labels."

type Added = { name: string; entry: string; type: boolean }

function labelsCalls(source: string, code: string, alias: string, edits: Edit[], added: Added[]) {
  const assigned = new Set<string>()
  for (const match of code.matchAll(new RegExp(`(?<![\\w$.])${alias}\\s*\\(`, "gu"))) {
    const open = match.index + match[0].length - 1
    const call = argumentsAt(source, code, open)
    if (call === undefined) continue
    const [first] = call.args
    if (first !== undefined && part.test(first)) continue
    edits.push({ start: open + 1, end: open + 1, text: first === undefined ? recordsPart : `${recordsPart}, ` })
    added.push({ name: recordsPart, entry: rootEntry, type: false })
    const before = code.slice(0, match.index)
    const target = /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*$/u.exec(before)
    if (target?.[1] !== undefined) assigned.add(target[1])
  }
  return assigned
}

function sectionNotes(source: string, code: string, names: ReadonlySet<string>): MigrationNote[] {
  const notes: MigrationNote[] = []
  for (const name of names)
    for (const match of code.matchAll(new RegExp(`(?<![\\w$.])${name}(?:\\?)?\\.([A-Za-z_$][\\w$]*)`, "gu"))) {
      const feature = match[1] ?? ""
      if (featureSet.has(feature))
        notes.push({ line: lineAt(source, match.index), message: sectionNote(name, feature) })
    }
  return notes
}

function layerLabels(source: string, code: string, edits: Edit[], added: Added[], alias: string): MigrationNote[] {
  const notes: MigrationNote[] = []
  const pattern = new RegExp(`(const|let)\\s*\\{([^{}]*)\\}\\s*=\\s*${alias}\\(\\)`, "gu")
  for (const match of code.matchAll(pattern)) {
    const [whole, keyword = "const", inner = ""] = match
    const entries = inner.split(",").map((entry) => entry.trim())
    if (!entries.includes("labels")) {
      if (entries.some((entry) => /^labels\s*:/u.test(entry)))
        notes.push({ line: lineAt(source, match.index), message: layerNote })
      continue
    }
    const rest = entries.filter((entry) => entry !== "labels" && entry !== "")
    const labels = `${keyword} labels = useLabels(${recordsPart})`
    const text =
      rest.length === 0
        ? labels
        : `${keyword} { ${rest.join(", ")} } = ${alias}()\n${indentAt(source, match.index)}${labels}`
    edits.push({ start: match.index, end: match.index + whole.length, text })
    added.push(
      { name: recordsPart, entry: rootEntry, type: false },
      { name: "useLabels", entry: `${rootEntry}/react`, type: false },
    )
  }
  for (const match of code.matchAll(new RegExp(`(?<![\\w$.])${alias}\\(\\)\\.labels\\b`, "gu")))
    notes.push({ line: lineAt(source, match.index), message: layerNote })
  return notes
}

function indentAt(source: string, index: number): string {
  const start = source.lastIndexOf("\n", index - 1) + 1
  return /^[ \t]*/u.exec(source.slice(start))?.[0] ?? ""
}

/**
 * In the 0.13 migration, labels come per feature. `useLabels()` and `useLabels(resource)` ask for the
 * records' labels (`useLabels(dataLabelsOf)`, `useLabels(dataLabelsOf, resource)`), `useDataLayer()`'s `labels`
 * becomes that call, and a feature's section read from them (`labels.work`) is listed with its own `…LabelsOf`.
 */
export function migrateLabels(source: string): { source: string; notes: MigrationNote[] } {
  const imported = appSdkImports(source).flatMap((declaration) => declaration.names)
  const useLabels = imported.find((name) => name.name === "useLabels")
  const useDataLayer = imported.find((name) => name.name === "useDataLayer")
  const useResourceLayer = imported.find((name) => name.name === "useResourceLayer")
  if (useLabels === undefined && useDataLayer === undefined && useResourceLayer === undefined)
    return { source, notes: [] }
  const code = codeOnly(source)
  const edits: Edit[] = []
  const added: Added[] = []
  const assigned =
    useLabels === undefined ? new Set<string>() : labelsCalls(source, code, useLabels.alias, edits, added)
  const layers = [useDataLayer, useResourceLayer].flatMap((hook) => (hook === undefined ? [] : [hook.alias]))
  if (layers.some((alias) => new RegExp(`\\{[^{}]*\\blabels\\b[^{}]*\\}\\s*=\\s*${alias}\\(`, "u").test(code)))
    assigned.add("labels")
  const notes = [
    ...sectionNotes(source, code, assigned),
    ...(useDataLayer === undefined ? [] : layerLabels(source, code, edits, added, useDataLayer.alias)),
  ]
  if (edits.length === 0) return { source, notes }
  return { source: rewriteImports(applyEdits(source, edits), new Set(), added), notes }
}
