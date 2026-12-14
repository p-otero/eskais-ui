import en from "@eskais/app-sdk/locales/en.json"
import {
  defineAction,
  defineErrors,
  defineLocale,
  defineResource,
  ErrorMessage,
  memoryRouter,
  memoryService,
  ServiceErrorKind,
  ServiceFailure,
  type ErrorsOptions,
  type ServiceFieldError,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { type } from "arktype"
import * as v from "valibot"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { Form, FormActions, FormField, FormServerError, formMessagesEs, useFormFieldArray } from "@/components/ui/form"
import { issueFromSchema, resolveFormMessage } from "@/components/ui/form-messages"
import { Input } from "@/components/ui/input"
import { ActionForm } from "@/components/ui/resource-action-form"
import { ResourceForm } from "@/components/ui/resource-form"

afterEach(() => {
  cleanup()
  z.config(z.locales.en())
})

const order = z.object({
  id: z.number(),
  customer: z.string().meta({ title: "Customer" }),
  note: z.string().min(1).meta({ title: "Note" }),
})
type Order = z.infer<typeof order>

type Refusal = ServiceFieldError[] | undefined

/** Orders whose service answers each create with the next refusal, and saves once there is none. */
function shop(schema: z.ZodType, refusals: Refusal[] = []) {
  const service = memoryService(order, { rows: [] })
  const sent: unknown[] = []
  const orders = defineResource<Order>()({
    key: "worded-orders",
    label: { one: "Order", other: "Orders" },
    schema: order,
    createSchema: schema,
    service: {
      ...service,
      create(input: Partial<Order>, context) {
        sent.push(input)
        const fields = refusals.shift()
        return fields === undefined
          ? service.create(input, context)
          : Promise.reject(
              new ServiceFailure({ kind: ServiceErrorKind.validation, message: "Invalid", retryable: false, fields }),
            )
      },
    },
    fields: [{ key: "customer" }, { key: "note" }],
  })
  return { orders, sent, service }
}

function show(
  orders: ReturnType<typeof shop>["orders"],
  options: { messages?: Record<string, unknown>; errors?: ErrorsOptions; defaults?: Partial<Order> } = {},
) {
  const locale = defineLocale("en", { base: en, currency: "EUR", messages: options.messages ?? {} })
  render(
    <DataLayer
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      router={memoryRouter("/orders/new")}
      locale={locale}
      errors={defineErrors({ retry: { attempts: 0 }, ...options.errors })}
    >
      <ResourceForm resource={orders} defaults={options.defaults ?? { customer: "", note: "Fragile" }} draft={false} />
    </DataLayer>,
  )
}

const user = () => userEvent.setup({ delay: null })
const box = (name: RegExp) => screen.getByRole<HTMLInputElement>("textbox", { name })
const save = () => user().click(screen.getByRole("button", { name: "Save" }))
const errorOf = (name: RegExp) =>
  box(name).closest('[data-slot="field"]')?.querySelector('[data-slot="field-error"]')?.textContent

/** Lets the request through so the API decides, and says why itself. */
const askTheServer = z.object({ customer: z.string(), note: z.string().min(1) })
const choose: ServiceFieldError = { path: "customer", message: "Choose a customer before saving." }

describe("the sentence an empty required field shows", () => {
  test("is the server's when it refuses the field", async () => {
    const { orders } = shop(askTheServer, [[choose]])
    show(orders)
    await save()
    expect(await screen.findByText("Choose a customer before saving.")).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(box(/^Customer/u)))
    expect(box(/^Customer/u).getAttribute("aria-invalid")).toBe("true")
  })

  test("stays the server's while a later save is refused in the page for another field", async () => {
    const { orders, sent } = shop(askTheServer, [[choose]])
    show(orders)
    await save()
    await screen.findByText("Choose a customer before saving.")
    await user().clear(box(/^Note/u))
    await save()
    await waitFor(() => expect(errorOf(/^Note/u)).toBe("This field is required."))
    expect(errorOf(/^Customer/u)).toBe("Choose a customer before saving.")
    expect(sent).toHaveLength(1)
  })

  test("goes once the field changes, and the server's comes back for the value it refused", async () => {
    const schema = z.object({ customer: z.string().min(3), note: z.string().min(1) })
    const { orders, service } = shop(schema, [[{ path: "customer", message: "Nobody is called Atlas." }]])
    show(orders, { defaults: { customer: "Atlas", note: "Fragile" } })
    await save()
    await screen.findByText("Nobody is called Atlas.")
    await user().type(box(/^Customer/u), " Ltd")
    await waitFor(() => expect(errorOf(/^Customer/u)).toBeUndefined())
    await user().clear(box(/^Note/u))
    await save()
    await waitFor(() => expect(errorOf(/^Note/u)).toBe("This field is required."))
    expect(errorOf(/^Customer/u)).toBeUndefined()
    await user().type(box(/^Note/u), "Fragile")
    await save()
    await waitFor(() => expect(service.rows()).toHaveLength(1))
  })

  test("is the schema's own, where the app wrote one", async () => {
    const { orders } = shop(z.object({ customer: z.string().min(1, "Choose a customer."), note: z.string() }))
    show(orders)
    await save()
    expect(await screen.findByText("Choose a customer.")).toBeTruthy()
  })

  test("is the catalog's for that field, where the app wrote one", async () => {
    const { orders } = shop(z.object({ customer: z.string().min(1), note: z.string() }))
    show(orders, {
      messages: { resources: { "worded-orders": { errors: { customer: { required: "{field}: pick one." } } } } },
    })
    await save()
    expect(await screen.findByText("Customer: pick one.")).toBeTruthy()
  })

  test("is the built-in one where nobody wrote any", async () => {
    const { orders } = shop(z.object({ customer: z.string().min(1), note: z.string() }))
    show(orders)
    await save()
    expect(await screen.findByText("This field is required.")).toBeTruthy()
  })

  test("a server's code without a sentence reads as the built-in one for that code, never as the code", async () => {
    const { orders } = shop(askTheServer, [[{ path: "customer", code: "required", message: "required" }]])
    show(orders)
    await save()
    expect(await screen.findByText("This field is required.")).toBeTruthy()
  })

  test("a backend that words its errors for people wins over the catalog's code", async () => {
    const refusal = { ...choose, code: "required" }
    const messages = { errors: { codes: { required: "Missing." } } }
    const { orders } = shop(askTheServer, [[refusal]])
    show(orders, { messages })
    await save()
    expect(await screen.findByText("Missing.")).toBeTruthy()
    cleanup()
    const again = shop(askTheServer, [[refusal]])
    show(again.orders, { messages, errors: { messageSource: ErrorMessage.server } })
    await save()
    expect(await screen.findByText("Choose a customer before saving.")).toBeTruthy()
  })
})

