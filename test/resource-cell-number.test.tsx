import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"
import fr from "@eskais/app-sdk/locales/fr.json"
import {
  defineErrors,
  defineLocale,
  defineResource,
  memoryRouter,
  memoryService,
  MoneyUnits,
  ServiceErrorKind,
  ServiceFailure,
  type ServiceError,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { ResourceTable } from "@/components/ui/resource-table"
import { ToastStack } from "@/components/ui/toast"
import { data, money, number, text as textField } from "@/components/ui/fields"

afterEach(cleanup)

const product = z.object({
  id: z.number(),
  name: z.string(),
  price: z.number().nullable(),
  fee: z.number(),
  cents: z.int(),
})
const catalogs = { en, es, fr }
const agent = createAgent()

async function open(
  code: keyof typeof catalogs,
  options: { price?: number; refusal?: Partial<ServiceError>; messages?: Record<string, unknown> } = {},
) {
  const service = memoryService(product, {
    rows: [{ id: 1, name: "Nut", price: options.price ?? 80, fee: 10, cents: 123_450 }],
  })
  const { refusal } = options
  const products = defineResource("cell-products", {
    one: "Product",
    other: "Products",
    service: refusal
      ? {
          ...service,
          update: () =>
            Promise.reject(
              new ServiceFailure({
                kind: ServiceErrorKind.validation,
                message: "Validation failed.",
                retryable: false,
                ...refusal,
              }),
            ),
        }
      : service,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField(),
      price: number({ label: "Price", required: true, column: { editable: true }, nullable: true }),
      fee: money({
        label: "Fee",
        required: true,
        units: MoneyUnits.major,
        currency: "EUR",
        column: { editable: true },
      }),
      cents: money({
        label: "Cents",
        required: true,
        units: MoneyUnits.minor,
        currency: "EUR",
        column: { editable: true },
      }),
    },
  })
  render(
    <DataLayer
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      router={memoryRouter("/products")}
      locale={defineLocale(code, { base: catalogs[code], messages: options.messages ?? {} })}
      errors={defineErrors({ retry: { attempts: 0 } })}
    >
      <ResourceTable resource={products} rowActions={false} />
      <ToastStack labels={{ close: "Close" }} />
    </DataLayer>,
  )
  await screen.findByRole("group", { name: "Price, Nut" })
  return { person: userEvent.setup({ delay: null }), stored: () => service.rows()[0]! }
}

type Person = ReturnType<typeof userEvent.setup>

async function start(person: Person, name = "Price, Nut") {
  const cell = screen.getByRole("group", { name })
  within(cell)
    .getAllByRole("button")
    .find((button) => button.getAttribute("aria-describedby") !== null)!
    .focus()
  await person.keyboard("{Enter}")
  return within(cell).getByRole<HTMLInputElement>("textbox")
}

async function type(person: Person, text: string, name?: string) {
  const box = await start(person, name)
  await person.clear(box)
  await person.type(box, `${text}{Enter}`)
}

async function editCell(value: unknown, column = "price") {
  const list = agent.snapshot().find((entry) => entry.actions?.includes("editCell"))
  if (!list) throw new Error("No list tool on the page.")
  const result = await agent.act({ steps: [{ ref: list.ref, action: "editCell", args: ["1", column, value] }] })
  return result.error?.message
}

describe("a number typed in a cell", () => {
  test.each([
    ["es", "93,50", 93.5],
    ["es", "93.50", 93.5],
    ["es", "1.234,50", 1234.5],
    ["es", "1.234", 1234],
    ["es", "-5,25", -5.25],
    ["en", "93,50", 93.5],
    ["en", "93.50", 93.5],
    ["en", "1,234.50", 1234.5],
    ["en", "1.234", 1.234],
    ["fr", "1 234,5", 1234.5],
    ["fr", "1.234,5", 1234.5],
  ] as const)("in %s, %s is %d", async (code, text, value) => {
    const { person, stored } = await open(code)
    await type(person, text)
    await waitFor(() => expect(stored().price).toBe(value))
  })

  test.each([
    ["fr", "1.234"],
    ["es", "12.34.5"],
    ["es", "abc"],
  ] as const)("in %s, %s isn't one number: it stays typed, with why", async (code, text) => {
    const { person, stored } = await open(code)
    await type(person, text)
    expect((await screen.findAllByText(catalogs[code].issues.invalid)).length).toBeGreaterThan(0)
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Price, Nut" }).value).toBe(text)
    expect(stored().price).toBe(80)
  })

  test("starts from text that reads back as the same number", async () => {
    const { person, stored } = await open("es", { price: 1234.567 })
    const box = await start(person)
    expect(box.value).toBe("1234,567")
    await person.type(box, "8{Enter}")
    await waitFor(() => expect(stored().price).toBe(1234.5678))
  })

  test("an amount in major units takes the decimals its currency has", async () => {
    const { person, stored } = await open("en")
    await type(person, "1.234", "Fee, Nut")
    expect((await screen.findAllByText("Use at most 2 decimals.")).length).toBeGreaterThan(0)
    expect(stored().fee).toBe(10)
    expect(await editCell(1.234, "fee")).toContain("Use at most 2 decimals.")
    expect(await editCell(1.23, "fee")).toBeUndefined()
    await waitFor(() => expect(stored().fee).toBe(1.23))
  })

  test("an amount in minor units reads in the locale too", async () => {
    const { person, stored } = await open("es")
    const box = await start(person, "Cents, Nut")
    expect(box.value).toBe("1234,5")
    await person.clear(box)
    await person.type(box, "1.234,56{Enter}")
    await waitFor(() => expect(stored().cents).toBe(123_456))
  })

  test.each([
    [93.5, 93.5],
    ["93.50", 93.5],
    ["1.234", 1.234],
    ["93,50", 93.5],
    ["1.234,50", 1234.5],
  ])("an agent's %s is %d, plain text first", async (given, value) => {
    const { stored } = await open("es")
    expect(await editCell(given)).toBeUndefined()
    await waitFor(() => expect(stored().price).toBe(value))
  })
})

describe("a cell the server refuses", () => {
  const fields = [{ path: "price", code: "too_low", message: "The supplier asks for at least 90 €." }]

  test("says the server's sentence for the field", async () => {
    const { person, stored } = await open("en", { refusal: { fields } })
    await type(person, "85")
    expect(await screen.findByText("The supplier asks for at least 90 €.")).toBeTruthy()
    expect(stored().price).toBe(80)
    expect(await editCell(86)).toContain("The supplier asks for at least 90 €.")
  })

  test("says the catalog's words for its code on that field first, as the form does", async () => {
    const messages = { resources: { "cell-products": { errors: { price: { too_low: "{field} is under cost." } } } } }
    const { person } = await open("en", { refusal: { fields }, messages })
    await type(person, "85")
    expect(await screen.findByText("Price is under cost.")).toBeTruthy()
  })

  test("says what another field refused, when nothing is said of this one", async () => {
    const { person } = await open("en", { refusal: { fields: [{ path: "name", message: "The name is taken." }] } })
    await type(person, "85")
    expect(await screen.findByText("The name is taken.")).toBeTruthy()
  })
})
