import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { useState } from "react"
import { renderToString } from "react-dom/server"
import { beforeAll, expect, test, vi } from "vitest"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { InlineEdit } from "@/components/ui/inline-edit"
import { Input } from "@/components/ui/input"
import { PageCopilot, type PageCopilotProps } from "@/components/ui/page-copilot"
import { Switch } from "@/components/ui/switch"
import type { CopilotAnswer, CopilotRequest, CopilotStep } from "@/lib/copilot-answer"

vi.setConfig({ testTimeout: 30_000 })

// Workaround: a run waits on timers and on React at once, which never ends inside "act".
beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = false
})

type ShopProps = { onErase?: () => void; refusesName?: boolean; withCity?: boolean; withText?: boolean }

function Shop({ onErase, refusesName = false, withCity = true, withText = false }: ShopProps) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState("")
  const [text, setText] = useState("")
  return (
    <>
      <Input
        aria-label="Name"
        defaultValue="Ana"
        onValueChange={(_, details) => {
          if (refusesName) details.cancel()
        }}
      />
      {withCity ? <Input aria-label="City" defaultValue="Lugo" /> : null}
      {withText ? <Input aria-label="Text" defaultValue="Draft" /> : null}
      <Switch aria-label="Alerts" />
      <Button
        onClick={() => {
          setOpen(true)
        }}
      >
        New note
      </Button>
      <Button variant="destructive" data-agent-confirm="Erases the shop" onClick={onErase}>
        Erase
      </Button>
      <p>Saved note: {note}</p>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Note</DialogTitle>
          <Input aria-label="Text" value={text} onValueChange={setText} />
          <Button
            onClick={() => {
              setNote(text)
              setOpen(false)
            }}
          >
            Keep
          </Button>
        </DialogContent>
      </Dialog>
    </>
  )
}

const slow = { timeout: 8000 }

function model(steps: CopilotStep[], rest: Omit<CopilotAnswer, "steps"> = {}) {
  return vi.fn((_: CopilotRequest): CopilotAnswer => ({ steps, ...rest }))
}

function ask(request = "anything") {
  fireEvent.input(screen.getByLabelText("What do you want to change?"), { target: { value: request } })
  fireEvent.click(screen.getByRole("button", { name: "Propose" }))
}

async function propose(steps: CopilotStep[], shop: ShopProps = {}, props: Partial<PageCopilotProps> = {}) {
  const fake = model(steps)
  const given = props.propose ?? fake
  const page = (next: ShopProps) => (
    <>
      <Shop {...next} />
      <PageCopilot {...props} propose={given} />
    </>
  )
  const view = render(page(shop))
  ask()
  await screen.findByRole("region", { name: "Copilot plan" }, slow)
  return {
    propose: fake,
    rerender: (next: ShopProps) => {
      view.rerender(page(next))
    },
  }
}

function field(label: string) {
  return screen.getByLabelText<HTMLInputElement>(label)
}

function type(label: string, value: string) {
  fireEvent.input(field(label), { target: { value } })
}

async function apply() {
  const button = await screen.findByRole("button", { name: /^Apply \d+ steps?$/ }, slow)
  await waitFor(() => {
    expect(button).toHaveProperty("disabled", false)
  }, slow)
  fireEvent.click(button)
}

async function titled(title: string | RegExp) {
  await waitFor(() => {
    const panel = screen.getByRole("region", { name: "Copilot plan" })
    expect(within(panel).getByRole("heading", { level: 2 }).textContent).toMatch(title)
  }, slow)
}

function press(name: string | RegExp) {
  fireEvent.click(screen.getAllByRole("button", { name })[0]!)
}

test("nothing is drawn on the server", () => {
  expect(renderToString(<PageCopilot propose={model([])} />)).toBe("")
})

test("the model gets the request and the page as read through the agent bridge, and nothing secret", async () => {
  const { propose: called } = await propose([{ control: "Name", value: "Eva" }])
  const [{ request, page, signal }] = called.mock.calls[0]!
  expect(request).toBe("anything")
  expect(signal.aborted).toBe(false)
  expect(page.controls.map(({ control }) => control)).toEqual(expect.arrayContaining(["Name", "City", "Alerts"]))
  expect(page.controls.find(({ control }) => control === "Alerts")).toMatchObject({ takes: "onOff", value: false })
  expect(page.presses.find(({ control }) => control === "Erase")?.confirm).toBe("Erases the shop")
  expect(page.controls.some(({ control }) => control === "What do you want to change?")).toBe(false)
})

test("nothing changes until it's applied, and each control says its proposal to a screen reader", async () => {
  await propose([
    { control: "Name", value: "Eva" },
    { control: "Alerts", value: true },
  ])
  await titled("2 steps proposed")
  expect(field("Name").value).toBe("Ana")
  await waitFor(() => {
    expect(field("Name").getAttribute("aria-description")).toContain("Eva")
  }, slow)
  await apply()
  await titled("All done")
  expect(field("Name").value).toBe("Eva")
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true")
  expect(field("Name").hasAttribute("aria-description")).toBe(false)
})

test("a step the page can't take shows why and never runs", async () => {
  await propose([
    { control: "Postcode", value: "27001" },
    { control: "Alerts", value: "maybe" },
    { control: "New note", value: "x" },
    { control: "Name", value: "Eva" },
  ])
  await screen.findByText("There's no such control on this screen. It won't run.", {}, slow)
  expect(screen.getByText("It takes on or off. It won't run.")).toBeTruthy()
  expect(screen.getByText("That control can't do this. It won't run.")).toBeTruthy()
  await titled("1 step proposed")
  await apply()
  await titled("All done")
  expect(field("Name").value).toBe("Eva")
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false")
})

