import { defineResource, memoryRouter, memoryService } from "@eskais/app-sdk"
import { dataLabelsEs } from "@eskais/app-sdk/testing"
import { sessionScope } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { resourceDetailKey } from "@eskais/app-sdk/blocks/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState, type ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { data, text, relation } from "@/components/ui/fields"
import { ResourceCombobox } from "@/components/ui/resource-combobox"
import { ResourceForm } from "@/components/ui/resource-form"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

const agent = createAgent()

afterEach(cleanup)

const customer = z.object({ id: z.number(), name: z.string() })
function deferred<V>() {
  return Promise.withResolvers<V>()
}

function setup() {
  const base = memoryService(customer, { rows: [{ id: 29, name: "Prisma Lince S.A." }] })
  const gate = deferred<undefined>()
  let held = Promise.resolve<undefined>(undefined)
  const readGate = deferred<undefined>()
  let reads = 0
  const service: typeof base = {
    ...base,
    async get(id, context) {
      reads += 1
      await gate.promise
      await held
      return base.get(id, context)
    },
    async list(query, context) {
      await gate.promise
      return base.list(query, context)
    },
    getMany: undefined,
  }
  const customers = defineResource("customers", {
    one: "Cliente",
    other: "Clientes",
    service,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Nombre" }),
    },
  })
  return {
    customers,
    release: () => gate.resolve(undefined),
    holdReads: () => {
      held = readGate.promise
    },
    releaseReads: () => readGate.resolve(undefined),
    reads: () => reads,
  }
}

