# What the compiler catches

A resource knows its fields, so most mistakes stop at `tsc`, before a screen opens. Run it after each definition you write, find the message here and fix the declaration. Never silence one with `as`, `any` or `@ts-expect-error`: it says what would fail in front of a person.

Types in the messages are shortened with `…`; an editor shows the field names and values in full.

## Fields and resources

| Message                                                                                                                             | You wrote                                                                            | Do                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `Property 'id' is missing in type '{ fields: … }' but required in type '{ readonly id: "A record needs an id: …" \| "code" \| … }'` | `fields` with no `id`                                                                | a field `id: number()`, or beside `fields` the one that names the record: `id: "code"`                                            |
| `Type 'string' is not assignable to type '"A row's \"level\" isn't what its field holds"'`                                          | `memoryService({ rows })` with a row its fields don't take                           | the values the fields say, and every required one                                                                                 |
| `Type '"emial"' is not assignable to type '"email" \| "id" \| "name"'`                                                              | a field that isn't there, in `defaultSort`                                           | the field's name, as it is in `fields`                                                                                            |
| `Type '"nmae"' is not assignable to type '"email" \| "name" \| …'`                                                                  | `relation(() => customers, { show: "nmae" })`                                        | a field of the other resource                                                                                                     |
| `Property '"currencyField names no field of this resource"' is missing in type '{ fields: … }'`                                     | `money({ currencyField: "curency" })`                                                | the name of a field of this resource, `currency: data(z.string())`                                                                |
| `Type '"Import the field from @/components/ui/fields: it brings its cell, control and filter"' is not assignable to …`              | `textField()` from `@eskais/app-sdk` on a block                                      | `text()` from `@/components/ui/fields`. The package's `textField`, `moneyField`… are for an app that draws its own screens        |
| `Object literal may only specify known properties, and 'delete' does not exist in type 'ResourceCan<…>'`                            | `can: { delete: … }`                                                                 | the verbs are `list`, `get`, `create`, `update`, `remove`, `restore`, `export`, `import` and `history`                            |
| `Type 'string' is not assignable to type 'number'`, in `computed`                                                                   | a `money` field whose function returns text                                          | return the number and let the field write it                                                                                      |
| `Property 'computed' is missing in type '{ fields: … }'`                                                                            | `computed: true` with nothing that works it out                                      | `computed: { balance: (row) => row.total - row.paid }`, beside `fields`                                                           |
| `Property '"display reads what this field's row doesn't have"' is missing in type '{ fields: … }'`                                  | `display: (name, row: { emial: string }) => …`                                       | fields of the row, with their types; in `lines` and `group`, the line's or the group's                                            |
| `Property 'email' does not exist on type 'never'`, in a `display`                                                                   | `display: (name, row) => row.email`                                                  | say what it reads: `row: { email: string }`                                                                                       |
| `Property '"matches names no other field of this form"' is missing in type '{ fields: … }'`                                         | `text({ matches: "pasword" })`                                                       | the key of the field it repeats, in the same `fields` or `input`                                                                  |
| `Property '"matches names a field that repeats another one itself"' is missing in type '{ fields: … }'`                             | `password: text({ matches: "again" })` beside `again: text({ matches: "password" })` | `matches` only on the one typed again, naming the one that's sent                                                                 |
| `Type 'Field<"text", string, …>' is not assignable to type 'AnyField & { "~types": { value: number } }'`                            | a field that isn't what your own type says                                           | the field function for that type, or fix the type. It only happens with `defineResource<T>()`                                     |
| `'x' implicitly has type 'any' because it … is referenced directly or indirectly in its own initializer`                            | two resources that load each other                                                   | `relationTo<Customer>()(() => customers, …)` on one of them, with its row written out (`references/fields.md`, "Related records") |

## Reading and writing rows

| Message                                                                                                          | You wrote                             | Do                                                                                 |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------- |
| `Object literal may only specify known properties, and 'customer' does not exist in type 'FieldsFilter<…>'`      | a filter by a field that isn't one    | `filter: true` on the field, or a filter with no column in `filters`               |
| `Type '"vip"' is not assignable to type '"enterprise" \| "retail" \| "wholesale"'`                               | a value the field doesn't have        | `segment.values.retail`, never the text                                            |
| `Property 'credit_limit_cents' is missing in type '{ … }' but required in type '{ … }'`                          | a create without a `required` field   | send it, or drop `required` if the backend does without it                         |
| `Object literal may only specify known properties, and 'balance_cents' does not exist in type 'FieldsUpdate<…>'` | an update of a `readOnly` field       | nothing: the backend sets it. If people edit it, the field isn't read-only         |
| `Property 'customer' does not exist on type 'FieldsCreate<…>'`                                                   | the row's shape where the body's goes | a relation with `input: "customerId"` is written by that name: `{ customerId: 7 }` |

