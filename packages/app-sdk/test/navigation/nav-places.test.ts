import { describe, expect, expectTypeOf, test } from "vitest"

import {
  createSession,
  defineNav,
  memoryRouter,
  navItem,
  type CanContext,
  type RecordScreenProps,
} from "../../src/index.ts"
import { NavMatch } from "../../src/index.ts"
import { ScreenKind } from "../../src/index.ts"
import { backoffice, type Customer } from "../fixtures.ts"
import { allowed } from "../decisions.ts"

const Page = () => null
const supervisors = ({ has }: CanContext) => has("queue.read") || { allowed: false, reason: "Solo supervisión." }

function setup() {
  const { customers, countries } = backoffice()
  const session = createSession({ user: { name: "Ana" } })
  const nav = defineNav({
    router: memoryRouter("/today"),
    items: [
      { id: "today", label: "Hoy", to: "/today", screen: Page },
      navItem(customers, { screens: { detail: Page } }),
      { id: "queue", label: "Cola", to: "/customers/queue", can: supervisors, screen: Page },
      { id: "reports", label: "Informes", to: "/reports", match: NavMatch.prefix, screen: Page },
      { id: "help", label: "Ayuda", to: "/help" },
      navItem(countries, { placements: [] }),
    ],
  })
  nav.attach({ session })
  return { nav, customers, countries }
}

describe("nav.placeAt", () => {
  test("finds the app's own pages and the resources' screens", () => {
    const { nav, customers, countries } = setup()
    expect(nav.placeAt()).toMatchObject({ item: { id: "today" }, pathname: "/today" })
    expect(nav.placeAt("/customers/3/edit")).toMatchObject({ resource: customers, screen: ScreenKind.edit, id: 3 })
    expect(nav.placeAt("/countries/34")).toMatchObject({ resource: countries, screen: ScreenKind.detail, id: 34 })
    expect(nav.placeAt("/help")).toBeUndefined()
  })

  test("a page is at its exact path unless it says what it matches", () => {
    const { nav } = setup()
    expect(nav.placeAt("/today/")).toMatchObject({ item: { id: "today" } })
    expect(nav.placeAt("/today/late")).toBeUndefined()
    expect(nav.placeAt("/reports/2026/q3")).toMatchObject({ item: { id: "reports" }, pathname: "/reports/2026/q3" })
  })

  test("a page under a resource's path wins over a record of that id, with its own permission", () => {
    const { nav } = setup()
    expect(nav.placeAt("/customers/queue")).toMatchObject({ item: { id: "queue" } })
    const refused = nav.checkPath("/customers/queue")
    expect(refused).toMatchObject({ reason: "Solo supervisión." })
    expect(nav.checkPath("/customers/3")).toEqual(allowed)
    expect(nav.documentTitle("/customers/queue")).toBe("Cola")
  })

  test("the item's screens win over the resource's routes", () => {
    const { nav, customers, countries } = setup()
    expect(nav.screensOf(customers).detail).toBe(Page)
    expect(nav.screensOf(customers).list).toBeUndefined()
    expect(nav.screensOf(countries)).toEqual({})
  })

  test("a resource's screens are typed for its records", () => {
    const { customers } = backoffice()
    const item = navItem(customers, {
      screens: {
        list: ({ resource }) => {
          expectTypeOf(resource.idOf).parameter(0).toExtend<Customer>()
        },
        detail: ({ id, row }) => {
          expectTypeOf(id).toEqualTypeOf<number>()
          expectTypeOf(row).toExtend<Customer>()
        },
        edit: ({ row }: { row: Customer }) => row.name,
      },
    })
    expect(Object.keys(item.screens ?? {})).toEqual(["list", "detail", "edit"])
    // @ts-expect-error -- a screen of another resource's records
    navItem(customers, { screens: { detail: (props: { row: { total: number } }) => props.row.total } })
    expectTypeOf<RecordScreenProps<Customer, number>["row"]>().toEqualTypeOf<Customer>()
  })
})
