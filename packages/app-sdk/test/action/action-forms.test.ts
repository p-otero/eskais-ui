import { describe, expect, expectTypeOf, test } from "vitest"
import { z } from "zod"

import esCatalog from "../../locales/es.json"
import { isFunction } from "../../src/core/guards.ts"
import {
  actionFields,
  actionFormSchema,
  checkAction,
  checkFields,
  issuePath,
  leftFieldProblem,
  schemaFields,
  validate,
  withoutTransientSchema,
} from "../../src/entry/blocks.ts"
import {
  choiceField,
  createSession,
  data,
  defineAction,
  defineBulkAction,
  defineLocale,
  defineResource,
  defineValues,
  FieldKind,
  flagField,
  Hidden,
  JsonFormat,
  memoryService,
  msg,
  resolveText,
  TargetKind,
  textField,
  TextFormat,
  type ActionTarget,
  type MessageRef,
  type Text,
} from "../../src/index.ts"
import { withoutTransient } from "../../src/forms/field-checks.ts"
import { backoffice, CustomerStatus, type Customer } from "../fixtures.ts"
import { allowed, denied } from "../decisions.ts"

const none: ActionTarget<Customer> = { kind: TargetKind.none }
const asText: Text = (t) => t("members.activate")
const rowOf = (row: Customer): ActionTarget<Customer> => ({ kind: TargetKind.row, row })

const es = defineLocale("es", {
  base: esCatalog,
  messages: {
    members: { activate: "Activar", deactivate: "Desactivar", sure: "¿Seguro con {name}?", repeat: "Repítela igual." },
  },
})

const Role = { admin: "admin", member: "member" } as const

describe("password fields", () => {
  test("a password format maps to a masked field, in resource and action forms alike", () => {
    const fields = schemaFields(z.object({ secret: z.string().meta({ format: JsonFormat.password }) }))
    expect(fields[0]?.kind).toBe(FieldKind.password)
  })
})

describe("an action's fields", () => {
  test("merge over the input schema's, with options, a masked input and a transient field after its source", async () => {
    const roles = [{ value: Role.admin, label: "Administración" }]
    const invite = defineAction({
      id: "members.invite",
      input: {
        email: textField({ required: true, format: TextFormat.email }),
        role: choiceField(() => Promise.resolve(roles), { label: "Rol", required: true }),
        password: textField({
          placeholder: "Ocho caracteres",
          required: true,
          format: TextFormat.password,
          minLength: 8,
        }),
        repeat: textField({ label: "Repite la contraseña", format: TextFormat.password, transient: true }),
      },
      check: (values) => ({ repeat: values.repeat === values.password ? undefined : msg("issues.mismatch") }),
      run: async () => {},
    })
    const fields = actionFields(invite)
    expect(fields.map((field) => field.key)).toEqual(["email", "role", "password", "repeat"])
    const role = fields[1]!
    expect(role.label).toBe("Rol")
    expect(role.kind).toBe(FieldKind.select)
    expect(
      isFunction(role.options) ? await role.options({ signal: new AbortController().signal }) : role.options,
    ).toEqual(roles)
    expect(fields[2]).toMatchObject({ kind: FieldKind.password, placeholder: "Ocho caracteres", required: true })
    expect(fields[3]).toMatchObject({ kind: FieldKind.password, transient: true, required: false })
  })

  test("static options and values word their labels in the action's language", () => {
    const roleValues = defineValues({ admin: "Admin", member: "Miembro" })
    const pick = defineAction({
      id: "members.pick",
      input: {
        role: choiceField(roleValues, { required: true }),
        level: choiceField([{ value: "1", label: msg("members.activate") }], { required: true }),
      },
      run: async () => {},
    })
    const [role, level] = actionFields(pick.in(es))
    expect(role).toMatchObject({
      kind: FieldKind.radio,
      options: [
        { value: "admin", label: "Admin" },
        { value: "member", label: "Miembro" },
      ],
    })
    expect(level).toMatchObject({ kind: FieldKind.select, options: [{ value: "1", label: "Activar" }] })
  })

  test("hidden is asked with the values, the row the form acts on and the session", () => {
    const booking = z.object({ id: z.number(), paid: z.boolean() })
    type Booking = z.infer<typeof booking>
    const bookings = defineResource("bookings", {
      one: "Booking",
      other: "Bookings",
      service: memoryService(booking),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        paid: flagField(),
      },
    })
    const cancel = defineAction(bookings, {
      id: "bookings.cancel",
      input: {
        reason: textField(),
        refund: flagField(),
      },
      hidden: {
        reason: (values) => values.refund === true,
        refund: (values, { row, session }) => row?.paid !== true || session?.user === undefined,
      },
      run: async () => {},
    })
    const session = createSession({ user: { id: "u1" } })
    const refundOf = (row: Booking | undefined) =>
      actionFields(cancel, { row, session }).find((field) => field.key === "refund")!
    expect(refundOf({ id: 1, paid: true }).hidden({})).toBe(false)
    expect(refundOf({ id: 2, paid: false }).hidden({})).toBe(true)
    expect(
      actionFields(cancel)
        .find((field) => field.key === "refund")!
        .hidden({}),
    ).toBe(true)
    const reason = actionFields(cancel, { row: { id: 1, paid: true }, session }).find(
      (field) => field.key === "reason",
    )!
    expect(reason.hidden({ refund: true })).toBe(true)
    expect(reason.hidden({ refund: false })).toBe(false)
  })
})

