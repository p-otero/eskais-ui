import { FormStage } from "../../core/constants.ts"
import { readable } from "../../core/readable.ts"
import { merged } from "./children.ts"
import { askable, canByVerb } from "./can.ts"
import { sharedCan } from "./shared-can.ts"
import { commentAbove, keyText, memberOf, membersOf, quoted, textOf } from "./syntax.ts"
import { ReadType } from "./schema.ts"
import { callText } from "./call-text.ts"
import { commented, draftField, memberText, rulesText } from "./draft.ts"
import { dataSchema, nameSchema } from "./property-schema.ts"
import { recordRules, type Draft, type Options, type Told } from "./terms.ts"
import { lost, protectedMark } from "./account.ts"
import { conditional, converted, firstText, type Index, type OldResource } from "./old-resource.ts"
import { type Expression } from "./project.ts"
import type { ShownKeys } from "./shown.ts"
import { shownLines } from "./shown-lines.ts"
import type { Converted } from "./unread-schemas.ts"
import { summaryText } from "./summary.ts"
import { gather } from "./told.ts"
import { idKey, plainId, shapedId } from "./id-field.ts"
import { FieldFunction, literalAt, type FileWriter } from "./writer.ts"

const invariant = /(?:series|species|news|ss|us|is)$/iu

function singular(key: string): string {
  const words = readable(key)
  if (invariant.test(words)) return words
  if (/(?<!\b(?:cook|d|l|mov|p|t))ies$/iu.test(words)) return `${words.slice(0, -3)}y`
  return words.replace(/(?<=ss|sh|ch|x|zz)es$|s$/u, "")
}

const lineStart = ({ module, span }: Expression) => module.text.lastIndexOf("\n", span.start) + 1

// Spec: the key a function reads and nothing else: `(row) => row.code`.
const keyRead = (text: string) => /^\(?([\w$]+)\)?\s*=>\s*\1\.([\w$]+)$/u.exec(text)?.[2]