## Actions, values and words

| Message                                                                                                                  | You wrote                                         | Do                                                                            |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- | ----------------------------------------------------------------------------- |
| `Type '{ amount: string; }' has no properties in common with type '{ readonly amount_cents?: Text \| undefined; }'`      | a `check` that answers for a field not in `input` | the input's own field name                                                    |
| `Type 'string' is not assignable to type 'number'`, in `defaults`                                                        | `defaults: { amount: "10" }`                      | the value the field holds, `1000` for 10 € in cents                           |
| `Argument of type '"lost"' is not assignable to parameter of type '"damaged" \| "late" \| "other"'`                      | `refundReason.label("lost")`                      | `refundReason.values.late`; for text from outside, `refundReason.parse(text)` |
| `This comparison appears to be unintentional because the types '…' and '"broken"' have no overlap`                       | `reason === "broken"`                             | compare with `refundReason.values.…`                                          |
| `Object literal may only specify known properties, but 'amout' does not exist in type '{ readonly amount: WordValue; }'` | `words.refunded({ amout })`                       | the placeholder's name in the sentence                                        |
| `Type '"Reembolsado {cantidad}"' is not assignable to type '… & WrongHoles<"Refunded {amount}">'`                        | a translation with a placeholder of its own       | keep the source's names: `"Reembolsado {amount}"`                             |
| `Type '{ amount: string; }' is missing the following properties from type '{ … }': reason, note`                         | a translation that leaves labels out              | translate every field. A resource has no half-translated language             |

## The same mistakes, as code

Each line below is an error on purpose, and this file only compiles because it is one:

```ts
import { defineResource, restService, SortDirection, type ListFilter, type UpdateInput } from "@eskais/app-sdk"

import { money, number, text } from "@/components/ui/fields"
import { orderStatus, type orders } from "@/admin/resources"

export const parcels = defineResource("parcels", {
  one: "Parcel",
  other: "Parcels",
  service: restService("/api/parcels"),
  title: (row) => row.code,
  fields: {
    id: number(),
    code: text({ label: "Code", required: true, sortable: true }),
    cost: money({ label: "Cost", readOnly: true }),
  },
  // @ts-expect-error -- no field is called "cod".
  defaultSort: [{ field: "cod", direction: SortDirection.asc }],
})

// @ts-expect-error -- the backend sets `cost`: it's read-only.
export const update: UpdateInput<typeof parcels> = { cost: 0 }

// @ts-expect-error -- "lost" isn't a status an order has.
export const filter: ListFilter<typeof orders> = { status: ["lost"] }

// @ts-expect-error -- the same, in code.
export const label = orderStatus.label("lost")
```

## What only shows when it runs

- `"total" is money, and nothing says its units.` Say it once: `defineApp({ money: { currency: "EUR", units: MoneyUnits.minor } })`, or `MoneyUnits.major` when the backend sends 12.34. There is no default, since a wrong guess shows an amount 100 times off.
- `The relation "customer" names no resource.` The function answered `undefined`: two modules import each other and one read the other at load. Keep the function (`() => customers`), and don't read `orders.fields` at the top of the other module.
- An action's `input` that is neither fields nor what a field function made throws when the action is defined. Write `input: { amount: money({ … }) }`.
- A run fails with `undefined` in a value the person had to give: the field lacks `required: true`. Without it the key is optional in `run` and `check`, and `run`'s type says so.
- A toast that shows `Refunded {amount}`: a sentence with a placeholder is a call, `words.refunded({ amount })`. One without is the value, `words.overLeft`.
- `settings.set({ … })` with a wrong value doesn't reject: it resolves a denied decision, `{ kind, reason }`. Read it.
- `app.as(user).check(action, { on })` asks whether the person may, and takes no input. The rules in the action's own `check` run on `app.as(user).run(action, { on, input })`.
- What the types can't see is in `npx app-sdk check`: a destructive action with no confirmation, a resource that sends no tenant, a hand `fetch("/api…")`.
