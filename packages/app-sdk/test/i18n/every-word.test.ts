import { z } from "zod/mini"
import { describe, expect, test } from "vitest"

import type { ActionBase, ActionConfirmDef } from "../../src/action/action-options.ts"
import { AppProblemCode } from "../../src/app/check-app-problem.ts"
import type { AnyService } from "../../src/core/contracts.ts"
import { noScreen } from "../../src/action/action-outcome.ts"
import { FormStage, RowsMode, TargetKind } from "../../src/core/constants.ts"
import { isFunction, isRecord, isString } from "../../src/core/guards.ts"
import { FieldType, Stage } from "../../src/field/field-constants.ts"
import { resolvedFields } from "../../src/field/field-form.ts"
import type { ColumnOptions, Field, FieldOptions, FieldValue, FilterOptions } from "../../src/field/field.ts"
import type { DefineOptions, FieldsGroup } from "../../src/resource/define-options.ts"
import type { HasMany } from "../../src/resource/relations.ts"
import type { ResourceSummaryOptions } from "../../src/resource/resource-summary.ts"
import type {
  DetailOptions,
  DetailSectionDef,
  DetailTabDef,
  NewRowsCount,
  OptionDef,
} from "../../src/resource/resource-types.ts"
import {
  checkApp,
  data,
  defineAction,
  defineApp,
  defineErrors,
  defineLocale,
  defineResource,
  hasMany,
  memoryService,
  MoneyUnits,
  translate,
  type MessageRef,
} from "../../src/index.ts"
import { latestOf } from "../../src/i18n/locale-scopes.ts"
import { choice, flag, lines, money, text } from "../field/shown-fields.ts"

// Spec: the options that take a sentence written in place: one more of them doesn't compile until it has its place
// below. `unknown` and an empty record of fields take a message too, and hold no sentence.
type InlineWord<Options> = keyof {
  [
    K in keyof Options as Record<never, never> extends NonNullable<Options[K]>
      ? never
      : MessageRef extends NonNullable<Options[K]>
        ? K
        : never
  ]: true
}
type PlaceOf<Options> = Readonly<Record<InlineWord<Options>, string>>

type Row = { id: number }
type AnyDefinition = DefineOptions<
  Record<string, Field<typeof FieldType.text, string, string, FieldOptions<string>>>,
  Record<never, never>,
  Row,
  number,
  unknown,
  string,
  AnyService,
  { due: number },
  undefined
>

const places = [
  { label: "fields.name", description: "descriptions.name", placeholder: "placeholders.name" } satisfies PlaceOf<
    FieldOptions<FieldValue<Field>>
  >,
  { empty: "empty.name" } satisfies PlaceOf<ColumnOptions>,
  { allLabel: "allLabels.name" } satisfies PlaceOf<FilterOptions>,
  { label: "tokens.name.none" } satisfies PlaceOf<OptionDef>,
  { one: "one", other: "other" } satisfies PlaceOf<AnyDefinition>,
  { create: "submit.create", update: "submit.edit" } satisfies PlaceOf<NonNullable<AnyDefinition["submit"]>>,
  { label: "groups.contact", description: "groupDescriptions.contact" } satisfies PlaceOf<FieldsGroup<unknown>>,
  { label: "tabs.map" } satisfies PlaceOf<DetailTabDef<Row>>,
  { title: "sections.notes" } satisfies PlaceOf<DetailSectionDef<Row>>,
  {} satisfies PlaceOf<DetailOptions<Row>>,
  { label: "fields.visits" } satisfies PlaceOf<HasMany>,
  { line: "summary" } satisfies PlaceOf<ResourceSummaryOptions<{ due: number }>>,
  { label: "newRows" } satisfies PlaceOf<NewRowsCount>,
]
const actionPlaces = [
  { label: "label", description: "description", success: "success", error: "error.409" } satisfies PlaceOf<
    ActionBase<Row, void, unknown, 409>
  >,
  {
    title: "confirm.title",
    description: "confirm.description",
    confirmLabel: "confirm.confirmLabel",
    cancelLabel: "confirm.cancelLabel",
  } satisfies PlaceOf<ActionConfirmDef<Row>>,
]
const pathsIn = (groups: readonly object[]) => groups.flatMap((group): unknown[] => Object.values(group))

