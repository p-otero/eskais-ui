import { act, render, screen } from "@testing-library/react"
import { Suspense } from "react"
import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  data,
  defineApp,
  defineLocale,
  defineNav,
  defineResource,
  defineValues,
  defineWords,
  memoryRouter,
  memoryService,
  navItem,
  resolveText,
  translate,
} from "../../src/index.ts"
import { DataLayer, useLocales, useNav, useText } from "../../src/react/index.ts"
import { useDataLayer, useLocalized } from "../../src/react/data-layer.tsx"

const words = defineWords("orders", { title: "Orders" })
const status = defineValues({ paid: "Paid" })
const inOrders = Object.assign(
  { in: () => inOrders },
  { "~catalog": { scope: "orders", key: (path: string) => `resources.orders.${path}` } },
)

const orderResource = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService(z.object({ id: z.number() }), { rows: [] }),
  title: (row) => String(row.id),
  fields: { id: data(z.number()) },
})

const translations = [
  translate(orderResource, "es", { one: "Pedido", other: "Pedidos", fields: {} }),
  translate(words, "es", { title: "Pedidos" }),
  translate(status, "es", { paid: "Pagado" }),
]

function setup(first: string) {
  const answer = Promise.withResolvers<{ default: typeof translations }>()
  const orders = vi.fn(() => answer.promise)
  const spanish = defineLocale("es", { words: { orders } })
  const locales = first === "es" ? ([spanish, "en"] as const) : (["en", spanish] as const)
  return {
    app: defineApp({ locales, localeChoice: { detect: false } }),
    orders,
    answer: () => {
      answer.resolve({ default: translations })
    },
  }
}

const seen: string[] = []

function Screen() {
  useLocalized(inOrders)
  const t = useText()
  const { set } = useLocales()
  const text = `${t(words.title)} ${useLocalized(status).label("paid")}`
  seen.push(text)
  return (
    <button type="button" onClick={() => set("es")}>
      {text}
    </button>
  )
}

const page = (app: ReturnType<typeof setup>["app"]) => (
  <DataLayer app={app} user={null}>
    <Suspense fallback="…">
      <Screen />
    </Suspense>
  </DataLayer>
)

const nav = defineNav({ router: memoryRouter("/orders"), items: [navItem(orderResource)] })

function Sidebar() {
  const { locale } = useDataLayer()
  const labels = useNav(nav).items.map((item) => resolveText(item.label, locale))
  seen.push(...labels)
  return <nav>{labels}</nav>
}

// Spec: React reports a wait it lost once per process, so every test looks: the first one gets it.
const complaints = vi.spyOn(console, "error")

describe("words that load with their screen", () => {
  test("a nav waits for its resources' words, as the page the server sent has them", async () => {
    seen.length = 0
    const { app, answer } = setup("es")
    await act(async () => {
      render(
        <DataLayer app={app} user={null}>
          <Suspense fallback="…">
            <Sidebar />
          </Suspense>
        </DataLayer>,
      )
      await Promise.resolve()
    })
    expect(screen.queryByRole("navigation")).toBeNull()
    await act(async () => {
      answer()
      await Promise.resolve()
    })
    expect((await screen.findByRole("navigation")).textContent).toBe("Pedidos")
    expect(new Set(seen)).toEqual(new Set(["Pedidos"]))
    expect(complaints).not.toHaveBeenCalled()
  })

  test("the first render waits for them, so the source's language never shows", async () => {
    seen.length = 0
    const { app, orders, answer } = setup("es")
    await act(async () => {
      render(page(app))
      await Promise.resolve()
    })
    expect(screen.queryByRole("button")).toBeNull()
    await act(async () => {
      answer()
      await Promise.resolve()
    })
    expect(await screen.findByRole("button", { name: "Pedidos Pagado" })).toBeDefined()
    expect(new Set(seen)).toEqual(new Set(["Pedidos Pagado"]))
    expect(orders).toHaveBeenCalledTimes(1)
    expect(complaints).not.toHaveBeenCalled()
  })

  test("a switch keeps the page as it is until the new language has its words", async () => {
    seen.length = 0
    const { app, answer } = setup("en")
    render(page(app))
    act(() => {
      screen.getByRole("button", { name: "Orders Paid" }).click()
    })
    expect(screen.getByRole("button", { name: "Orders Paid" })).toBeDefined()
    await act(async () => {
      answer()
      await Promise.resolve()
    })
    expect(await screen.findByRole("button", { name: "Pedidos Pagado" })).toBeDefined()
    expect(new Set(seen)).toEqual(new Set(["Orders Paid", "Pedidos Pagado"]))
    expect(complaints).not.toHaveBeenCalled()
  })
})
