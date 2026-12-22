import { describe, expect, test } from "vitest"

import { count, createSession, defineNav, memoryRouter, navItem, ResourceAction, resolveText } from "../../src/index.ts"
import { memoryPreferences } from "../../src/entry/settings.ts"
import { NavMatch } from "../../src/index.ts"
import { ScreenKind } from "../../src/index.ts"
import { backoffice, CustomerStatus } from "../fixtures.ts"
import { allowed, denied } from "../decisions.ts"

function setup(path = "/customers") {
  const { customers, countries } = backoffice()
  const router = memoryRouter(path)
  const preferences = memoryPreferences()
  const session = createSession({ user: { name: "Ana" } })
  const nav = defineNav({
    router,
    preferences,
    items: [
      {
        group: "operations",
        label: "Operación",
        items: [navItem(customers, { shortcut: "g c", badge: count(customers, { status: CustomerStatus.blocked }) })],
      },
      { group: "reference", label: "Datos maestros", collapsible: true, items: [navItem(countries)] },
      {
        group: "system",
        label: "Sistema",
        items: [
          { id: "home", label: "Inicio", to: "/", match: NavMatch.exact },
          {
            id: "settings",
            label: "Ajustes",
            to: "/settings",
            can: ({ has }) => has("settings.read") || { allowed: false, reason: "Solo administración." },
          },
        ],
      },
    ],
  })
  nav.attach({ session })
  return { nav, router, preferences, customers }
}

describe("defineNav", () => {
  test("items from resources take their label, path and permission", () => {
    const { nav } = setup()
    expect(resolveText(nav.find("customers")?.label, undefined)).toBe("Clientes")
    expect(nav.find("customers")).toMatchObject({ to: "/customers", can: ResourceAction.list })
    expect(nav.visibleItems().map((item) => item.id)).toEqual(["customers", "countries", "home"])
    expect(nav.resources().map((resource) => resource.key)).toEqual(["customers", "countries"])
  })

  test("the current item and the trail follow nested routes", () => {
    const { nav } = setup()
    expect(nav.current("/customers/7/edit")?.id).toBe("customers")
    expect(nav.current("/")?.id).toBe("home")
    expect(nav.current("/elsewhere")).toBeUndefined()
    const trail = nav.trail("/customers/7/edit")
    expect(trail.map((entry) => entry.id)).toEqual(["customers", "customers:7", "customers:7:edit"])
    expect(trail[1]).toMatchObject({ to: "/customers/7", record: { id: "7" } })
    expect(trail[2]).toMatchObject({ to: "/customers/7/edit", screen: ScreenKind.edit })
    expect(nav.documentTitle("/customers")).toBe("Clientes")
  })

  test("navigate refuses unknown and forbidden pages with why", () => {
    const { nav, router } = setup()
    expect(nav.checkNavigate("x")).toEqual(denied('no page named "x"'))
    expect(nav.checkNavigate("settings")).toEqual(denied("Solo administración."))
    expect(nav.checkNavigate("countries")).toEqual(allowed)
    expect(nav.navigate("countries")).toEqual(allowed)
    expect(router.location().pathname).toBe("/countries")
    expect(nav.navigate("settings")).toEqual(denied("Solo administración."))
    expect(nav.navigate("x")).toEqual(denied('no page named "x"'))
    expect(router.location().pathname).toBe("/countries")
  })

  test("pins, records recents and folds groups, in its preferences", async () => {
    const { nav, router, preferences } = setup()
    const detach = nav.attach()
    expect(nav.pin("countries")).toEqual(allowed)
    expect(nav.pin("nope")).toEqual(denied('no page named "nope"'))
    expect(nav.getSnapshot().favorites).toEqual(["countries"])
    router.navigate("/countries")
    router.navigate("/customers/3")
    expect(nav.getSnapshot().recents).toEqual(["customers", "countries"])
    nav.setCollapsed("reference", true)
    expect(await preferences.get("nav:collapsed")).toEqual(["reference"])
    expect(nav.unpin("countries")).toEqual(allowed)
    expect(nav.isFavorite("countries")).toBe(false)
    detach()
  })

  test("a folded group opens by itself when its page becomes current, also from the stored state", async () => {
    const { nav, router, preferences } = setup()
    await preferences.set("nav:collapsed", ["reference"])
    expect(nav.groupOf("countries")?.group).toBe("reference")
    const detach = nav.attach()
    await Promise.resolve()
    await Promise.resolve()
    expect(nav.isCollapsed("reference")).toBe(true)
    router.navigate("/countries")
    expect(nav.isCollapsed("reference")).toBe(false)
    expect(await preferences.get("nav:collapsed")).toEqual([])
    nav.setCollapsed("reference", true)
    expect(nav.isCollapsed("reference")).toBe(true)
    router.navigate("/customers")
    expect(nav.isCollapsed("reference")).toBe(true)
    detach()
    const onCountries = setup("/countries")
    await onCountries.preferences.set("nav:collapsed", ["reference"])
    const stop = onCountries.nav.attach()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(onCountries.nav.isCollapsed("reference")).toBe(false)
    stop()
  })

  test("routes() needs a builder, and passes itself to it", () => {
    const { nav } = setup()
    expect(() => nav.routes()).toThrow(/route builder/u)
    const withRoutes = defineNav({
      router: memoryRouter(),
      items: [],
      routes: (built) => built.resources().map(String),
    })
    expect(withRoutes.routes()).toEqual([])
  })
})
