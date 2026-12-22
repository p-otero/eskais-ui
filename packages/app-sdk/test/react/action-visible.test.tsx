import { renderHook } from "@testing-library/react"
import { describe, expect, test } from "vitest"

import { Hidden, defineAction, defineApp } from "../../src/index.ts"
import { DataLayer, useAction } from "../../src/react/index.ts"

const Permission = { customersBlock: "customers.block" } as const
type Customer = { id: number }

const block = defineAction<Customer>()({
  id: "visible.block",
  can: ({ has }) => has(Permission.customersBlock) || Hidden,
  run: () => Promise.resolve(),
})
const app = defineApp({ actions: [block], permissions: Permission })

function stateFor(permissions: readonly string[]) {
  return renderHook(() => useAction(block, { on: { id: 1 } }), {
    wrapper: ({ children }) => (
      <DataLayer app={app} user={{ id: 1, permissions }}>
        {children}
      </DataLayer>
    ),
  }).result.current
}

describe("an action whose can answers Hidden", () => {
  test("isn't visible, and its props hide the button rather than show it off", () => {
    const hidden = stateFor([])
    expect(hidden.visible).toBe(false)
    expect(hidden.props.hidden).toBe(true)
    const shown = stateFor([Permission.customersBlock])
    expect(shown.visible).toBe(true)
    expect(shown.props.hidden).toBeUndefined()
  })
})
