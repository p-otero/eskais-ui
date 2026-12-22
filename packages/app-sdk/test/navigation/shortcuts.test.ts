import { describe, expect, test, vi } from "vitest"

import {
  createShortcutRegistry,
  normalizeShortcut,
  shortcutConflicts,
  warnShortcutConflict,
} from "../../src/navigation/shortcuts.ts"
import { navItem } from "../../src/index.ts"
import { backoffice } from "../fixtures.ts"

describe("shortcuts", () => {
  test("one spelling for the same keys", () => {
    expect(normalizeShortcut(" Shift+Mod+K ")).toBe("mod+shift+k")
    expect(normalizeShortcut("cmd+b")).toBe("meta+b")
    expect(normalizeShortcut("G   C")).toBe("g c")
  })

  test("finds the same keys, and a key that starts a sequence, where both can run", () => {
    expect(
      shortcutConflicts([
        { keys: "g c", id: "customers" },
        { keys: "G C", id: "countries" },
        { keys: "g", id: "go", scope: "orders" },
        { keys: "n", id: "customers.new", scope: "customers" },
        { keys: "n", id: "orders.new", scope: "orders" },
        { keys: "g c", id: "customers" },
      ]),
    ).toEqual([
      { keys: "g c", scope: undefined, ids: ["customers", "countries", "go"] },
      { keys: "g", scope: "orders", ids: ["go", "customers"] },
    ])
  })

  test("a registry reports a new conflict once, and forgets what leaves", () => {
    const onConflict = vi.fn()
    const registry = createShortcutRegistry({ onConflict })
    const offA = registry.add({ keys: "mod+b", id: "customers.block" })
    expect(onConflict).not.toHaveBeenCalled()
    const offB = registry.add({ keys: "Mod+B", id: "orders.cancel" })
    expect(onConflict).toHaveBeenCalledWith({
      keys: "mod+b",
      scope: undefined,
      ids: ["customers.block", "orders.cancel"],
    })
    offB()
    expect(registry.conflicts()).toEqual([])
    expect(registry.entries()).toHaveLength(1)
    offA()
  })

  test("the warning names both owners, and resources give navItem their list shortcut", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    warnShortcutConflict({ keys: "g c", scope: "main", ids: ["customers", "countries"] })
    expect(warn).toHaveBeenCalledWith('Shortcut "g c" in main is taken by "customers" and "countries".')
    warn.mockRestore()
    const { customers } = backoffice()
    expect(navItem(customers).shortcut).toBeUndefined()
    const withKeys = { ...customers, shortcuts: { list: "g c" } } as const
    expect(navItem(withKeys).shortcut).toBe("g c")
    expect(navItem(withKeys, { shortcut: "g x" }).shortcut).toBe("g x")
  })
})