test("a proposal can be dropped and another corrected", async () => {
  await propose([
    { control: "Name", value: "Eva" },
    { control: "City", value: "Vigo" },
  ])
  press(/^Remove City/)
  press(/^Correct Name/)
  type("Value of Name → Eva", "Iria")
  await apply()
  await titled("All done")
  expect(field("Name").value).toBe("Iria")
  expect(field("City").value).toBe("Lugo")
})

test("a value the person changed after the plan is theirs, unless they ask for the proposal again", async () => {
  await propose([
    { control: "Name", value: "Eva" },
    { control: "City", value: "Vigo" },
  ])
  type("Name", "Uxía")
  type("City", "Ourense")
  await titled(/^0 steps/)
  press("Propose it anyway")
  await titled(/^1 step/)
  await apply()
  await titled("All done")
  expect(field("Name").value).toBe("Eva")
  expect(field("City").value).toBe("Ourense")
})

test("what the app refuses stops with why, and the rest goes on", async () => {
  await propose(
    [
      { control: "Name", value: "Eva" },
      { control: "Alerts", value: true },
    ],
    { refusesName: true },
  )
  await apply()
  const question = await screen.findByRole("group", { name: "I stopped here" }, slow)
  expect(question.textContent).toContain("The app didn't take it")
  fireEvent.click(within(question).getByRole("button", { name: "Skip this step" }))
  await titled("1 of 2 steps done")
  expect(field("Name").value).toBe("Ana")
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true")
})

test("a step in a dialog that opens later never goes to a field of the same name outside it", async () => {
  await propose(
    [{ control: "New note" }, { control: "Text", in: "Note", value: "Hi" }, { control: "Keep", in: "Note" }],
    { withText: true },
  )
  await titled("3 steps proposed")
  expect(screen.getAllByText(/Once “New note” opens/)).toHaveLength(1)
  expect(field("Text").getAttribute("aria-description")).toBeNull()
  await apply()
  await titled("All done")
  expect(screen.getByText("Saved note: Hi")).toBeTruthy()
  expect(field("Text").value).toBe("Draft")
})

test("steps behind a dialog wait for it, go with the step that opens it, and run", async () => {
  await propose([
    { control: "New note" },
    { control: "Text", in: "Note", value: "Hi" },
    { control: "Keep", in: "Note" },
  ])
  expect((await screen.findByText(/Once “New note” opens/, {}, slow)).textContent).toContain("can't see")
  press(/^Remove Press New note/)
  await titled(/^0 steps/)
  press(/^Restore Text/)
  await titled(/^2 steps/)
  press(/^Restore Press Keep/)
  await apply()
  await titled("All done")
  expect(screen.getByText("Saved note: Hi")).toBeTruthy()
  press("Undo mine")
  await screen.findByText("Can't be undone.", {}, slow)
})

test("a step the app wants a person for asks on its own", async () => {
  const erase = vi.fn()
  await propose([{ control: "Name", value: "Eva" }, { control: "Erase" }], { onErase: erase })
  await apply()
  const question = await screen.findByRole("group", { name: "This one is for you to decide" }, slow)
  expect(question.textContent).toContain("Erases the shop")
  expect(erase).not.toHaveBeenCalled()
  fireEvent.click(within(question).getByRole("button", { name: "No, skip it" }))
  await titled("1 of 2 steps done")
  expect(erase).not.toHaveBeenCalled()
})

test("undo takes back only what it did: a later edit by the person stays", async () => {
  await propose([
    { control: "Name", value: "Eva" },
    { control: "City", value: "Vigo" },
  ])
  await apply()
  await titled("All done")
  type("Name", "Uxía")
  press("Undo mine")
  await titled("1 change put back")
  expect(field("Name").value).toBe("Uxía")
  expect(field("City").value).toBe("Lugo")
  expect(screen.getByText("Changed later to Uxía, left as it is.")).toBeTruthy()
})

test("a finished run is saved as a process with the steps that ran", async () => {
  const onSave = vi.fn()
  await propose(
    [
      { control: "Name", value: "Eva" },
      { control: "Postcode", value: "1" },
    ],
    {},
    { onSave },
  )
  await apply()
  await titled("All done")
  press("Save as process")
  await screen.findByRole("button", { name: "Saved" }, slow)
  const [{ name, steps }] = onSave.mock.calls[0]!
  expect(name).toBe("anything")
  expect(steps.map(({ target }: { target: { label: string } }) => target.label)).toEqual(["Name"])
})

function Price() {
  const [price, setPrice] = useState("1250.5")
  return (
    <InlineEdit label="Price" value={price} onValueChange={setPrice}>
      {`€${Number(price).toLocaleString("en", { minimumFractionDigits: 2 })}`}
    </InlineEdit>
  )
}

test("a new number reads as its control shows the one it holds", async () => {
  render(
    <>
      <Price />
      <PageCopilot propose={model([{ control: "Price", value: 1399 }])} />
    </>,
  )
  ask()
  const plan = await screen.findByRole("region", { name: "Copilot plan" }, slow)
  expect(
    within(plan)
      .getByRole("button", { name: /^Remove / })
      .getAttribute("aria-label"),
  ).toBe("Remove Price → €1,399.00")
})
