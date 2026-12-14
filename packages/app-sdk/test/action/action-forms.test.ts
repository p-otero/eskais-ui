import { describe, expect, test } from "vitest"
import { z } from "zod"

import esCatalog from "../../locales/es.json"
import { isFunction } from "../../src/core/guards.ts"
import {
  actionFields,
  ActionScope,
  ActionTargetKind,
  checkFields,
  createSession,
  defineAction,
  defineLocale,
  defineValues,
  FieldKind,
  JsonFormat,
  matches,
  msg,
  resolveText,
  schemaFields,
  withoutTransient,
  withoutTransientSchema,
  type ActionTarget,
  type Text,
} from "../../src/index.ts"
import { backoffice, CustomerStatus, type Customer } from "../fixtures.ts"

const none: ActionTarget<Customer> = { kind: ActionTargetKind.none }
const asText: Text = (t) => t("members.activate")
const rowOf = (row: Customer): ActionTarget<Customer> => ({ kind: ActionTargetKind.row, row })

const es = defineLocale("es", {
  base: esCatalog,
  messages: {
    members: { activate: "Activar", deactivate: "Desactivar", sure: "¿Seguro con {name}?", repeat: "Repítela igual." },
  },
})

const Role = { admin: "admin", member: "member" } as const

const inviteInput = z.object({
  email: z.email(),
  role: z.string(),
  password: z.string().min(8),
})

describe("password fields", () => {
  test("a password format maps to a masked field, in resource and action forms alike", () => {
    const fields = schemaFields(z.object({ secret: z.string().meta({ format: JsonFormat.password }) }))
    expect(fields[0]?.kind).toBe(FieldKind.password)
  })
})

describe("an action's fields", () => {
  test("merge over the input schema's, with options, a masked input and a transient field after its source", async () => {
    const roles = [{ value: Role.admin, label: "Administración" }]
    const invite = defineAction<unknown, z.infer<typeof inviteInput>>({
      id: "members.invite",
      input: inviteInput,
      fields: {
        role: { label: "Rol", options: () => Promise.resolve(roles) },
        password: { as: FieldKind.password, placeholder: "Ocho caracteres" },
        repeat: {
          label: "Repite la contraseña",
          as: FieldKind.password,
          transient: true,
          validate: matches("password"),
        },
      },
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
    const roleValues = defineValues(Role, { labels: { admin: "Admin", member: "Miembro" } })
    const pick = defineAction<unknown, { role: string; level: string }>({
      id: "members.pick",
      input: z.object({ role: z.string(), level: z.string() }),
      fields: {
        role: { values: roleValues },
        level: { options: [{ value: "1", label: msg("members.activate") }] },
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
    type Booking = { id: number; paid: boolean }
    const cancel = defineAction<Booking, { reason: string; refund: boolean }>({
      id: "bookings.cancel",
      input: z.object({ reason: z.string(), refund: z.boolean() }),
      fields: {
        refund: { hidden: (values, { row, session }) => row?.paid !== true || session?.user === undefined },
        reason: { hidden: (values) => values.refund === true },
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

describe("form checks", () => {
  test("matches compares with another field and words its default in the app's language", () => {
    const fields = [
      { key: "password" },
      { key: "repeat", transient: true, validate: matches("password") },
      { key: "own", validate: matches("password", msg("members.repeat")) },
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
        validate: matches("password"),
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
  test("label and confirm may be functions of the row, and Text functions still work", () => {
    const { customers, customerService } = backoffice()
    const [row] = customerService.rows()
    const toggle = defineAction<Customer>({
      id: "customers.toggle",
      resource: customers,
      label: (customer) =>
        customer?.status === CustomerStatus.active ? msg("members.deactivate") : msg("members.activate"),
      confirm: { title: (customer) => msg("members.sure", { name: customer?.name ?? "" }), confirmLabel: "Sí" },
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

  test("visible hides it for a row and refuses that row with the catalog's reason, unlike can", () => {
    const { customers, customerService } = backoffice()
    const rows = customerService.rows()
    const active = rows.find((row) => row.status === CustomerStatus.active)!
    const blocked = rows.find((row) => row.status === CustomerStatus.blocked)!
    const session = createSession({ user: { id: "ana" } })
    const unblock = defineAction<Customer>({
      id: "customers.unblock",
      resource: customers,
      scope: [ActionScope.row, ActionScope.bulk],
      visible: (row) => row?.status === CustomerStatus.blocked,
      run: async () => {},
    })
    expect(unblock.visibleFor(rowOf(blocked), { session })).toBe(true)
    expect(unblock.visibleFor(rowOf(active), { session })).toBe(false)
    expect(unblock.visibleFor({ kind: ActionTargetKind.rows, rows: [active, blocked] })).toBe(true)
    expect(unblock.visibleFor({ kind: ActionTargetKind.query, filter: {}, except: [] })).toBe(true)
    expect(unblock.check(rowOf(blocked), { session })).toBe(true)
    expect(unblock.check(rowOf(active), { session })).toEqual({
      allowed: false,
      reason: "This action doesn't apply to this record",
    })
    expect(unblock.in(es).check({ kind: ActionTargetKind.rows, rows: [active, blocked] }, { session })).toEqual({
      allowed: false,
      reason: "Esta acción no se aplica a este registro",
    })
    expect(unblock.check(none, { session })).toBe(true)
  })

  test("a global action asks visible with no row", () => {
    let shown = false
    const report = defineAction({ id: "reports.export", visible: () => shown, run: async () => {} })
    expect(report.visibleFor(none)).toBe(false)
    expect(report.check(none)).toMatchObject({ allowed: false })
    shown = true
    expect(report.visibleFor(none)).toBe(true)
    expect(report.check(none)).toBe(true)
  })
})
