import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { StrictMode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { createControllerScope } from "../../src/controller/controller.ts"
import {
  data as dataField,
  defineAction,
  defineApp,
  defineResource,
  memoryService,
  textField,
} from "../../src/index.ts"
import { type HistorySource } from "../../src/entry/history.ts"
import { DataLayer, useActionDialog, useResourceCount, useResourceOptions } from "../../src/react/index.ts"
import { useResourceHistory } from "../../src/react/entry/history.ts"
import { backoffice } from "../fixtures.ts"

const noteSchema = z.object({ id: z.number(), text: z.string() })
type Note = z.infer<typeof noteSchema>

afterEach(() => {
  cleanup()
})

describe("useResourceCount, useResourceHistory, useResourceOptions, and useActionDialog on defineController", () => {
  test("register all 4 controllers in DataLayer.scope, survive StrictMode and clean up on unmount", async () => {
    const { customers, countries } = backoffice({ count: 5 })
    const historySource: HistorySource<Note, number> = {
      list: () => Promise.resolve({ items: [{ id: 1, at: Date.UTC(2026, 11, 10), snapshot: { id: 1, text: "v1" } }] }),
    }
    const notes = defineResource("react-history-notes", {
      one: "Note",
      other: "Notes",
      service: memoryService(noteSchema, { rows: [{ id: 1, text: "v1" }] }),
      title: (row) => row.text,
      fields: {
        id: dataField(z.number()),
        text: textField(),
      },
      audit: { history: historySource },
    })
    const action = defineAction({
      id: "react.dialog",
      run: () => Promise.resolve("done"),
    })

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const user = { id: 1 }
    const scope = createControllerScope()

    function Panel() {
      const count = useResourceCount(customers, {})
      const history = useResourceHistory(notes, 1)
      const opts = useResourceOptions(countries)
      const dialog = useActionDialog(action)
      return (
        <div>
          <span data-testid="count">{String(count.count ?? -1)}</span>
          <span data-testid="history">{String(history.entries.length)}</span>
          <span data-testid="options">{String(opts.options.length)}</span>
          <span data-testid="open">{String(dialog.open)}</span>
          <button type="button" onClick={() => dialog.setOpen(true)}>
            Open
          </button>
          <button type="button" onClick={() => void dialog.run()}>
            Confirm
          </button>
        </div>
      )
    }

    const rendered = render(
      <StrictMode>
        <DataLayer client={client} app={defineApp()} user={user} scope={scope}>
          <Panel />
        </DataLayer>
      </StrictMode>,
    )

    await waitFor(() => {
      expect(screen.getByTestId("count").textContent).toBe("5")
      expect(screen.getByTestId("history").textContent).toBe("1")
      expect(Number(screen.getByTestId("options").textContent)).toBeGreaterThan(0)
    })
    expect(scope.size()).toBe(4)

    act(() => screen.getByRole("button", { name: "Open" }).click())
    expect(screen.getByTestId("open").textContent).toBe("true")

    act(() => screen.getByRole("button", { name: "Confirm" }).click())
    await waitFor(() => expect(screen.getByTestId("open").textContent).toBe("false"))

    rendered.unmount()
    expect(scope.size()).toBe(0)
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((entry) => entry.getObserversCount() === 0),
    ).toBe(true)
  })
})
