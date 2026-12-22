import { QueryClient } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test } from "vitest"
import { z } from "zod"

import { data, defineApp, defineResource, memoryService, textField } from "../../src/index.ts"
import { DataLayer, useResourceList } from "../../src/react/index.ts"

const row = z.object({ id: z.number(), name: z.string() })
type Row = z.infer<typeof row>

describe("a person whose permissions change without changing user", () => {
  test("reads the views on show again, and drops the reads off screen", async () => {
    let role = "admin"
    let user = { id: 5, permissions: ["rows.manage"] }
    const base = memoryService<Row, number>(row, { rows: [] })
    const resource = defineResource("permission-rows", {
      one: "Row",
      other: "Rows",
      service: { ...base, list: () => Promise.resolve({ items: [{ id: 1, name: `seen by ${role}` }], total: 1 }) },
      title: ({ name }) => name,
      fields: {
        id: data(z.number()),
        name: textField(),
      },
    })
    const client = new QueryClient()
    client.setQueryData(["app-sdk", "off-screen", [null, "5"]], "admin only")
    const app = defineApp()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <DataLayer client={client} app={app} user={user}>
        {children}
      </DataLayer>
    )
    const { result, rerender } = renderHook(() => useResourceList(resource), { wrapper })
    await waitFor(() => expect(result.current.rows.map((each) => each.name)).toEqual(["seen by admin"]))

    role = "viewer"
    user = { id: 5, permissions: [] }
    rerender()
    await waitFor(() => expect(result.current.rows.map((each) => each.name)).toEqual(["seen by viewer"]))
    expect(client.getQueryData(["app-sdk", "off-screen", [null, "5"]])).toBeUndefined()
  })
})
