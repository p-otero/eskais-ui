import { z } from "zod/mini"

import { data, defineResource, restService } from "../../src/index.ts"
import { lines, money, relation, text } from "./shown-fields.ts"

const named = { one: "", other: "", service: restService("/api/x"), title: () => "" }
const id = data(z.number())
const customers = defineResource("currency-customers", {
  ...named,
  fields: { id, name: text(), currency: data(z.string()) },
})
const fields = { id, currency: data(z.string()), customer_id: relation(() => customers, { show: "name", load: true }) }

export const stated = defineResource("currency-stated", {
  ...named,
  fields: {
    ...fields,
    items: lines({ price: money({ currencyField: "currency" }) }),
    due: money({ currencyField: "customer.currency", computed: true }),
  },
  computed: { due: () => 0 },
  filters: { over: money({ currencyField: "currency" }) },
})

// @ts-expect-error -- a computed column's currency from a field that isn't there: Property '"currencyField names no field of this resource"' is missing.
export const computed = defineResource("currency-computed", {
  ...named,
  fields: { ...fields, due: money({ currencyField: "curency", computed: true }) },
  computed: { due: () => 0 },
})

// @ts-expect-error -- a filter's.
export const filtered = defineResource("currency-filtered", {
  ...named,
  fields,
  filters: { over: money({ currencyField: "customer.curency" }) },
})

// @ts-expect-error -- a line's, neither beside it nor on its record.
export const lined = defineResource("currency-lined", {
  ...named,
  fields: { ...fields, items: lines({ price: money({ currencyField: "curency" }) }) },
})
