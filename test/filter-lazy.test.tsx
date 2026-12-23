import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import type { ServerDataTableFilterUi } from "@/components/ui/server-data-table-parts"

import { serverTaskFilters as schema, taskSource, type ServerTaskFilter } from "./fixtures/server-tasks"

const labels = { errorTitle: "Couldn't load", retry: "Retry", emptyTitle: "Nothing" }
const columns = [{ id: "id", header: "Task", cell: (task: { id: string }) => task.id }]

let failing: ReadonlySet<string> = new Set()

// Spec: `vi.resetModules` gives each test modules nobody has loaded yet, as a browser that opens the page.
beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal("requestIdleCallback", () => 0)
  failing = new Set()
  for (const name of ["filter-chip-editor", "filter-chips", "filter-panel"])
    vi.doMock(`@/components/ui/${name}`, async (original) => {
      if (failing.has(name)) throw new Error("offline")
      return original()
    })
})

afterEach(() => {
  cleanup()
  vi.doUnmock("@/components/ui/filter-chip-editor")
  vi.doUnmock("@/components/ui/filter-chips")
  vi.doUnmock("@/components/ui/filter-panel")
  vi.unstubAllGlobals()
})

async function renderChips(filter: ServerTaskFilter = {}) {
  const { FilterChips } = await import("@/components/ui/filter-chips")
  const { FilterScope } = await import("@/components/ui/filter-scope")
  const { usePageController } = await import("@/components/ui/use-server-data")
  const { createDataClient, DataProvider } = await import("@/components/ui/server-data")
  const source = taskSource({ key: ["test", "filter-lazy"] })
  function Chips() {
    const { state, controller } = usePageController(source, { filter })
    return (
      <FilterScope schema={schema} controller={controller} label="Task filters">
        <FilterChips fields={["status", "priority"]} />
        <output data-testid="applied">{JSON.stringify(state.filter)}</output>
      </FilterScope>
    )
  }
  render(
    <DataProvider client={createDataClient()}>
      <Chips />
    </DataProvider>,
  )
  return within(screen.getByRole("toolbar", { name: "Filters" }))
}

async function renderTable(
  filterUi: ServerDataTableFilterUi,
  source = taskSource({ key: ["test", "lazy", filterUi] }),
) {
  const { ServerDataTable } = await import("@/components/ui/server-data-table")
  const { createDataClient, DataProvider } = await import("@/components/ui/server-data")
  await act(async () => {
    render(
      <DataProvider client={createDataClient({ retryDelay: 0 })}>
        <ServerDataTable
          label="Tasks"
          source={source}
          columns={columns}
          filters={schema}
          filterUi={filterUi}
          pageSize={5}
          labels={labels}
        />
      </DataProvider>,
    )
  })
}

describe("chips whose editors aren't here yet", () => {
  test("a chip shows its summary, and a press opens its editor once it's here", async () => {
    const user = userEvent.setup({ delay: null })
    const toolbar = await renderChips({ status: ["open"] })
    await user.click(toolbar.getByRole("button", { name: "Status: Open" }))
    await user.click(await screen.findByRole("checkbox", { name: "Done" }))
    expect(screen.getByTestId("applied").textContent).toContain("done")
  })

  test("a filter is added by the first press, from the pointer or the keyboard", async () => {
    const user = userEvent.setup({ delay: null })
    const toolbar = await renderChips()
    act(() => {
      toolbar.getByRole("button", { name: "Add filter: Status" }).focus()
    })
    await user.keyboard("{Enter}")
    expect(await screen.findByRole("checkbox", { name: "Done" })).toBeTruthy()
    await waitFor(() => expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true))
  })

  test("an editor that couldn't load says so, and a press after that opens it", async () => {
    const user = userEvent.setup({ delay: null })
    failing = new Set(["filter-chip-editor"])
    const toolbar = await renderChips({ status: ["open"] })
    await user.click(toolbar.getByRole("button", { name: "Status: Open" }))
    expect(await screen.findByText("This filter couldn't load.")).toBeTruthy()
    failing = new Set()
    await user.click(toolbar.getByRole("button", { name: "Status: Open" }))
    expect(await screen.findByRole("checkbox", { name: "Done" })).toBeTruthy()
    expect(screen.queryByText("This filter couldn't load.")).toBeNull()
  })
})

describe("a table's filter UI, loaded because it declares it", () => {
  test("its rows are asked for beside the chips, once", async () => {
    const source = taskSource({ key: ["test", "lazy", "once"] })
    const fetchPage = vi.spyOn(source, "fetchPage")
    await renderTable("chips", source)
    expect(await screen.findByRole("toolbar", { name: "Filters" })).toBeTruthy()
    await waitFor(() => expect(screen.getAllByRole("row").length).toBeGreaterThan(1))
    expect(fetchPage).toHaveBeenCalledOnce()
  })

  test("the panel's trigger is there at once, and its first press opens the panel", async () => {
    const user = userEvent.setup({ delay: null })
    await renderTable("panel")
    await user.click(screen.getByRole("button", { name: "Filters" }))
    expect(await screen.findByRole("complementary", { name: "Filters" })).toBeTruthy()
  })

  test("chips that couldn't load say so over the rows, and a retry brings them", async () => {
    const user = userEvent.setup({ delay: null })
    failing = new Set(["filter-chips"])
    await renderTable("chips")
    const retry = await screen.findByRole("button", { name: "Try again" })
    await waitFor(() => expect(screen.getAllByRole("row").length).toBeGreaterThan(1))
    failing = new Set()
    await user.click(retry)
    expect(await screen.findByRole("toolbar", { name: "Filters" })).toBeTruthy()
  })
})