const samePassword =
  (message: string | MessageRef = msg("issues.mismatch")) =>
  (value: unknown, values: Readonly<Record<string, unknown>>) =>
    value === values.password ? undefined : message

describe("form checks", () => {
  test("a rule over another field is worded in the app's language", () => {
    const fields = [
      { key: "password" },
      { key: "repeat", transient: true, validate: samePassword() },
      { key: "own", validate: samePassword(msg("members.repeat")) },
    ]
    expect(checkFields(fields, { password: "abcdefgh", repeat: "abcdefgh", own: "abcdefgh" })).toEqual({})
    expect(checkFields(fields, { password: "abcdefgh", repeat: "x", own: "x" }, es)).toEqual({
      repeat: "Los dos valores no coinciden.",
      own: "Repítela igual.",
    })
    expect(checkFields(fields, { password: "a", repeat: "b" })).toMatchObject({ repeat: "The two values don't match." })
  })

  test("a hidden field isn't checked, and transient fields aren't sent nor seen by the schema", async () => {
    const fields = [
      { key: "password" },
      {
        key: "repeat",
        transient: true,
        validate: samePassword(),
        hidden: (values: Record<string, unknown>) => values.password === "",
      },
    ]
    expect(checkFields(fields, { password: "", repeat: "x" })).toEqual({})
    expect(withoutTransient(fields, { password: "a", repeat: "a" })).toEqual({ password: "a" })
    const strict = withoutTransientSchema(z.strictObject({ password: z.string() }), fields)
    expect(await strict["~standard"].validate({ password: "a", repeat: "a" })).toEqual({ value: { password: "a" } })
  })
})

