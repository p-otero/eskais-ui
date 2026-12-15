import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { StrictMode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import {
  ActionTargetKind,
  createControllerScope,
  createSession,
  defineAction,
  defineResource,
  memoryService,
  type HistorySource,
} from "../../src/index.ts"
import {
  DataLayer,
  useActionDialog,
  useActionPreview,
  useResourceCount,
  useResourceHistory,
  useResourceOptions,
} from "../../src/react/index.ts"
import { backoffice } from "../fixtures.ts"

const noteSchema = z.object({ id: z.number(), text: z.string() })
type Note = z.infer<typeof noteSchema>

afterEach(() => {
  cleanup()
})

describe("useResourceCount, useResourceHistory, useResourceOptions, useActionDialog and useActionPreview on defineController", () => {
  test("register all 5 controllers in DataLayer.scope, survive StrictMode and clean up on unmount", async () => {
    const { customers, countries } = backoffice({ count: 5 })
    const historySource: HistorySource<Note, number> = {
      list: () => Promise.resolve({ items: [{ id: 1, at: Date.UTC(2026, 11, 10), snapshot: { id: 1, text: "v1" } }] }),
    }
    const notes = defineResource<Note>()({
      key: "react-history-notes",
      schema: noteSchema,
      service: memoryService(noteSchema, { rows: [{ id: 1, text: "v1" }] }),
      audit: { history: historySource },
    })
    const action = defineAction({
      id: "react.dialog-preview",
      run: () => Promise.resolve("done"),
      preview: () => Promise.resolve({ summary: "Will run" }),
    })

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const session = createSession({ user: { id: 1 }, can: () => true })
    const scope = createControllerScope()

    function Panel() {
      const count = useResourceCount(customers, {})
      const history = useResourceHistory(notes, 1)
      const opts = useResourceOptions(countries)
      const dialog = useActionDialog(action)
      const preview = useActionPreview(action, { kind: ActionTargetKind.none }, undefined, { enabled: true })
      return (
        <div>
          <span data-testid="count">{String(count.count ?? -1)}</span>
          <span data-testid="history">{String(history.entries.length)}</span>
          <span data-testid="options">{String(opts.options.length)}</span>
          <span data-testid="preview">{preview.preview?.summary ?? ""}</span>
          <span data-testid="open">{String(dialog.open)}</span>
          <button type="button" onClick={() => dialog.setOpen(true)}>
            Open
          </button>
          <button type="button" onClick={() => void dialog.submit()}>
            Confirm
          </button>
        </div>
      )
    }

    const rendered = render(
      <StrictMode>
        <DataLayer client={client} session={session} scope={scope}>
          <Panel />
        </DataLayer>
      </StrictMode>,
    )

    await waitFor(() => {
      expect(screen.getByTestId("count").textContent).toBe("5")
      expect(screen.getByTestId("history").textContent).toBe("1")
      expect(Number(screen.getByTestId("options").textContent)).toBeGreaterThan(0)
      expect(screen.getByTestId("preview").textContent).toBe("Will run")
    })
    expect(scope.size()).toBe(5)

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
