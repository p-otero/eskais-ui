import { afterEach, describe, expect, test, vi } from "vitest"

import {
  createSession,
  defineLocale,
  defineNav,
  defineShortcuts,
  keyHandler,
  matchesStep,
  memoryRouter,
  navItem,
  resolveText,
  ResourceAction,
} from "../../src/index.ts"
import { backoffice } from "../fixtures.ts"

const keyK = (init: KeyboardEventInit) => new KeyboardEvent("keydown", { key: "k", ...init })

function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe("defineShortcuts", () => {
  test("runs one key, a sequence within its time, and never a plain key while typing", () => {
    vi.useFakeTimers()
    const router = memoryRouter("/")
    const shortcuts = defineShortcuts([
      { id: "orders.new", keys: "n", label: "New order", run: (context) => context.router?.navigate("/orders/new") },
      { id: "orders", keys: "g o", label: "Orders", run: (context) => context.router?.navigate("/orders") },
      { id: "search", keys: "mod+k", label: "Search", run: (context) => context.router?.navigate("/search") },
    ])
    const detach = shortcuts.attach({ router })
    press("n")
    expect(router.location().pathname).toBe("/orders/new")
    press("g")
    press("o")
    expect(router.location().pathname).toBe("/orders")
    press("g")
    vi.advanceTimersByTime(1500)
    press("o")
    expect(router.location().pathname).toBe("/orders")
    const field = document.createElement("input")
    document.body.append(field)
    router.navigate("/")
    expect(press("n", {}, field).defaultPrevented).toBe(false)
    expect(router.location().pathname).toBe("/")
    press("k", { ctrlKey: true }, field)
    expect(router.location().pathname).toBe("/search")
    detach()
  })

  test("mod is ⌘ on Apple's platforms and Ctrl elsewhere; a symbol ignores the Shift that types it", () => {
    expect(matchesStep("mod+k", keyK({ metaKey: true }), true)).toBe(true)
    expect(matchesStep("mod+k", keyK({ ctrlKey: true }), true)).toBe(false)
    expect(matchesStep("mod+k", keyK({ ctrlKey: true }), false)).toBe(true)
    expect(matchesStep("?", new KeyboardEvent("keydown", { key: "?", shiftKey: true }), false)).toBe(true)
    expect(matchesStep("n", new KeyboardEvent("keydown", { key: "N", shiftKey: true }), false)).toBe(false)
    vi.stubGlobal("navigator", { platform: "MacIntel" })
    const run = vi.fn()
    keyHandler(() => [{ keys: "mod+s", run }])(new KeyboardEvent("keydown", { key: "s", metaKey: true }))
    expect(run).toHaveBeenCalledTimes(1)
  })

  test("a refused shortcut says why, and two with one id throw", () => {
    const run = vi.fn()
    const shortcuts = defineShortcuts([
      { id: "orders.export", keys: "e", label: "Export", run, when: () => ({ allowed: false, reason: "busy" }) },
      { id: "help", keys: "shift+?", label: "Help", run, when: () => false },
    ])
    expect(shortcuts.run("orders.export")).toEqual({ allowed: false, reason: "busy" })
    expect(shortcuts.check("help")).toEqual({ allowed: false, reason: 'the shortcut "help" isn\'t available here' })
    expect(shortcuts.run("nope")).toEqual({ allowed: false, reason: 'no shortcut named "nope"' })
    expect(run).not.toHaveBeenCalled()
    expect(() =>
      defineShortcuts([
        { id: "a", keys: "a", label: "A", run },
        { id: "a", keys: "b", label: "B", run },
      ]),
    ).toThrow(/"a"/)
  })

  test("reports keys that collide in development", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    defineShortcuts([
      { id: "go", keys: "g", label: "Go", run: () => undefined },
      { id: "orders", keys: "g o", label: "Orders", run: () => undefined },
    ])
    expect(warn).toHaveBeenCalledWith('Shortcut "g" is taken by "go" and "orders".')
    warn.mockRestore()
  })
})

describe("nav.shortcuts()", () => {
  test("puts the pages the session may open before the app's own, all under the nav's router", () => {
    const { customers, countries } = backoffice()
    const router = memoryRouter("/")
    const nav = defineNav({
      router,
      session: createSession({
        user: {},
        can: (action, subject) => subject?.resource !== "countries" || action !== ResourceAction.list,
      }),
      items: [navItem(customers, { shortcut: "g c" }), navItem(countries, { shortcut: "g p" })],
      shortcuts: defineShortcuts([
        {
          id: "customers.new",
          keys: "n",
          label: "New customer",
          run: ({ router: on }) => on?.navigate("/customers/new"),
        },
      ]),
    })
    const shortcuts = nav.shortcuts()
    expect(shortcuts.entries.map((entry) => entry.id)).toEqual(["customers", "customers.new"])
    const locale = defineLocale("en", { messages: { goTo: "Go to" } })
    expect(resolveText(shortcuts.find("customers")?.group, locale)).toBe("Go to")
    expect(shortcuts.find("customers")?.palette).toBe(false)
    expect(shortcuts.run("customers.new")).toBe(true)
    expect(router.location().pathname).toBe("/customers/new")
    expect(shortcuts.run("customers")).toBe(true)
    expect(router.location().pathname).toBe("/customers")
    const routed = nav.withRouter(memoryRouter("/"))
    routed.shortcuts().run("customers.new")
    expect(routed.router.location().pathname).toBe("/customers/new")
  })
})
