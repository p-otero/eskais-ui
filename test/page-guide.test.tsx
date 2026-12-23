import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { renderToString } from "react-dom/server"
import { useState, type ReactNode } from "react"
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { PageGuide, type PageGuideProps } from "@/components/ui/page-guide"
import { defineGuide, fill, guideFromProcess, press, type Guide } from "@/lib/guide"
import { createGuideStorage, type GuideProgress, type GuideStorage } from "@/lib/guide-progress"

const anyone = { byPerson: () => true, pressedByPerson: () => true }

// Workaround: the guide waits on timers and on React at once, which never ends inside "act".
beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = false
})
beforeEach(() => {
  localStorage.clear()
})
afterEach(() => {
  history.replaceState(null, "", "/")
})
vi.setConfig({ testTimeout: 30_000 })

const inForm = { in: "New customer" }
const guide = defineGuide({
  id: "customer",
  title: "Add a customer",
  steps: [
    press("New customer"),
    fill("Name", { ...inForm, say: "As on the invoice.", example: "Ada Lovelace" }),
    press("Save", { ...inForm, saves: true }),
  ],
})

function Customers({ children, remove }: { children?: ReactNode; remove?: () => void }) {
  const [open, setOpen] = useState(false)
  const close = () => {
    setOpen(false)
  }
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true)
        }}
      >
        New customer
      </Button>
      <Button data-agent-confirm="Deletes every customer" onClick={remove}>
        Delete all
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>New customer</DialogTitle>
          <Input aria-label="Name" />
          <Button onClick={close}>Save</Button>
          <Button onClick={close}>Cancel</Button>
        </DialogContent>
      </Dialog>
      {children}
    </>
  )
}

function openGuide(props: Partial<PageGuideProps> = {}, remove?: () => void) {
  const all = { guides: [guide], defaultActive: guide.id, detection: anyone, ...props }
  return render(
    <Customers {...(remove ? { remove } : {})}>
      <PageGuide {...all} />
    </Customers>,
  )
}

const assistant = () => within(document.querySelector<HTMLElement>("[data-page-assistant]")!)
const shown = <T,>(find: (view: ReturnType<typeof assistant>) => T) =>
  waitFor(() => find(assistant()), { timeout: 8000 })
const saysStep = (step: number, steps = 3) =>
  shown((view) => view.getByText(`Step ${String(step)} of ${String(steps)}`))
const choose = async (name: string) => {
  fireEvent.click(await shown((view) => view.getByRole("button", { name })))
}
const page = (name: string) => screen.getByRole("button", { name })

test("a guide follows what the person does on the real controls, to its end", async () => {
  openGuide()
  await saysStep(1)
  fireEvent.click(page("New customer"))
  await saysStep(2)
  expect(assistant().getByText("As on the invoice.")).toBeTruthy()
  const name = await screen.findByRole("textbox", { name: "Name" })
  fireEvent.input(name, { target: { value: "Grace" } })
  fireEvent.focusOut(name)
  await saysStep(3)
  fireEvent.click(page("Save"))
  await shown((view) => view.getByText("Guide finished"))
  expect(assistant().getByText("You did it all yourself. Next time, without the guide.")).toBeTruthy()
})

test("it does a step for the person, and goes back to the door when its dialog closes", async () => {
  openGuide()
  await saysStep(1)
  await choose("Do it for me")
  await saysStep(2)
  await choose("Do it for me")
  await saysStep(3)
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe("Ada Lovelace")
  fireEvent.click(page("Cancel"))
  await shown((view) => view.getByText(/closed before this was done/))
  await saysStep(1)
})

test("anything else the person does is fine, and never in the way", async () => {
  openGuide()
  await saysStep(1)
  fireEvent.click(page("Delete all"))
  expect(await shown((view) => view.getByText(/isn't part of this guide, but it's fine/))).toBeTruthy()
  expect(await saysStep(1)).toBeTruthy()
})

test("a step the app marks as a person's is theirs: the guide and an agent leave it to them", async () => {
  const remove = vi.fn()
  const risky = defineGuide({ id: "risky", title: "Start over", steps: [press("Delete all")] })
  openGuide({ guides: [risky], defaultActive: risky.id }, remove)
  await shown((view) => view.getByText(/You press this one/))
  expect(assistant().queryByRole("button", { name: "Do it for me" })).toBeNull()
  const refused = await createAgent().act({ steps: [{ ref: "Guides", action: "doStep" }] })
  expect(refused.ok).toBe(false)
  expect(refused.error?.message).toContain("only the person may decide this")
  expect(remove).not.toHaveBeenCalled()
  fireEvent.click(page("Delete all"))
  await shown((view) => view.getByText("Guide finished"))
  expect(remove).toHaveBeenCalledOnce()
})

