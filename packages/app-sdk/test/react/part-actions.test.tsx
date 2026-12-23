import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { expect, test } from "vitest"
import { z } from "zod"

import {
  ActionScope,
  data,
  DecisionKind,
  defineAction,
  defineApp,
  defineBulkAction,
  defineErrors,
  defineResource,
  defineView,
  flagField,
  memoryRouter,
  memoryService,
  textField,
  type CanAnswer,
} from "../../src/index.ts"
import {
  DataLayer,
  useActionDialog,
  useActionForm,
  useBulkActions,
  useRowActions,
  useToolbarActions,
} from "../../src/react/index.ts"
import { NoticeTone } from "../../src/react/notice.ts"
import { ResourceItem } from "../../src/react/action-items.ts"
import { type Notice } from "../../src/react/index.ts"

const note = z.object({ id: z.number(), text: z.string(), locked: z.boolean() })
type Note = z.infer<typeof note>

const refuse = (reason: string): CanAnswer => ({ allowed: false, reason })
const unlocked = ({ row }: { row: Note | undefined }) => row?.locked !== true || refuse("It's locked.")

function setup(readOnly = false) {
  const service = memoryService(note, {
    rows: [
      { id: 1, text: "Open", locked: false },
      { id: 2, text: "Locked", locked: true },
    ],
  })
  const notes = defineResource("notes", {
    one: "Note",
    other: "Notes",
    service: readOnly ? { ...service, capabilities: { ...service.capabilities, readOnly: true } } : service,
    title: (row) => row.text,
    fields: {
      id: data(z.number()),
      text: textField(),
      locked: flagField(),
    },
    can: {
      create: () => refuse("Only editors add notes."),
      update: unlocked,
      remove: unlocked,
      history: unlocked,
    },
    audit: { history: { list: () => Promise.resolve({ items: [] }) } },
  })
  const pin = defineBulkAction(notes, {
    id: "notes.pin",
    label: "Pin",
    batch: () => Promise.resolve(),
    success: "Pinned.",
  })
  const archive = defineAction(notes, {
    id: "notes.archive",
    label: "Archive",
    confirm: { tone: "destructive", title: "Archive it?" },
    run: () => Promise.resolve(),
  })
  const sweep = defineAction(notes, {
    id: "notes.sweep",
    scope: ActionScope.global,
    label: "Sweep",
    run: (): Promise<void> => Promise.reject(new Error("The sweeper is down.")),
  })
  const notices: Notice[] = []
  const notify = (notice: Notice) => {
    notices.push(notice)
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const user = { id: "ana" }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DataLayer
      client={client}
      app={defineApp()}
      user={user}
      router={memoryRouter("/notes")}
      errors={defineErrors({ retry: { attempts: 0 } })}
    >
      {children}
    </DataLayer>
  )
  return { service, notes, pin, archive, sweep, notices, notify, wrapper }
}

const open: Note = { id: 1, text: "Open", locked: false }
const locked: Note = { id: 2, text: "Locked", locked: true }

test("a row's items: open, edit, its actions, history, the destructive ones and remove, each off with why", () => {
  const { notes, pin, archive, wrapper } = setup()
  const { result } = renderHook(
    () => useRowActions(notes, locked, [pin, archive], { onOpen: () => undefined, onEdit: () => undefined }),
    { wrapper },
  )
  const menu = result.current
  expect(menu.label).toBe("Actions for Locked")
  expect(menu.items.map((item) => item.id)).toEqual([
    ResourceItem.open,
    ResourceItem.edit,
    "notes.pin",
    ResourceItem.history,
    "notes.archive",
    ResourceItem.remove,
  ])
  const edit = menu.items.find((item) => item.id === ResourceItem.edit)!
  expect(edit.reason).toBe("It's locked.")
  expect(edit.props.disabled).toBe(true)
  expect(edit.itemProps).toMatchObject({ value: ResourceItem.edit, disabled: true })
  expect(menu.items.find((item) => item.id === ResourceItem.open)!.decision.kind).toBe(DecisionKind.allowed)
  expect(menu.items.find((item) => item.id === ResourceItem.remove)!.destructive).toBe(true)
})

test("what doesn't apply isn't listed: edit and remove on a read-only service, open and edit without a handler", () => {
  const { notes, wrapper } = setup(true)
  const { result } = renderHook(() => useRowActions(notes, open, [], { onEdit: () => undefined, history: false }), {
    wrapper,
  })
  expect(result.current.items).toEqual([])
})