const record = z.object({ id: z.number(), name: z.string() })
const visits = defineResource("visits", {
  one: "Visit",
  other: "Visits",
  service: memoryService(z.object({ id: z.number(), client_id: z.number(), reason: z.string() }), { rows: [] }),
  title: (row) => row.reason,
  fields: { id: data(z.number()), client_id: data(z.number()), reason: text({ label: "Reason" }) },
})

const euros = { currency: "EUR", units: MoneyUnits.minor }
const clients = defineResource("clients", {
  one: "en client",
  other: "en clients",
  service: memoryService(record, { rows: [] }),
  title: (row) => row.name,
  fields: {
    id: data(z.number()),
    name: text({
      label: "en name",
      description: "en name description",
      placeholder: "en name placeholder",
      column: { empty: "en name empty" },
      filter: { allLabel: "en all names", tokens: [{ value: "none", label: "en no name" }] },
    }),
    tier: choice([{ value: "gold", label: "en gold" }], { label: "en tier" }),
    pets: lines(
      { name: text({ label: "en pet", placeholder: "en pet placeholder" }) },
      { label: "en pets", description: "en pets description" },
    ),
    owed: money({ ...euros, label: "en owed", computed: true }),
  },
  computed: { owed: () => 0 },
  filters: { overdue: flag({ label: "en overdue" }) },
  groups: [{ id: "contact", label: "en contact", description: "en contact description", fields: ["name"] }],
  submit: { create: "en add", update: "en keep" },
  detail: {
    tabs: [{ id: "map", label: "en map", content: () => null }],
    sections: [{ id: "notes", title: "en notes", content: () => null }],
  },
  related: {
    visits: hasMany(() => visits, {
      foreignKey: "client_id",
      mode: RowsMode.inline,
      label: "en visits",
      fields: { reason: text({ label: "en reason" }) },
    }),
  },
  summary: {
    schema: z.object({ due: z.number() }),
    line: "en {due} due",
    stats: { due: money({ ...euros, label: "en due" }) },
  },
  refresh: { newRowsCount: { key: "new", count: () => Promise.resolve(1), label: "en new" } },
})

const clientsEs = translate(clients, "es", {
  one: "es client",
  other: "es clients",
  fields: {
    name: {
      label: "es name",
      description: "es name description",
      placeholder: "es name placeholder",
      empty: "es name empty",
      allLabel: "es all names",
      tokens: { none: "es no name" },
    },
    tier: { label: "es tier", values: { gold: "es gold" } },
    pets: {
      label: "es pets",
      description: "es pets description",
      fields: { name: { label: "es pet", placeholder: "es pet placeholder" } },
    },
    owed: "es owed",
    overdue: "es overdue",
  },
  groups: { contact: { label: "es contact", description: "es contact description" } },
  submit: { create: "es add", update: "es keep" },
  tabs: { map: "es map" },
  sections: { notes: "es notes" },
  related: { visits: { label: "es visits", fields: { reason: "es reason" } } },
  summary: { line: "es {due} due", stats: { due: "es due" } },
  newRows: "es new",
})

const close = defineAction(clients, {
  id: "clients.close",
  label: "en close",
  description: "en close description",
  input: { why: text({ label: "en why", description: "en why description" }) },
  confirm: {
    title: "en close {count}?",
    description: "en no way back",
    confirmLabel: "en yes",
    cancelLabel: "en no",
  },
  run: () => Promise.resolve(),
  success: "en closed",
  error: { 409: "en already closed" },
})

const closeEs = translate(close, "es", {
  label: "es close",
  description: "es close description",
  fields: { why: { label: "es why", description: "es why description" } },
  confirm: {
    title: "es close {count}?",
    description: "es no way back",
    confirmLabel: "es yes",
    cancelLabel: "es no",
  },
  success: "es closed",
  error: { 409: "es already closed" },
})