test("it goes on another day where the person left it, from the account's storage", async () => {
  const saved = new Map<string, GuideProgress>()
  const storage: GuideStorage = {
    get: (id) => Promise.resolve(saved.get(id) ?? {}),
    set: (id, progress) => {
      saved.set(id, progress)
    },
  }
  const first = openGuide({ storage })
  await saysStep(1)
  await choose("Skip")
  await saysStep(2)
  first.unmount()
  expect(Object.values(saved.get("customer") ?? {})).toEqual(["skipped"])
  openGuide({ storage })
  await saysStep(2)
})

test("the browser's progress keeps what it can read", () => {
  localStorage.setItem("page-guide:customer", JSON.stringify({ a: "person", b: "wizard", c: 3 }))
  expect(createGuideStorage().get("customer")).toEqual({ a: "person" })
  localStorage.setItem("page-guide:customer", "{broken")
  expect(createGuideStorage().get("customer")).toEqual({})
})

test("a step on another screen goes through the app's router, and one that's nowhere says so", async () => {
  const onNavigate = vi.fn()
  const pages = defineGuide({
    id: "pages",
    title: "Two screens",
    steps: [press("Export", { page: { path: "/reports", title: "Reports" } }), press("Nowhere")],
  })
  openGuide({ guides: [pages], defaultActive: pages.id, onNavigate })
  fireEvent.click(await shown((view) => view.getByRole("link", { name: /Reports/ })))
  expect(onNavigate).toHaveBeenCalledWith("/reports", expect.anything())
  await choose("Skip")
  await shown((view) => view.getByText(/can't find it on this screen/))
})

test("a recorded process is a guide too", () => {
  const made = guideFromProcess({
    id: "p1",
    name: "Change price",
    steps: [{ id: "s1", kind: "press", target: { component: "button", label: "Save" } }],
  })
  expect(made).toMatchObject({
    title: "Change price",
    steps: [{ step: { target: { label: "Save" } } }],
  } satisfies object)
})

test("an agent starts, follows and leaves a guide, and hears what can't be", async () => {
  const onActiveChange = vi.fn()
  openGuide({ defaultActive: null, onActiveChange })
  await shown((view) => view.getByRole("button", { name: "Follow the guide Add a customer" }))
  const agent = createAgent()
  const act = (action: string, ...args: unknown[]) => agent.act({ steps: [{ ref: "Guides", action, args }] })
  for (const [action, args, why] of [
    ["skip", [], "no guide is in progress"],
    ["doStep", [], "no guide is in progress"],
    ["start", ["Fly"], `can't find a guide called "Fly"`],
  ] as [string, unknown[], string][]) {
    const refused = await act(action, ...args)
    expect(refused.ok, action).toBe(false)
    expect(refused.error?.message).toContain(why)
  }
  expect((await act("start", "Add a customer")).ok).toBe(true)
  await saysStep(1)
  expect((await act("doStep")).ok).toBe(true)
  await saysStep(2)
  expect((await act("doStep", "Alan")).ok).toBe(true)
  await saysStep(3)
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe("Alan")
  expect((await act("leave")).ok).toBe(true)
  expect(onActiveChange).toHaveBeenLastCalledWith(null, expect.anything())
})

test("an app that refuses the start tells the agent, and the list stays", async () => {
  openGuide({
    defaultActive: null,
    onActiveChange: (_, details) => {
      details.cancel()
    },
  })
  await shown((view) => view.getByRole("button", { name: "Follow the guide Add a customer" }))
  const refused = await createAgent().act({ steps: [{ ref: "Guides", action: "start", args: ["customer"] }] })
  expect(refused.ok).toBe(false)
  expect(refused.error?.message).toContain("was refused by the app")
  expect(assistant().queryByText("Step 1 of 3")).toBeNull()
})

test("the server renders nothing of it, and its texts are the app's", async () => {
  const guides: Guide[] = [guide]
  expect(renderToString(<PageGuide guides={guides} />)).toBe("")
  openGuide({ labels: { doIt: "Hazlo por mí" } })
  expect(await shown((view) => view.getByRole("button", { name: "Hazlo por mí" }))).toBeTruthy()
})
