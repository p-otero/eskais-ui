import { actionEdits } from "./fields/action.ts"
import { shortIds } from "./fields/id-field.ts"
import { settleImports } from "./fields/imports.ts"
import { AppsMoney } from "./fields/money.ts"
import { withoutOrphans } from "./fields/orphans.ts"
import { Project } from "./fields/project.ts"
import { indexResources, oldResources, type Index } from "./fields/old-resource.ts"
import { rewriteResource } from "./fields/resource.ts"
import { SchemaReader } from "./fields/schema.ts"
import type { Converted } from "./fields/unread-schemas.ts"
import { valuesEdits } from "./fields/values.ts"
import { ShownKeys } from "./fields/shown.ts"
import { SourceWords, type TakenWord } from "./fields/words.ts"
import { commented } from "./fields/draft.ts"
import { answersKept, FileWriter, reviewMark } from "./fields/writer.ts"
import { applyEdits, type Edit, type MigrationNote } from "./migrate-source.ts"

const defines = /\bdefine(?:Resource|Action|BulkAction|Values|Workflow|Settings|App|Locale)\b/u
// Spec: `resource.fields` is what the definition declared, and the form's fields of a stage are `formFields(stage)`.
const stageFields = /\.fields(?=\((?:FormStage\.\w+|"(?:create|edit)"|stage|mode)\))/gu
// Spec: `defineResource("orders", { … })` and `defineResource<Order>()("orders", { … })` have their fields already.
const newForm = /\bdefineResource(?:<[^()]*>\(\))?\(\s*["'`\w]/u
const markPattern = /(TODO|REVIEW)\(app-sdk migrate\):\s*(.*?)\s*(?:\*\/.*)?$/u

/** What the migration left by hand or to look at in a file, from the marks it wrote there. */
export function todoNotes(source: string): MigrationNote[] {
  const lines = source.split("\n")
  return lines.flatMap((line, index) => {
    const [, mark, message] = markPattern.exec(line) ?? []
    if (message === undefined) return []
    const below = lines[index + 1] ?? ""
    const isKept = answersKept(line) || (/^\s*\/\//u.test(below) && !markPattern.test(below) && answersKept(below))
    return [
      {
        line: index + 1,
        message,
        ...(reviewMark.startsWith(`${mark ?? ""}(`) ? { review: true } : {}),
        ...(isKept ? { kept: true } : {}),
      },
    ]
  })
}

/** Rewrites definitions to one field function per field, over the whole project's enums, schemas and catalogs. */
export class FieldsMigration {
  readonly #project: Project
  readonly #reader: SchemaReader
  readonly #words: SourceWords
  readonly #money: AppsMoney
  readonly #index: Index
  readonly #shown: ShownKeys
  readonly #converted: Converted[] = []

  /** `sources` are the texts earlier passes gave, in place of what's saved. */
  constructor(cwd: string, files: readonly string[], sources?: ReadonlyMap<string, string>) {
    this.#project = new Project(cwd, sources)
    this.#reader = new SchemaReader(this.#project)
    this.#words = new SourceWords(this.#project, files)
    this.#money = new AppsMoney(this.#project, files)
    this.#shown = new ShownKeys(this.#project, files)
    this.#index = indexResources(
      this.#project,
      files.filter((file) => !/\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(file)),
    )
  }

  /** The currency of the project's money, when it has one alone. */
  currency(): string | undefined {
    return this.#money.only()
  }

  /** The definitions rewritten so far whose fields say all their schema did. */
  converted(): readonly Converted[] {
    return this.#converted
  }

  /** The words the definitions rewritten so far took from the catalogs. */
  taken(): readonly TakenWord[] {
    return this.#words.taken
  }

  /** Whether `text` imports the registry's fields and the project hasn't added them. */
  lacksKit(file: string, text: string): boolean {
    const from = /\bfrom\s*["']([^"'\n]*\/fields)["']/u.exec(text)?.[1]
    return from !== undefined && this.#project.fileOf(file, from) === undefined
  }

  rewrite(file: string, source: string): { source: string; notes: MigrationNote[] } {
    const renamed = source.replaceAll(stageFields, ".formFields")
    if (!defines.test(renamed)) return this.#withAmounts(file, renamed)
    // Spec: an action reads its resource's old lists for labels and money, so it goes before them.
    let text = this.#pass(file, renamed, (writer) => actionEdits(writer).edits)
    text = this.#pass(file, text, (writer) => {
      const edits: Edit[] = []
      for (const old of oldResources(this.#project, writer.module)) {
        const result = rewriteResource(writer, old, this.#index, this.#shown)
        if ("code" in result) {
          edits.push({ start: old.start, end: old.end, text: result.code })
          const line = writer.module.text.lastIndexOf("\n", old.start) + 1
          if (result.converted !== undefined) this.#converted.push({ file, ...result.converted })
          if (result.before !== undefined) edits.push({ start: line, end: line, text: result.before })
        } else if (!writer.module.text.slice(0, old.at.span.start).trimEnd().endsWith(result.left))
          edits.push({ start: old.at.span.start, end: old.at.span.start, text: `\n${commented([result.left])}` })
      }
      return edits
    })
    text = this.#pass(file, text, shortIds)
    text = this.#pass(file, text, (writer) => valuesEdits(writer, newForm.test(source)).edits)
    text = this.#pass(file, text, (writer) => this.#money.edits(writer))
    return this.#withAmounts(file, text)
  }

  #withAmounts(file: string, source: string): { source: string; notes: MigrationNote[] } {
    if (!/\bcurrency\b/u.test(source)) return { source, notes: todoNotes(source) }
    const text = applyEdits(source, this.#money.amounts(this.#project.module(file, source)))
    return { source: text, notes: todoNotes(text) }
  }

  #pass(file: string, text: string, edit: (writer: FileWriter) => Edit[]): string {
    const module = this.#project.module(file, text)
    const writer = new FileWriter(this.#project, module, this.#reader, this.#words, this.#money.of(module))
    const edits = edit(writer)
    return edits.length === 0 ? text : settleImports(withoutOrphans(applyEdits(text, edits), text), text, writer.wanted)
  }
}