const errors = defineErrors()
const screen = { row: undefined, input: undefined, count: 2, ...noScreen("clients.close") }

const es = defineLocale("es", { words: { clients: () => Promise.resolve({ default: [clientsEs, closeEs] }) } })

function textsIn(shown: unknown, seen = new Set<unknown>()): string[] {
  if (isString(shown)) return [shown]
  if (isFunction(shown) || seen.has(shown)) return []
  seen.add(shown)
  if (Array.isArray(shown)) return shown.flatMap((item: unknown) => textsIn(item, seen))
  return isRecord(shown) ? Object.values(shown).flatMap((item) => textsIn(item, seen)) : []
}

const wordsOf = (shown: unknown) => [...new Set(textsIn(shown).filter((said) => /^e[ns] /u.test(said)))].toSorted()

describe("every word a definition writes in place", () => {
  test("has its place in a translation", () => {
    const ofClients = [...clientsEs.words.keys()].map((key) => key.replace("resources.clients.", ""))
    expect(ofClients).toEqual(expect.arrayContaining(pathsIn(places)))
    const ofClose = [...closeEs.words.keys()].map((key) => key.replace(/^resources\.clients\.actions\.close\.?/u, ""))
    expect(ofClose.map((path) => (path === "" ? "label" : path))).toEqual(expect.arrayContaining(pathsIn(actionPlaces)))
  })

  test("shows in the reader's language, and none in the source's", async () => {
    await es.scopes?.load()
    const local = clients.in(es)
    const shown = {
      names: [local.label(1), local.label(2)],
      submit: [local.submitLabel(FormStage.create), local.submitLabel(FormStage.edit)],
      columns: [local.columns(), local.recordColumns(), local.embeddedColumns("pets")],
      forms: [local.formFields(FormStage.create), local.formFields(FormStage.edit)],
      filters: local.filters(),
      detail: local.detail,
      summary: [local.summary()?.stats, local.summary()?.line({ due: 300 })],
    }
    const expected = [...clientsEs.words.values()].filter((said) => said !== "es new")
    expect(wordsOf(shown)).toEqual(expected.map((said) => said.replace("{due}", "3")).toSorted())
  })

  test("an action's too", async () => {
    await es.scopes?.load()
    const local = close.in(es)
    const row = { id: 1, name: "Ana", tier: "gold", pets: [] }
    const failure = close.failureOf(errors.classify({ status: 409 }))
    const shown = [
      local.label,
      local.description,
      local.confirmFor({ kind: TargetKind.rows, rows: [row, row] }),
      local.successWords(undefined, screen),
      local.errorWords(failure, screen),
      errors.text(failure, latestOf(es)),
      resolvedFields(close.options.inputFields ?? {}, Stage.create, { locale: latestOf(es), ...close["~catalog"] }),
    ]
    const expected = [...closeEs.words.values()]
    expect(wordsOf(shown)).toEqual(expected.map((said) => said.replace("{count}", "2")).toSorted())
  })

  test("is warned of in each language that lacks it, once its words have loaded", async () => {
    const none = defineLocale("fr", { messages: {} })
    const partial = defineLocale("de", { words: { clients: () => Promise.resolve({ default: [] }) } })
    const app = defineApp({ resources: [clients], actions: [close], locales: [defineLocale("en"), es, none, partial] })
    const missingIn = (code: string) =>
      checkApp(app).flatMap((problem) =>
        problem.code === AppProblemCode.untranslatedLabel && problem.locales?.includes(code) === true
          ? [/"(en [^"]+)"/u.exec(problem.message)?.[1]]
          : [],
      )
    await es.scopes?.load()
    const source = [...clientsEs.words.values(), ...closeEs.words.values()].map((said) => said.replace("es ", "en "))
    const withoutNames = source.filter((said) => said !== "en client" && said !== "en clients")
    expect(missingIn("es")).toEqual([])
    expect(missingIn("fr").toSorted()).toEqual(withoutNames.toSorted())
    expect(missingIn("de")).toEqual([])
    await partial.scopes?.load()
    expect(missingIn("de").toSorted()).toEqual(withoutNames.toSorted())
  })
})
