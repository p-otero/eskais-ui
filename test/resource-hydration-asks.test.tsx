import { cleanup, waitFor } from "@testing-library/react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { act, Suspense, use, type ReactNode } from "react"
import { afterEach, expect, test, vi } from "vitest"
import { z } from "zod"

import { choice, data, text } from "@/components/ui/fields"
import { ResourceBoard } from "@/components/ui/resource-board"
import { ResourcePage } from "@/components/ui/resource-page"
import { ResourceTable } from "@/components/ui/resource-table"
import { defineResource, defineValues, memoryRouter, memoryService } from "@eskais/app-sdk"
import { defineBoard } from "@eskais/app-sdk/features"
import { DataLayer } from "@eskais/app-sdk/react"

afterEach(cleanup)

function shop() {
  const order = z.object({ id: z.number(), code: z.string(), status: z.enum(["open", "sent"]) })
  const service = memoryService(order, { rows: [{ id: 1, code: "PO-1", status: "open" as const }] })
  const list = vi.spyOn(service, "list")
  const get = vi.spyOn(service, "get")
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: ({ code }) => code,
    fields: {
      id: data(z.number()),
      code: text({ required: true }),
      status: choice(defineValues({ open: "Open", sent: "Sent" }), { required: true }),
    },
  })
  return { list, get, orders, board: defineBoard(orders, { groupBy: "status" }) }
}

/** Hydrates `content` in a page with its own client, beside a part whose module comes after several tries. */
async function hydrateBeside(content: ReactNode) {
  const waits = Array.from({ length: 4 }, () => Promise.withResolvers<undefined>())
  let onServer = true
  let tries = 0
  const Arriving = () => {
    if (!onServer) {
      tries += 1
      for (const { promise } of waits) use(promise)
    }
    return <p>Arrived</p>
  }
  const page = (
    <Suspense fallback={null}>
      <DataLayer>
        {content}
        <Arriving />
      </DataLayer>
    </Suspense>
  )
  const container = document.createElement("div")
  document.body.append(container)
  container.innerHTML = renderToString(page)
  onServer = false
  const root = await act(async () => hydrateRoot(container, page))
  for (const { resolve } of waits)
    await act(async () => {
      resolve(undefined)
    })
  return {
    tries: () => tries,
    close: () => {
      act(() => {
        root.unmount()
      })
      container.remove()
    },
  }
}

type Shop = ReturnType<typeof shop>

test.each([
  ["table", ({ orders }: Shop) => <ResourceTable resource={orders} />],
  ["board", ({ board }: Shop) => <ResourceBoard board={board} />],
])("a %s asks for its rows once, however often the page's hydration starts again", async (_name, content) => {
  const made = shop()
  const page = await hydrateBeside(content(made))
  await waitFor(() => {
    expect(document.body.textContent).toContain("PO-1")
  })
  expect(page.tries()).toBeGreaterThan(2)
  expect(made.list).toHaveBeenCalledTimes(1)
  page.close()
})

test("a record's page asks for its record once, however often its hydration starts again", async () => {
  const made = shop()
  const page = await hydrateBeside(
    <DataLayer router={memoryRouter("/orders/1")}>
      <ResourcePage resource={made.orders} />
    </DataLayer>,
  )
  await waitFor(() => {
    expect(document.querySelector("h1")?.textContent).toBe("PO-1")
  })
  expect(page.tries()).toBeGreaterThan(2)
  expect(made.get).toHaveBeenCalledTimes(1)
  page.close()
})