function showNamed(messages?: typeof formMessagesEs, fieldMessages?: typeof formMessagesEs) {
  render(
    <Form
      schema={z.object({ name: z.string().min(1, "Name the order.") })}
      defaultValues={{ name: "" }}
      onSubmit={() => undefined}
      messages={messages}
    >
      <FormField name="name" label="Name" messages={fieldMessages}>
        <Input />
      </FormField>
      <FormActions labels={{ submit: "Save" }} />
    </Form>,
  )
}

describe("in a Form", () => {
  test("the schema's sentence wins over the form's dictionary, and the field's messages over both", async () => {
    showNamed(formMessagesEs)
    await save()
    expect(await screen.findByText("Name the order.")).toBeTruthy()
    cleanup()
    showNamed(undefined, { required: "Pick a name." })
    await save()
    expect(await screen.findByText("Pick a name.")).toBeTruthy()
  })
})

const read = (schema: { "~standard": { validate: (value: unknown) => unknown } }, value: unknown) => {
  const result = schema["~standard"].validate(value) as { issues: { message: string; path?: PropertyKey[] }[] }
  const [issue] = result.issues
  return [issue!.message, resolveFormMessage(issueFromSchema(issue!, value))]
}

describe("a validator's own text never reaches a person", () => {
  const zodCases: [string, z.ZodType, unknown, string][] = [
    ["a missing value", z.object({ a: z.string() }), {}, "This field is required."],
    ["another type", z.object({ a: z.string() }), { a: 1 }, "Enter a valid value."],
    ["an option", z.object({ a: z.enum(["x", "y"]) }), { a: "z" }, "Enter a valid value."],
    ["a whole number", z.object({ a: z.int() }), { a: 1.5 }, "Enter a valid value."],
    ["a format", z.object({ a: z.uuid() }), { a: "z" }, "Use the expected format."],
    ["a length", z.object({ a: z.string().min(3) }), { a: "z" }, "Use at least 3 characters."],
    ["a union", z.object({ a: z.union([z.string(), z.number()]) }), { a: true }, "Enter a valid value."],
    ["a custom check", z.object({ a: z.string().refine(() => false) }), { a: "z" }, "Enter a valid value."],
  ]
  test.each(zodCases)("Zod, %s", (_name, schema, value, expected) => {
    expect(read(schema, value)[1]).toBe(expected)
  })

  test("Zod in another language", () => {
    z.config(z.locales.es())
    const [raw, shown] = read(z.object({ a: z.string() }), { a: 1 })
    expect(raw).toMatch(/^Entrada inválida/u)
    expect(shown).toBe("Enter a valid value.")
    expect(read(z.object({ a: z.string("Elige un cliente.") }), { a: 1 })[1]).toBe("Elige un cliente.")
  })

  test.each([
    ["a type", v.object({ a: v.string() }), { a: 1 }, "Enter a valid value."],
    ["a missing key", v.object({ a: v.string() }), {}, "This field is required."],
    ["an empty text", v.object({ a: v.pipe(v.string(), v.nonEmpty()) }), { a: "" }, "This field is required."],
    ["an option", v.object({ a: v.picklist(["x", "y"]) }), { a: "z" }, "Enter a valid value."],
    ["its own", v.object({ a: v.pipe(v.string(), v.nonEmpty("Choose one.")) }), { a: "" }, "Choose one."],
  ] as const)("Valibot, %s", (_name, schema, value, expected) => {
    expect(read(schema, value)[1]).toBe(expected)
  })

  test("ArkType", () => {
    expect(read(type({ a: "string" }), { a: 1 })[1]).toBe("Enter a valid value.")
    expect(read(type({ a: "string" }), {})[1]).toBe("This field is required.")
    expect(read(type({ a: "string.email" }), { a: "z" })[1]).toBe("Enter a valid value.")
  })

  test("an app's sentence that starts like one stays", () => {
    const schema = z.object({ a: z.string().min(5, "Invalid codes have fewer than 5 letters.") })
    expect(read(schema, { a: "z" })[1]).toBe("Invalid codes have fewer than 5 letters.")
  })
})