/** One definition in its new form, or why it can't be read. */
export function rewriteResource(
  writer: FileWriter,
  old: OldResource,
  index: Index,
  named: ShownKeys,
): { code: string; before?: string; converted?: Omit<Converted, "file"> } | { left: string } {
  const gathered = gather(writer, old, index)
  if ("left" in gathered) return gathered
  const { project } = writer
  const { options, keyText: ownKey, key, todos, schemaAt, record, creates, updates, tellings, tell, place } = gathered
  const { computed, apart, related, groups, optional, allColumns, allFields, audited } = gathered
  const { readOnly, unwritten, verbs, hoisted, sorts, sorted } = gathered
  const properties = record?.properties
  const shownKeys = new Set([...allColumns, ...allFields, ...tellings.keys()])
  // Spec: a value the backend may leave out isn't in a field's type, so the record keeps its own type and schema.
  const loose = [...shownKeys].some((name) => {
    const told = tellings.get(name)
    return told?.read !== undefined && told.read.optional === true && told.children === undefined
  })
  // Spec: the compiler doesn't infer a record past options that hang on a condition.
  const asksApart = old.types !== undefined && old.loose.length > 0
  const whole =
    schemaAt !== undefined &&
    properties !== undefined &&
    record?.refined !== true &&
    !loose &&
    !asksApart &&
    record?.type === ReadType.object
  const kept = !whole && old.types !== undefined
  if (!whole && old.types === undefined && schemaAt !== undefined)
    todos.push("the record's type isn't in the source: `defineResource<T>()(key, …)` takes it.")
  nameSchema(
    writer,
    schemaAt !== undefined && /^[\w$]+$/u.test(writer.text(schemaAt)) ? writer.text(schemaAt) : undefined,
    properties?.keys() ?? [],
  )

  const copies = new Set(gathered.loaded.values())

  const drafts: Draft[] = []
  const order = merged(
    allColumns.filter((name) => !optional.has(name)),
    merged(allFields, allColumns),
  )
  const idAt = options.get("id")
  const naming = idAt === undefined ? idKey : keyRead(writer.text(idAt))
  const recordKey = naming ?? idKey
  if (idAt !== undefined && naming !== undefined && properties?.has(naming) !== true && !tellings.has(naming))
    todos.push(
      `the source doesn't say what type the record's \`${naming}\` is: \`number()\` is a guess, and \`text()\` holds a string.`,
    )
  const isAsked =
    tellings.get(recordKey)?.filter !== undefined || sorted?.some((each) => place(each) === recordKey) === true
  const isApart = !order.includes(recordKey)
  if (isApart && !isAsked && naming !== undefined) drafts.push(plainId(writer, naming, properties?.get(naming)))
  const rest = [...tellings.keys()].filter((each) => !order.includes(each) && each !== recordKey)
  for (const name of [...(isApart && isAsked ? [recordKey] : []), ...order, ...rest]) {
    const worked = computed.get(name)
    if (worked !== undefined) {
      drafts.push(worked.draft)
      continue
    }
    const told = tell(name)
    const inList = allColumns.includes(name)
    const sortsBy = sorted?.some((each) => place(each) === name) === true
    const column =
      sortsBy && told.column?.get("sortable") === undefined
        ? new Map([...(told.column ?? []), ["sortable", literalAt(writer, "true")]])
        : told.column
    const written =
      allFields.includes(name) &&
      (creates === undefined ||
        creates.has(name) ||
        updates?.has(name) === true ||
        // Spec: a save never gets a transient field, so no body has it.
        told.field?.has("transient") === true)
    const sortsOnly = !inList && sortsBy && name !== recordKey
    const drafted = draftField(
      writer,
      { ...told, column },
      {
        inList: inList || sortsOnly,
        optionalColumn: optional.has(name) || sortsOnly || (!options.has("columns") && audited.has(name)),
        inForm: written || (told.children !== undefined && !options.has("fields")),
        readOnly: unwritten,
        schemaStays: !whole,
        place: key === undefined ? undefined : `resources.${key}`,
        takes: recordRules,
        loaded: gathered.loaded,
        beside: allFields,
      },
    )
    const { input = told.read } = told
    const draft =
      name === recordKey
        ? shapedId(writer, drafted, {
            inList,
            inForm: allFields.includes(recordKey),
            isWritten: written && !unwritten && !drafted.call.options.includes("readOnly: true"),
            isOptional: input?.optional === true || input?.nullable === true || input?.filled === true,
          })
        : drafted
    const only =
      creates === undefined || updates === undefined || !written || creates.has(name) === updates.has(name)
        ? undefined
        : creates.has(name)
          ? "create"
          : "update"
    drafts.push(
      only === undefined
        ? draft
        : {
            ...draft,
            code: callText(writer, {
              ...draft.call,
              options: [...draft.call.options, `only: ${writer.fromSdk("Stage")}.${only}`],
            }),
          },
    )
  }
  const keepsHistory = askable(writer, options, readOnly).also.includes("history")
  const line = writer.module.text.slice(writer.module.text.lastIndexOf("\n", old.start) + 1, old.start)
  const constant = /\b(?:const|let)\s+([\w$]+)\s*=\s*$/u.exec(line)?.[1]
  const shownApart = constant === undefined ? new Set<string>() : named.of(constant)
  const covered = new Set(drafts.map((draft) => draft.key))
  for (const [name, read] of whole ? properties : []) {
    if (covered.has(name) || copies.has(name)) continue
    const comment = read.at.module === writer.module ? commentAbove(read.at.module, lineStart(read.at)) : ""
    // Spec: nothing shows a `data`, and a history, an export or a table that names it did.
    if ((keepsHistory && !audited.has(name) && name !== "version") || shownApart.has(name)) {
      const shown = draftField(
        writer,
        { key: name, read },
        {
          inList: false,
          optionalColumn: false,
          inForm: false,
          readOnly: false,
          schemaStays: false,
          place: key === undefined ? undefined : `resources.${key}`,
          takes: recordRules,
        },
      )
      drafts.push(comment === "" ? shown : { ...shown, comment })
      continue
    }
    const lines = shownLines(writer, name, read, unwritten, key === undefined ? undefined : `resources.${key}`)
    if (lines !== undefined) {
      drafts.push(comment === "" ? lines : { ...lines, comment })
      continue
    }
    drafts.push({
      key: name,
      todos: [],
      code: `${writer.field(FieldFunction.data)}(${dataSchema(writer, { key: name, read })})`,
      ...(comment === "" ? {} : { comment }),
    })
  }

  const members: string[] = []
  const say = (text: string) => members.push(text)
  names(writer, options, key, todos).forEach(say)
  if (idAt !== undefined && naming !== idKey) say(`id: ${naming === undefined ? writer.text(idAt) : quoted(naming)}`)
  if (!whole && schemaAt !== undefined && kept) say(memberOf("schema", writer.text(schemaAt)))
  say(memberOf("service", writer.text(options.get("service")!)))
  const title = options.get("title")
  if (title !== undefined) say(memberOf("title", writer.text(title)))
  else {
    const first = firstText(properties)
    const empty =
      first !== undefined && (properties?.get(first)?.optional === true || properties?.get(first)?.nullable === true)
    say(
      `title: (row) => ${first === undefined ? "String(row.id)" : empty ? `row.${first} ?? String(row.id)` : `row.${first}`}`,
    )
  }
  say(`fields: {\n${drafts.map((draft) => `${draft.comment ?? ""}${memberText(draft)},\n`).join("")}}`)
  if (computed.size > 0)
    say(`computed: { ${[...computed].map(([name, { value }]) => `${keyText(name)}: ${value}`).join(",\n")} }`)
  if (apart.length > 0) say(`filters: { ${apart.join(",\n")} }`)
  rulesText(drafts).forEach(say)
  const checks = drafts.flatMap((draft) => (draft.check === undefined ? [] : [`${draft.key}: ${draft.check}`]))
  if (checks.length > 0) say(`check: (values) => ({ ${checks.join(", ")} })`)
  for (const group of groups.keys())
    todos.push(...lost(writer, group, ["group", "label", "description", "fields"], "a group"))
  if (groups.size > 0)
    say(
      `groups: [${[...groups]
        .map(([group, inside]) => {
          const words = ["label", "description"].flatMap((name) =>
            group.has(name) ? [`${name}: ${writer.label(group.get(name)!)}`] : [],
          )
          return `{ ${[`id: ${writer.text(group.get("group")!)}`, ...words, `fields: [${inside.map(quoted).join(", ")}]`].join(", ")} }`
        })
        .join(", ")}]`,
    )
  if (related.length > 0) say(`related: { ${related.join(", ")} }`)
  if (verbs !== undefined && verbs.length > 0) say(`can: { ${verbs.join(", ")} }`)
  form(writer, options, todos, properties).forEach(say)
  const idempotency = options.get("idempotency")
  const byVerb = idempotency === undefined ? undefined : project.entries(idempotency)
  if (idempotency !== undefined && byVerb === undefined) say(memberOf("idempotency", writer.text(idempotency)))
  if (byVerb !== undefined)
    say(`idempotency: { ${[...byVerb].map(([verb, value]) => `${verb}: ${writer.text(value)}`).join(", ")} }`)
  if (sorts !== undefined)
    say(
      memberOf(
        "defaultSort",
        sortText(writer, sorts, new Map<string, Pick<Told, "column">>([...tellings, ...computed])),
      ),
    )
  for (const member of membersOf(writer.module, old.at.span) ?? []) {
    if (member.key === undefined || converted.has(member.key)) continue
    const summary =
      member.key === "summary"
        ? summaryText(writer, { module: writer.module, span: member.value }, key, todos)
        : undefined
    if (summary !== undefined) {
      say(`${commentAbove(writer.module, member.start)}${summary}`)
      continue
    }
    say(`${commentAbove(writer.module, member.start)}${textOf(writer.module, member)}`)
  }
  let before = hoisted
  for (const spread of old.loose) {
    const own = conditional(writer.module, spread)?.find((each) => each.key === "can")
    const text = textOf(writer.module, spread)
    if (own === undefined) say(text)
    else {
      const asked = { module: writer.module, span: own.value }
      const asks = askable(writer, options, readOnly)
      const shared = sharedCan(writer, old, asked, {
        asks,
        key,
        tested: writer.module.code.slice(spread.start, own.start),
      })
      const by = canByVerb(project, asked, asks) ?? shared?.verbs
      if (by === undefined) {
        say(`${commented([`${protectedMark} \`can\` is an object by verb now: \`${writer.text(asked)}\`.`])}${text}`)
        continue
      }
      if (shared?.verbs === by) before = shared.before
      say(`${text.slice(0, own.start - spread.start)}can: { ${by.join(", ")} }${text.slice(own.end - spread.start)}`)
    }
  }
  const schemaName = whole ? writer.text(schemaAt) : ""
  const imported = writer.module.imports.get(schemaName)
  const home =
    imported === undefined
      ? { file: writer.module.file, name: schemaName }
      : { file: project.fileOf(writer.module.file, imported.from) ?? "", name: imported.imported }
  return {
    ...(before === undefined ? {} : { before }),
    ...(constant === undefined || !/^[\w$]+$/u.test(schemaName)
      ? {}
      : { converted: { resource: constant, schema: schemaName, home } }),
    code: `defineResource${kept ? `<${old.types ?? ""}>()` : ""}(${ownKey}, {\n${commented(todos)}${members.map((member) => `${member},\n`).join("")}})`,
  }
}

function names(writer: FileWriter, options: Options, key: string | undefined, todos: string[]): string[] {
  const label = options.get("label")
  const given = label === undefined ? undefined : writer.project.entries(label)
  if (label !== undefined && given === undefined)
    todos.push(
      `\`label: ${writer.text(label).replaceAll(/\s+/gu, " ")}\` was a function: \`one\` and \`other\` are its two words.`,
    )
  for (const name of ["create", "gender"])
    if (given?.has(name) === true)
      todos.push(
        `its label's \`${name}: ${writer.text(given.get(name)!)}\` goes in the catalog, under \`resources.${key ?? "<key>"}.${name}\`.`,
      )
  return ["one", "other"].map((name) => {
    const own = given?.get(name)
    if (own !== undefined) return `${name}: ${writer.label(own)}`
    const found = key === undefined ? undefined : writer.words.find(writer.module, `resources.${key}.${name}`)
    // Spec: without words, 0.12 showed the resource's key for both.
    return `${name}: ${quoted(found ?? (name === "one" ? singular : readable)(key ?? "records"))}`
  })
}

