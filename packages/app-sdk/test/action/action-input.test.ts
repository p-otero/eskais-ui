import { QueryClient } from "@tanstack/query-core"
import { describe, expect, test } from "vitest"
import { z } from "zod"

import { actionDefaults, actionFields } from "../../src/action/action-fields.ts"
import {
  defineAction,
  defineApp,
  defineLocale,
  defineValues,
  defineWords,
  MoneyUnits,
  TextFormat,
  translate,
} from "../../src/index.ts"
import { choiceField, moneyField, textField } from "../../src/index.ts"
import { createActionForm } from "../../src/react/action-form-controller.ts"

const row = z.object({ id: z.number(), total_cents: z.number(), refunded_cents: z.number(), currency: z.string() })
type Order = z.infer<typeof row>
const order: Order = { id: 1, total_cents: 5000, refunded_cents: 1000, currency: "USD" }

const reasons = defineValues({ damaged: "Damaged", late: "Late", other: "Other" })
const words = defineWords("refunds", { overLeft: "More than what is left to refund." })

const refunded: unknown[] = []
const refund = defineAction<Order>()({
  id: "orders.refund",
  label: "Refund",
  input: {
    amount: moneyField({
      label: "Amount",
      required: true,
      min: 1,
      units: MoneyUnits.minor,
      currencyField: "currency",
    }),
    reason: choiceField(reasons, { label: "Reason", required: true }),
    note: textField({ label: "Note", format: TextFormat.multiline }),
  },
  defaults: ({ total_cents, refunded_cents }) => ({ amount: total_cents - refunded_cents }),
  check: ({ amount }, { row: { total_cents, refunded_cents } }) =>
    amount > total_cents - refunded_cents ? { amount: words.overLeft } : undefined,
  hidden: { note: (values) => values.reason !== reasons.values.other },
  run: (_order, input) => {
    refunded.push(input)
    return Promise.resolve()
  },
})

const app = defineApp({ actions: [refund] })
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

describe("an action's input from fields", () => {
  test("its form, its defaults and what it leaves out come from them and the row", () => {
    const fields = actionFields(refund, { row: order, session: undefined })
    expect(fields.map(({ key, label, required }) => ({ key, label, required }))).toEqual([
      { key: "amount", label: "Amount", required: true },
      { key: "reason", label: "Reason", required: true },
      { key: "note", label: "Note", required: false },
    ])
    expect(actionDefaults(refund, { row: order, session: undefined })).toEqual({ amount: 4000 })
    expect(actionDefaults(refund)).toEqual({})
    const note = fields.at(-1)!
    expect(note.hidden({ reason: "late" })).toBe(true)
    expect(note.hidden({ reason: "other" })).toBe(false)
  })

  test("a value its fields refuse, or its check does with the row, sends nothing and says which field", async () => {
    refunded.length = 0
    const me = app.as(null)
    const wrong = await me.run(refund, { on: order, input: { amount: 0, reason: "late" } })
    expect(wrong).toMatchObject({ ok: false, reason: "invalid" })
    const over = await me.run(refund, { on: order, input: { amount: 4001, reason: "late" } })
    expect(over).toMatchObject({
      ok: false,
      reason: "invalid",
      fields: { amount: "More than what is left to refund." },
    })
    expect(refunded).toEqual([])
    expect(await me.run(refund, { on: order, input: { amount: 4000, reason: "late" } })).toMatchObject({ ok: true })
    expect(refunded).toEqual([{ amount: 4000, reason: "late" }])
  })

  test("a form shows the check's answer at its field, with the values it never sends", async () => {
    const sent: unknown[] = []
    const invite = defineAction({
      id: "team.invite",
      label: "Invite",
      input: {
        password: textField({ label: "Password", format: TextFormat.password, required: true }),
        repeat: textField({ label: "Repeat it", format: TextFormat.password, transient: true }),
      },
      check: ({ password, repeat }) => (password === repeat ? undefined : { repeat: "The passwords differ." }),
      run: (input) => {
        sent.push(input)
        return Promise.resolve()
      },
    })
    const form = createActionForm(invite, { client: client() })
    const differs = await form.submit({ password: "secret", repeat: "secrte" })
    expect(differs).toMatchObject({ ok: false, fields: { repeat: "The passwords differ." } })
    expect(sent).toEqual([])
    expect(await form.submit({ password: "secret", repeat: "secret" })).toMatchObject({ ok: true })
    expect(sent).toEqual([{ password: "secret" }])
  })

  test("a translation words its label, its fields and its check", () => {
    const es = defineLocale("es", {
      words: {
        orders: () =>
          Promise.resolve({
            default: [
              translate(refund, "es", {
                label: "Reembolsar",
                fields: { amount: "Importe", reason: "Motivo", note: "Nota" },
              }),
            ],
          }),
      },
    })
    expect(refund["~words"]).toEqual({
      label: "Refund",
      fields: { amount: "Amount", reason: "Reason", note: "Note" },
    })
    return es.scopes!.load(["orders"]).then(() => {
      const shown = refund.in(es.scopes!.latest())
      expect(shown.label).toBe("Reembolsar")
      expect(actionFields(shown).map((field) => field.label)).toEqual(["Importe", "Motivo", "Nota"])
      expect(refund.label).toBe("Refund")
    })
  })

  test("an input that isn't fields says what it takes", () => {
    // @ts-expect-error an input that isn't fields
    expect(() => defineAction({ id: "bad", input: { a: 1 }, run: () => Promise.resolve() })).toThrow(/field functions/u)
  })
})