test("an action that runs at once runs with its notice; one that confirms opens, and removal confirms", async () => {
  const { notes, pin, archive, notices, notify, service, wrapper } = setup()
  const { result } = renderHook(() => useRowActions(notes, open, [pin, archive], { notify }), { wrapper })
  await act(async () => {
    await result.current.items.find((item) => item.id === "notes.pin")!.itemProps.onSelect()
  })
  expect(notices).toEqual([expect.objectContaining({ tone: NoticeTone.success, title: "Pinned." })])
  act(() => {
    void result.current.items.find((item) => item.id === "notes.archive")!.props.onClick()
  })
  expect(result.current.opened?.id).toBe("notes.archive")
  expect(result.current.opened?.entry).toBe(archive)
  act(() => {
    result.current.close()
  })
  expect(result.current.opened).toBeUndefined()
  act(() => {
    void result.current.items.find((item) => item.id === ResourceItem.remove)!.props.onClick()
  })
  expect(result.current.removal).toMatchObject({ open: true, title: "Delete Open?" })
  await act(async () => {
    await result.current.removal.confirm()
  })
  expect(service.rows().map((row) => row.id)).toEqual([2])
  expect(notices.at(-1)?.tone).toBe(NoticeTone.success)
})

test("the selection's items are off while nothing is selected, and a run leaves the selection", async () => {
  const { notes, pin, notices, notify, wrapper } = setup()
  const view = defineView(notes, {})
  const rows = [open, locked]
  const { result } = renderHook(() => useBulkActions(notes, view, rows, [pin], { total: 2, notify }), { wrapper })
  expect(result.current.count).toBe(0)
  expect(result.current.items.map((item) => [item.id, item.props.disabled])).toEqual([
    ["notes.pin", true],
    [ResourceItem.remove, true],
  ])
  act(() => {
    view.selection.select(["1", "2"])
  })
  await waitFor(() => expect(result.current.items[0]!.props.disabled).toBe(false))
  expect(result.current.count).toBe(2)
  await act(async () => {
    await result.current.items[0]!.itemProps.onSelect()
  })
  expect(notices).toHaveLength(1)
  expect(view.selection.count(2)).toBe(0)
})

test("the page's items: Create off with why, and a global action whose failure is a notice", async () => {
  const { notes, sweep, notices, notify, wrapper } = setup()
  const { result } = renderHook(() => useToolbarActions(notes, [sweep], { onCreate: () => undefined, notify }), {
    wrapper,
  })
  const [create, global] = result.current.items
  expect(create).toMatchObject({ id: ResourceItem.create, label: "New note", reason: "Only editors add notes." })
  await act(async () => {
    await global!.itemProps.onSelect()?.catch(() => undefined)
  })
  expect(notices).toEqual([expect.objectContaining({ tone: NoticeTone.error, title: "Something went wrong" })])
})

test("useActionDialog and useActionForm give props for the button that opens and the one that submits", () => {
  const { pin, wrapper } = setup()
  const { result } = renderHook(
    () => ({ dialog: useActionDialog(pin, { on: locked }), form: useActionForm(pin, { on: locked }) }),
    {
      wrapper,
    },
  )
  expect(result.current.dialog.props.disabled).toBe(false)
  expect(result.current.form.props).toEqual({ type: "submit", disabled: false })
  act(() => {
    void result.current.dialog.props.onClick()
  })
  expect(result.current.dialog.open).toBe(true)
})

test("a screen's overrides: no confirmation runs at once and keeps the agent's question, and its own success sentence", async () => {
  const { notes, pin, archive, notices, notify, service, wrapper } = setup()
  const { result } = renderHook(
    () =>
      useRowActions(notes, open, [pin, archive], {
        notify,
        confirm: { "notes.archive": false, remove: false },
        success: { "notes.pin": false, "notes.archive": "Archived for now.", remove: "Gone." },
      }),
    { wrapper },
  )
  const archiveItem = result.current.items.find((item) => item.id === "notes.archive")!
  expect(archiveItem.props["data-agent-confirm"]).toBe("Archive it?")
  await act(async () => {
    await archiveItem.props.onClick()
  })
  expect(result.current.opened).toBeUndefined()
  await act(async () => {
    await result.current.items.find((item) => item.id === "notes.pin")!.itemProps.onSelect()
  })
  const removeItem = result.current.items.find((item) => item.id === ResourceItem.remove)!
  expect(removeItem.props["data-agent-confirm"]).toBeDefined()
  await act(async () => {
    await removeItem.props.onClick()
  })
  expect(result.current.removal.open).toBe(false)
  expect(service.rows().map((row) => row.id)).toEqual([2])
  expect(notices.map((notice) => notice.title)).toEqual(["Archived for now.", "Gone."])
})

test("a screen's confirmation words replace the removal's own", () => {
  const { notes, wrapper } = setup()
  const { result } = renderHook(
    () => useRowActions(notes, open, [], { confirm: { remove: { title: "Throw it away?" } } }),
    { wrapper },
  )
  act(() => {
    void result.current.items.find((item) => item.id === ResourceItem.remove)!.props.onClick()
  })
  expect(result.current.removal).toMatchObject({ open: true, title: "Throw it away?" })
})