describe("row-dependent actions", () => {
  test("a row action's confirmation gets its row, and waits for one", () => {
    const { customers, customerService } = backoffice()
    const [row] = customerService.rows()
    const block = defineAction(customers, {
      id: "customers.block",
      confirm: { title: (customer) => `Block ${customer.name}?` },
      run: async () => {},
    })
    expect(block.confirmFor(rowOf(row!))?.title).toBe(`Block ${row!.name}?`)
    expect(block.confirm).toEqual({})
    expect(block.confirmFor(none)).toEqual({})
    defineBulkAction(customers, {
      id: "customers.archive",
      confirm: {
        title: (customer) => {
          expectTypeOf(customer).toEqualTypeOf<Customer | undefined>()
          return customer === undefined ? "Archive them?" : `Archive ${customer.name}?`
        },
      },
      batch: async () => {},
    })
  })

  test("label and confirm may be functions of the row, and Text functions still work", () => {
    const { customers, customerService } = backoffice()
    const [row] = customerService.rows()
    const toggle = defineAction(customers, {
      id: "customers.toggle",
      label: (customer) =>
        customer?.status === CustomerStatus.active ? msg("members.deactivate") : msg("members.activate"),
      confirm: { title: (customer) => msg("members.sure", { name: customer.name }), confirmLabel: "Sí" },
      run: async () => {},
    }).in(es)
    expect(toggle.labelFor({ ...row!, status: CustomerStatus.active })).toBe("Desactivar")
    expect(toggle.labelFor({ ...row!, status: CustomerStatus.blocked })).toBe("Activar")
    expect(toggle.label).toBe("Activar")
    expect(toggle.confirmFor(rowOf(row!))?.title).toBe(`¿Seguro con ${row!.name}?`)
    expect(toggle.confirmFor(none)?.confirmLabel).toBe("Sí")
    const worded = defineAction({
      id: "reports.run",
      label: (_row, locale) => resolveText(asText, locale),
      run: async () => {},
    }).in(es)
    expect(worded.label).toBe("Activar")
    expect(worded.labelFor(undefined)).toBe("Activar")
  })

  test("can answering Hidden hides it for a row and refuses that row with the catalog's reason", () => {
    const { customers, customerService } = backoffice()
    const rows = customerService.rows()
    const active = rows.find((row) => row.status === CustomerStatus.active)!
    const blocked = rows.find((row) => row.status === CustomerStatus.blocked)!
    const session = createSession({ user: { id: "ana" } })
    const unblock = defineBulkAction(customers, {
      id: "customers.unblock",
      can: ({ row }) => row === undefined || row.status === CustomerStatus.blocked || Hidden,
      batch: async () => {},
    })
    expect(unblock.visibleFor(rowOf(blocked), { session })).toBe(true)
    expect(unblock.visibleFor(rowOf(active), { session })).toBe(false)
    expect(unblock.visibleFor({ kind: TargetKind.rows, rows: [active, blocked] })).toBe(true)
    expect(unblock.visibleFor({ kind: TargetKind.query, filter: {}, except: [] })).toBe(true)
    expect(checkAction(unblock, rowOf(blocked), { session })).toEqual(allowed)
    expect(checkAction(unblock, rowOf(active), { session })).toEqual(denied("This action doesn't apply to this record"))
    expect(checkAction(unblock.in(es), { kind: TargetKind.rows, rows: [active, blocked] }, { session })).toEqual(
      denied("Esta acción no se aplica a este registro"),
    )
    expect(checkAction(unblock, none, { session })).toEqual(allowed)
  })

  test("a global action asks can with no row", () => {
    let shown = false
    const report = defineAction({ id: "reports.export", can: () => shown || Hidden, run: async () => {} })
    expect(report.visibleFor(none)).toBe(false)
    expect(checkAction(report, none)).toEqual(denied())
    shown = true
    expect(report.visibleFor(none)).toBe(true)
    expect(checkAction(report, none)).toEqual(allowed)
  })
})

describe("what a form for an action checks", () => {
  const change = defineAction({
    id: "members.password",
    input: {
      password: textField({ required: true, format: TextFormat.password, minLength: 8 }),
      repeat: textField({ format: TextFormat.password, transient: true }),
      reason: textField({ required: true }),
    },
    hidden: { reason: (values) => values.password !== "from-admin" },
    check: (values) => ({ repeat: values.repeat === values.password ? undefined : "Repeat it." }),
    run: async () => {},
  })
  const asked = { row: undefined, session: undefined, locale: es }
  const fields = actionFields(change)
  const schema = actionFormSchema(change, fields, asked)!
  const left = (key: string, values: unknown) =>
    leftFieldProblem(
      fields.find((field) => field.key === key)!,
      values,
      es,
      { schema },
    )
  const pathsFailing = async (values: unknown) => (await validate(schema, values)).issues?.map(issuePath)

  test("the fields first, then the action's check at the field it names, and nothing of a hidden one", async () => {
    expect(await pathsFailing({ password: "short", repeat: "other" })).toEqual(["password"])
    expect(await pathsFailing({ password: "long enough", repeat: "other" })).toEqual(["repeat"])
    expect(await pathsFailing({ password: "from-admin", repeat: "from-admin" })).toEqual(["reason"])
    expect(await pathsFailing({ password: "long enough", repeat: "long enough" })).toBeUndefined()
  })

  test("a field left says what the check says of it, not what is still missing", () => {
    expect(left("repeat", { password: "long enough", repeat: "other" })).toBe("Repeat it.")
    expect(left("password", { password: "", repeat: "" })).toBeUndefined()
  })

  test("an action that asks nothing has none", () => {
    expect(actionFormSchema(defineAction({ id: "members.sync", run: async () => {} }), [], asked)).toBeUndefined()
  })
})
