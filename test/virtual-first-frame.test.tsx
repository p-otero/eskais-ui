import { render } from "@testing-library/react"
import { beforeEach, expect, test, vi } from "vitest"

type Row = { id: string; title: string }

const rows: Row[] = Array.from({ length: 5000 }, (_, index) => ({
  id: `R-${String(index)}`,
  title: `Row ${String(index)}`,
}))

const drawn = new Set<string>()
const titleOf = (row: Row) => {
  drawn.add(row.id)
  return row.title
}

// Perf: each list starts from modules nobody has loaded, as a page does, so a part that arrives later shows what the
// list draws without it.
beforeEach(() => {
  drawn.clear()
  vi.resetModules()
})

const settled = () => new Promise((done) => setTimeout(done, 50))

test("a list with its rows in memory never draws them all, not even in its first frame", async () => {
  const { List, ListItem } = await import("@/components/ui/list-item")
  render(
    <List
      aria-label="Inbox"
      items={rows}
      getItemId={(row) => row.id}
      itemText={(row) => row.title}
      renderItem={(row) => <ListItem id={row.id} title={titleOf(row)} />}
    />,
  )
  expect(drawn.size).toBeLessThan(200)
  await settled()
  expect(drawn.size).toBeLessThan(200)
})

test("nor does a table", async () => {
  const { DataTable } = await import("@/components/ui/data-table")
  render(
    <DataTable
      label="Orders"
      rows={rows}
      getRowId={(row) => row.id}
      getRowLabel={(row) => row.title}
      columns={[{ id: "title", header: "Title", cell: titleOf }]}
    />,
  )
  expect(drawn.size).toBeLessThan(200)
  await settled()
  expect(drawn.size).toBeLessThan(200)
})
