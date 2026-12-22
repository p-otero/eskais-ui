import { QueryClient } from "@tanstack/query-core"
import { expect, test } from "vitest"
import { z } from "zod"

import { actionFormSchema, formSchemaOf, issuePath, validate } from "../../src/entry/blocks.ts"
import { defineSettings, memoryPreferences } from "../../src/entry/settings.ts"
import { agentInput } from "../../src/action/agent-input.ts"
import { actionFields } from "../../src/action/action-fields.ts"
import { checkFields } from "../../src/forms/field-checks.ts"
import { localeOr } from "../../src/i18n/app-locale.ts"
import { trimOf } from "../../src/field/field-trim.ts"
import { defineImport } from "../../src/import/import.ts"
import {
  data,
  defineAction,
  defineApp,
  defineResource,
  FormStage,
  groupField,
  linesField,
  memoryService,
  TextFormat,
  textField,
} from "../../src/index.ts"
import { createSchema } from "../../src/openapi/json-schema.ts"
import { createActionForm } from "../../src/react/action-form-controller.ts"

const person = z.object({
  id: z.number(),
  name: z.string(),
  code: z.string(),
  notes: z.nullable(z.string()),
  address: z.object({ city: z.string() }),
  phones: z.array(z.object({ id: z.number(), number: z.string() })),
})
type Person = z.infer<typeof person>

const stored: Person = {
  id: 1,
  name: " Ada ",
  code: "  A1",
  notes: null,
  address: { city: "Vigo " },
  phones: [{ id: 7, number: " 600 " }],
}

const checkedNames: unknown[] = []

const people = (key: string) =>
  defineResource(key, {
    one: "Person",
    other: "People",
    service: memoryService(person, { rows: [structuredClone(stored)] }),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField({ label: "Name", required: true, minLength: 3 }),
      code: textField({ label: "Code", trim: false }),
      notes: textField({ label: "Notes", format: TextFormat.multiline, nullable: true }),
      address: groupField({ city: textField({ label: "City", required: true }) }),
      phones: linesField({ id: data(z.number()), number: textField({ label: "Number", required: true }) }),
      password: textField({ label: "Password", format: TextFormat.password, transient: true }),
    },
    check: ({ name }) => {
      checkedNames.push(name)
      return undefined
    },
  })

const keys = ["name", "code", "notes", "address", "phones"]

async function checkedBy(schema: ReturnType<typeof formSchemaOf>, values: unknown) {
  if (schema === undefined) throw new Error("The form has no schema.")
  const result = await validate(schema, values)
  return result.issues === undefined ? { sent: result.value } : { issues: result.issues.map(issuePath) }
}

const typed = {
  name: "  Grace  ",
  code: " B2 ",
  notes: "\n  one\n\n    two\n",
  address: { city: " Lugo " },
  phones: [],
}

test("a create sends each text without its outer spaces, and what's inside a long one as it is", async () => {
  checkedNames.length = 0
  const create = formSchemaOf(people("trim-create"), FormStage.create, keys)
  expect(await checkedBy(create, typed)).toEqual({
    sent: { name: "Grace", code: " B2 ", notes: "one\n\n    two", address: { city: "Lugo" }, phones: [] },
  })
  expect(checkedNames).toEqual(["Grace"])
})

test("a text of only spaces is empty, and the spaces don't count for its length", async () => {
  const create = formSchemaOf(people("trim-required"), FormStage.create, keys)
  expect(await checkedBy(create, { ...typed, name: "   " })).toEqual({ issues: ["name"] })
  expect(await checkedBy(create, { ...typed, name: " Al " })).toEqual({ issues: ["name"] })
  expect(await checkedBy(create, { ...typed, address: { city: " " }, phones: [{ number: " " }] })).toEqual({
    issues: ["address.city", "phones.0.number"],
  })
})

test("an edit leaves as it came what nobody touched, and what only gained spaces", async () => {
  const edit = formSchemaOf(people("trim-edit"), FormStage.edit, keys, { record: stored })
  const { id: _id, ...saved } = stored
  expect(await checkedBy(edit, saved)).toEqual({ sent: saved })
  const spaced = { ...saved, name: "  Ada  ", address: { city: " Vigo  " }, phones: [{ id: 7, number: "  600  " }] }
  expect(await checkedBy(edit, spaced)).toEqual({ sent: saved })
  const changed = { ...saved, name: "Ada", phones: [{ id: 7, number: " 700 " }, { number: " 800 " }] }
  expect(await checkedBy(edit, changed)).toEqual({
    sent: { ...saved, name: "Ada", phones: [{ id: 7, number: "700" }, { number: "800" }] },
  })
})

const sent: unknown[] = []
const signUp = defineAction({
  id: "team.sign-up",
  label: "Sign up",
  input: {
    email: textField({ label: "Email", format: TextFormat.email, required: true }),
    again: textField({ label: "Again", matches: "email", transient: true }),
    password: textField({ label: "Password", format: TextFormat.password, required: true }),
    repeat: textField({ label: "Repeat", matches: "password", transient: true }),
  },
  run: (input) => {
    sent.push(input)
    return Promise.resolve()
  },
})
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