function Layer({ children, client }: { children: ReactNode; client: QueryClient }) {
  return (
    <DataLayer client={client} router={memoryRouter("/")} locale={spanish}>
      {children}
    </DataLayer>
  )
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

function field() {
  const input = screen.getByRole("combobox", { name: "Cliente" })
  if (!(input instanceof HTMLInputElement)) throw new Error("The combobox isn't an input.")
  return input
}

function comboboxEntry() {
  const entry = agent.snapshot().find((item) => item.component === "combobox" && !item.offPage)
  if (!entry) throw new Error("No combobox on the page.")
  return entry
}

describe("ResourceCombobox's chosen label", () => {
  test("reads the chosen record's title through the service and never shows the id meanwhile", async () => {
    const { customers, release, reads } = setup()
    render(
      <Layer client={newClient()}>
        <ResourceCombobox resource={customers} value={29} aria-label="Cliente" />
      </Layer>,
    )
    const input = field()
    expect(input.value).toBe("")
    expect(input.placeholder).toBe(dataLabelsEs.loading)
    expect(input.getAttribute("aria-busy")).toBe("true")
    expect(comboboxEntry().query ?? "").toBe("")
    release()
    await waitFor(() => expect(field().value).toBe("Prisma Lince S.A."))
    expect(reads()).toBe(1)
    expect(field().placeholder).not.toBe(dataLabelsEs.loading)
    expect(field().disabled).toBe(false)
  })

  test("a related record the row already holds shows at once, with no fetch", () => {
    const { customers, reads } = setup()
    render(
      <Layer client={newClient()}>
        <ResourceCombobox
          resource={customers}
          value={29}
          valueLabels={{ 29: "Prisma Lince S.A." }}
          aria-label="Cliente"
        />
      </Layer>,
    )
    expect(field().value).toBe("Prisma Lince S.A.")
    expect(reads()).toBe(0)
  })

  test("a record already in the query cache shows at once, with no fetch", () => {
    const { customers, reads } = setup()
    const client = newClient()
    client.setQueryData(resourceDetailKey(customers, "29", sessionScope(undefined)), {
      id: 29,
      name: "Prisma Lince S.A.",
    })
    render(
      <Layer client={client}>
        <ResourceCombobox resource={customers} value={29} aria-label="Cliente" />
      </Layer>,
    )
    expect(field().value).toBe("Prisma Lince S.A.")
    expect(reads()).toBe(0)
  })

  test("an agent reads the field's value as the label, not the id", async () => {
    const { customers, release } = setup()
    render(
      <Layer client={newClient()}>
        <ResourceCombobox resource={customers} value={29} aria-label="Cliente" />
      </Layer>,
    )
    release()
    await waitFor(() => expect(field().value).toBe("Prisma Lince S.A."))
    expect(comboboxEntry()).toMatchObject({ label: "Cliente", query: "Prisma Lince S.A." })
  })

  test("choosing keeps the focus and the title while the chosen record is read", async () => {
    const user = userEvent.setup({ delay: null })
    const { customers, release, reads, holdReads, releaseReads } = setup()
    release()
    holdReads()
    function Picker() {
      const [value, setValue] = useState<number | null>(null)
      return <ResourceCombobox resource={customers} value={value} onValueChange={setValue} aria-label="Cliente" />
    }
    render(
      <Layer client={newClient()}>
        <Picker />
      </Layer>,
    )
    const input = field()
    await user.click(input)
    await user.keyboard("{ArrowDown}")
    await user.click(await screen.findByRole("option", { name: "Prisma Lince S.A." }))
    await waitFor(() => expect(reads()).toBe(1))
    const expectChosen = () => {
      expect(document.activeElement).toBe(input)
      expect(input.disabled).toBe(false)
      expect(input.value).toBe("Prisma Lince S.A.")
    }
    expectChosen()
    await act(async () => releaseReads())
    expectChosen()
  })

  test("on its own it holds the choice, sends it with a form by name and reports it", async () => {
    const user = userEvent.setup({ delay: null })
    const { customers, release } = setup()
    release()
    const changes: unknown[] = []
    render(
      <Layer client={newClient()}>
        <form aria-label="Pedido">
          <ResourceCombobox
            resource={customers}
            name="customerId"
            defaultValue={null}
            onValueChange={(next) => changes.push(next)}
            aria-label="Cliente"
          />
        </form>
      </Layer>,
    )
    const form = screen.getByRole<HTMLFormElement>("form", { name: "Pedido" })
    await user.click(field())
    await user.keyboard("{ArrowDown}")
    await user.click(await screen.findByRole("option", { name: "Prisma Lince S.A." }))
    await waitFor(() => expect(field().value).toBe("Prisma Lince S.A."))
    expect(new FormData(form).get("customerId")).toBe("29")
    expect(changes).toEqual([29])
  })

  test("editing a record in a ResourceForm, the related title shows from the row, or after its read, never the id", async () => {
    const { customers, release, reads } = setup()
    const order = z.object({
      id: z.number(),
      number: z.string(),
      customerId: z.number(),
      customer: z.object({ name: z.string() }).optional(),
    })
    type Order = z.infer<typeof order>
    const rows: Order[] = [
      { id: 1, number: "SO-1158", customerId: 29 },
      { id: 2, number: "SO-1159", customerId: 29, customer: { name: "Prisma Lince S.A." } },
    ]
    const orders = defineResource("orders", {
      one: "Pedido",
      other: "Pedidos",
      service: memoryService(order, { rows }),
      title: (row) => row.number,
      fields: {
        id: data(z.number()),
        number: text({ label: "Número" }),
        customerId: relation(() => customers, { label: "Cliente", required: true, show: "name", load: true }),
      },
    })
    const embedded = render(
      <Layer client={newClient()}>
        <ResourceForm resource={orders} id={2} draft={false} />
      </Layer>,
    )
    const form = await screen.findByRole("form")
    await waitFor(() => expect(within(form).getByRole("combobox", { name: /Cliente/u })).toBeTruthy())
    const held = within(form).getByRole("combobox", { name: /Cliente/u })
    expect(held instanceof HTMLInputElement && held.value).toBe("Prisma Lince S.A.")
    expect(reads()).toBe(0)
    embedded.unmount()

    render(
      <Layer client={newClient()}>
        <ResourceForm resource={orders} id={1} draft={false} />
      </Layer>,
    )
    const fetched = await screen.findByRole("form")
    const pick = () => {
      const input = within(fetched).getByRole("combobox", { name: /Cliente/u })
      if (!(input instanceof HTMLInputElement)) throw new Error("The combobox isn't an input.")
      return input
    }
    await waitFor(() => expect(pick().placeholder).toBe(dataLabelsEs.loading))
    expect(pick().value).toBe("")
    release()
    await waitFor(() => expect(pick().value).toBe("Prisma Lince S.A."))
    expect(reads()).toBe(1)
  })
})