const lined = z.object({
  name: z.string(),
  note: z.string().min(1),
  lines: z.array(z.object({ sku: z.string() })),
})

function Lines() {
  const { fields, append, remove } = useFormFieldArray("lines")
  return (
    <>
      {fields.map((line, index) => (
        <FormField key={line.id} name={`lines.${index}.sku`} label={`SKU ${index + 1}`}>
          <Input />
        </FormField>
      ))}
      <button type="button" onClick={() => append({ sku: "" })}>
        Add
      </button>
      <button type="button" onClick={() => remove(0)}>
        Remove first
      </button>
    </>
  )
}

function showRefused(fieldErrors: Record<string, string>) {
  let refused = false
  render(
    <Form
      schema={lined}
      defaultValues={{ name: "", note: "x", lines: [{ sku: "" }, { sku: "" }] }}
      onSubmit={() => {
        if (refused) return
        refused = true
        throw new FormServerError("", fieldErrors)
      }}
    >
      <FormField name="name" label="Name">
        <Input />
      </FormField>
      <FormField name="note" label="Note">
        <Input />
      </FormField>
      <Lines />
      <FormActions labels={{ submit: "Save" }} cancel />
    </Form>,
  )
}

const refuseInThePage = async () => {
  await user().clear(box(/^Note/u))
  await save()
  await waitFor(() => expect(errorOf(/^Note/u)).toBe("This field is required."))
}