// Spec: `defaultSort` names the fields' own keys, where 0.12 had the name the server sorts them by.
function sortText(writer: FileWriter, sorts: Expression, tellings: ReadonlyMap<string, Pick<Told, "column">>): string {
  const text = writer.text(sorts)
  return [...tellings].reduce((now, [key, { column }]) => {
    const sortable = column?.get("sortable")
    const sent = sortable === undefined ? undefined : writer.project.string(sortable)
    return sent === undefined || sent === key || tellings.has(sent)
      ? now
      : now.replaceAll(
          new RegExp(`(\\bfield:\\s*)(["'])${sent.replaceAll(/[.$]/gu, "\\$&")}\\2`, "gu"),
          `$1${quoted(key)}`,
        )
  }, text)
}

function form(
  writer: FileWriter,
  options: Options,
  todos: string[],
  properties: ReadonlyMap<string, unknown> | undefined,
): string[] {
  const given = options.get("form")
  if (given === undefined) return []
  const parts = writer.project.entries(given)
  const said: string[] = []
  const sentence = (text: Expression) => {
    const label = writer.label(text)
    const key = /^msg\(\s*["']([^"']+)["']\s*\)$/u.exec(label)?.[1]
    const words = key === undefined ? label : (writer.words.find(writer.module, key) ?? "{")
    const holes = [...words.matchAll(/\{\s*([\w$]*)/gu)].map((match) => match[1] ?? "")
    if (holes.length === 0) return `() => ${label}`
    if (key !== undefined && holes.every((name) => properties?.has(name) === true))
      return `(row) => ${label.replace(/\)$/u, "")}, { ${[...new Set(holes)].map((name) => `${name}: row.${name}`).join(", ")} })`
    todos.push(
      `the sentence \`${label}\` after a save gets the record now, \`(row) => …\`: give its placeholders their values.`,
    )
    return `() => ${label}`
  }
  const submit = parts?.get("submit")
  const success = parts?.get("success")
  const texts = submit === undefined ? undefined : writer.project.entries(submit)
  if (texts !== undefined)
    said.push(
      `submit: { ${[...texts].map(([stage, text]) => `${stage === FormStage.edit ? "update" : stage}: ${writer.label(text)}`).join(", ")} }`,
    )
  const sentences = success === undefined ? undefined : writer.project.entries(success)
  if (sentences !== undefined) {
    said.push(
      `messages: { ${[...sentences].map(([stage, text]) => `${stage === FormStage.edit ? "saved" : "created"}: ${sentence(text)}`).join(", ")} }`,
    )
  }
  todos.push(...lost(writer, parts, ["submit", "success"], "`form`"))
  if (
    parts === undefined ||
    (submit !== undefined && texts === undefined) ||
    (success !== undefined && sentences === undefined)
  )
    todos.push(`\`form: ${writer.text(given).replaceAll(/\s+/gu, " ")}\` is \`submit\` and \`messages\` now.`)
  return said
}