test("a repeated text compares what's sent: an email without its spaces, a password with them", async () => {
  sent.length = 0
  const form = createActionForm(signUp, { client: client() })
  const given = { email: " a@b.test ", again: "a@b.test", password: " pass ", repeat: " pass " }
  expect(await form.submit({ ...given, repeat: "pass" })).toHaveProperty("fields.repeat")
  expect(await form.submit(given)).toMatchObject({ ok: true })
  expect(sent).toEqual([{ email: "a@b.test", password: " pass " }])
  const [email, again, password, repeat] = actionFields(signUp)
  expect(checkFields([email!, again!, password!, repeat!], given)).toEqual({})
  expect(checkFields([repeat!], { ...given, repeat: "pass" })).toHaveProperty("repeat")
})

test("two texts that repeat each other, which the compiler refuses, still answer", () => {
  const fields = { email: textField({ matches: "again" }), again: textField({ matches: "email", trim: false }) }
  expect(trimOf(fields.email, fields)).toBe(false)
  expect(trimOf(fields.again, fields)).toBe(true)
})

type Row = { id: number; name: string }
const renamed: unknown[] = []
const rename = defineAction<Row>()({
  id: "people.rename",
  label: "Rename",
  input: { name: textField({ label: "Name", required: true }), why: textField({ label: "Why" }) },
  check: ({ name }) => (name === "Ada" ? { name: "Taken." } : undefined),
  run: (_row, input) => {
    renamed.push(input)
    return Promise.resolve()
  },
})
const app = defineApp({ actions: [rename, signUp] })

test("an action checks and runs with its texts trimmed, whoever gives them", async () => {
  renamed.length = 0
  const on = { id: 1, name: " Bo " }
  const me = app.as(null)
  expect(await me.run(rename, { on, input: { name: "  ", why: "" } })).toMatchObject({ ok: false, reason: "invalid" })
  expect(await me.run(rename, { on, input: { name: " Ada ", why: "" } })).toMatchObject({ fields: { name: "Taken." } })
  expect(await me.run(rename, { on, input: { name: " Eva ", why: " typo " } })).toMatchObject({ ok: true })
  expect(await me.run(rename, { on, input: { name: " Bo ", why: "" } })).toMatchObject({ ok: true })
  expect(renamed).toEqual([
    { name: "Eva", why: "typo" },
    { name: " Bo ", why: "" },
  ])
})

test("an action's form and an agent get the same", async () => {
  const locale = localeOr(undefined)
  const row = { id: 1, name: "Bo" }
  const schema = actionFormSchema(rename, actionFields(rename), { row, session: undefined, locale })
  expect(await checkedBy(schema, { name: "   " })).toEqual({ issues: ["name"] })
  expect(await checkedBy(schema, { name: " Ada " })).toEqual({ issues: ["name"] })
  expect(await checkedBy(schema, { name: " Eva " })).toEqual({ sent: { name: "Eva" } })
  expect(await agentInput(rename, { name: " Eva " }, { row, session: undefined, locale })).toEqual({ name: "Eva" })
})

test("an import trims a cell, but for a text that keeps its spaces", async () => {
  const importer = defineImport(people("trim-import"), { fields: ["name", "code"] })
  const table = importer.read('name,code\n"  Grace "," B2 "\n"   ",C3\n')
  const records = importer.recordsOf(table, importer.match(table.header))
  expect(records).toEqual([{ name: "Grace", code: " B2 " }, { code: "C3" }])
  const preview = await importer.check([{ name: " Grace ", code: " B2 " }, { name: "   " }])
  expect(preview.valid.map((row) => row.values)).toEqual([{ name: "Grace", code: " B2 " }])
  expect(preview.invalid.map((row) => row.line)).toEqual([3])
})

test("settings keep a text trimmed", async () => {
  const settings = defineSettings({
    id: "trim",
    label: "Shop",
    fields: { shop: textField({ label: "Shop", required: true }), foot: textField({ label: "Foot", trim: false }) },
    defaults: { shop: "Mine", foot: "" },
    storage: memoryPreferences(),
  })
  expect(await settings.set({ shop: "   " })).toMatchObject({ kind: "denied" })
  await settings.set({ shop: " Yours ", foot: " bye " })
  expect(settings.getSnapshot().values).toEqual({ shop: "Yours", foot: " bye " })
})

test("the contract doesn't say it", () => {
  const [plain, spaced] = [true, false].map((trim) =>
    createSchema(
      defineResource(`trim-contract-${String(trim)}`, {
        one: "Person",
        other: "People",
        service: memoryService(person, { rows: [] }),
        title: (row) => row.name,
        fields: { id: data(z.number()), name: textField({ label: "Name", required: true, trim }) },
      }),
    ),
  )
  expect(plain).toEqual(spaced)
  expect(JSON.stringify(plain)).not.toContain("trim")
})