describe("what the server said of a field", () => {
  test("stays on a line when another is added, and never moves to another line", async () => {
    showRefused({ "lines.1.sku": "Choose a SKU." })
    await save()
    await waitFor(() => expect(errorOf(/^SKU 2/u)).toBe("Choose a SKU."))
    await user().click(screen.getByRole("button", { name: "Add" }))
    await refuseInThePage()
    expect(errorOf(/^SKU 2/u)).toBe("Choose a SKU.")
    expect(errorOf(/^SKU 3/u)).toBeUndefined()
    await user().click(screen.getByRole("button", { name: "Remove first" }))
    await save()
    expect(errorOf(/^SKU 2/u)).toBeUndefined()
  })

  test("is announced, described and focused like any other, also after the page refuses", async () => {
    showRefused({ name: "Name the order." })
    await save()
    const name = box(/^Name/u)
    await waitFor(() => expect(document.activeElement).toBe(name))
    await refuseInThePage()
    await waitFor(() => expect(document.activeElement).toBe(name))
    const described = name.getAttribute("aria-describedby") ?? ""
    const texts = described.split(" ").map((id) => document.getElementById(id)?.textContent)
    expect(texts).toContain("Name the order.")
  })

  test("is forgotten by a reset", async () => {
    showRefused({ name: "Name the order." })
    await save()
    await waitFor(() => expect(errorOf(/^Name/u)).toBe("Name the order."))
    fireEvent.reset(document.querySelector("form")!)
    await waitFor(() => expect(errorOf(/^Name/u)).toBeUndefined())
    await refuseInThePage()
    expect(errorOf(/^Name/u)).toBeUndefined()
  })
})

test("a secret the server refused keeps its sentence until it's typed again, and the form never keeps the secret", async () => {
  let submits = 0
  render(
    <Form
      schema={z.object({ token: z.string(), note: z.string().min(1) })}
      defaultValues={{ token: "", note: "x" }}
      onSubmit={() => {
        submits += 1
        throw new FormServerError("", { token: "This key was revoked." })
      }}
    >
      <FormField name="token" label="Token">
        <Input sensitive />
      </FormField>
      <FormField name="note" label="Note">
        <Input />
      </FormField>
      <FormActions labels={{ submit: "Save" }} />
    </Form>,
  )
  const token = screen.getByLabelText(/^Token/u)
  await user().type(token, "sk-123")
  await save()
  await screen.findByText("This key was revoked.")
  await user().clear(box(/^Note/u))
  await save()
  await waitFor(() => expect(errorOf(/^Note/u)).toBe("This field is required."))
  expect(screen.getByText("This key was revoked.")).toBeTruthy()
  await user().type(token, "4")
  await save()
  expect(screen.queryByText("This key was revoked.")).toBeNull()
  expect(submits).toBe(1)
})

test("an action's form words a field with its resource's catalog", async () => {
  const { orders } = shop(askTheServer)
  const assign = defineAction<Order, { customer: string }, undefined>({
    id: "orders.assign",
    resource: orders,
    label: "Assign",
    input: z.object({ customer: z.string().min(1) }),
    run: () => Promise.resolve(undefined),
  })
  render(
    <DataLayer
      client={new QueryClient()}
      router={memoryRouter("/orders")}
      locale={defineLocale("en", {
        base: en,
        messages: { resources: { "worded-orders": { errors: { customer: { required: "Pick who it's for." } } } } },
      })}
      errors={defineErrors()}
    >
      <ActionForm action={assign} defaults={{ customer: "" }} />
    </DataLayer>,
  )
  await user().click(screen.getByRole("button", { name: "Assign" }))
  expect(await screen.findByText("Pick who it's for.")).toBeTruthy()
})

const readOf45 = (schema: z.ZodType) => {
  const [issue] = schema.safeParse(45).error!.issues
  return resolveFormMessage(issueFromSchema(issue!, 45))
}

test("Zod's message on a type covers its checks, until a check has its own", () => {
  expect(readOf45(z.number("Not a time").min(60))).toBe("Not a time")
  expect(readOf45(z.number("Not a time").min(60, "At least a minute"))).toBe("At least a minute")
  expect(readOf45(z.number().min(60))).toBe("Enter 60 or more.")
})
