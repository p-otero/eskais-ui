import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, describe, expect, test, vi } from "vitest"

import { Button } from "@/components/ui/button"

import { hoverPastDelay } from "./hover-tooltip"

afterEach(cleanup)

const described = (button: HTMLElement) =>
  (button.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => {
      const node = document.getElementById(id)?.cloneNode(true)
      if (!(node instanceof HTMLElement)) return ""
      for (const hidden of node.querySelectorAll("[aria-hidden]")) hidden.remove()
      return node.textContent
    })
    .join(" ")

describe("a disabled Button that says why it's off", () => {
  test.each([
    [
      "its title",
      <Button key="title" disabled title="Paid invoices are locked.">
        Pay
      </Button>,
    ],
    [
      "a text tooltip",
      <Button key="tooltip" disabled tooltip="Paid invoices are locked.">
        Pay
      </Button>,
    ],
  ])("from %s: stays focusable, describes the reason and shows it on hover", async (_from, element) => {
    render(element)
    const button = screen.getByRole("button", { name: "Pay" })
    expect(button.getAttribute("aria-disabled")).toBe("true")
    expect(button.hasAttribute("title")).toBe(false)
    expect(described(button)).toBe("Paid invoices are locked.")
    await hoverPastDelay(userEvent.setup(), button)
    expect((await screen.findByRole("tooltip")).textContent).toBe("Paid invoices are locked.")
  })

  test("an icon button keeps its name and shows the name with the reason", async () => {
    render(
      <Button size="icon" aria-label="Delete" disabled title="Locked.">
        x
      </Button>,
    )
    const button = screen.getByRole("button", { name: "Delete" })
    expect(described(button)).toBe("Locked.")
    await hoverPastDelay(userEvent.setup(), button)
    expect((await screen.findByRole("tooltip")).textContent).toBe("DeleteLocked.")
  })

  test("one described by something of its own keeps that description and still shows the reason", async () => {
    render(
      <>
        <span id="hint" hidden>
          Paid invoices are locked.
        </span>
        <Button aria-describedby="hint" disabled title="Paid invoices are locked.">
          Pay
        </Button>
      </>,
    )
    const button = screen.getByRole("button", { name: "Pay" })
    expect(button.getAttribute("aria-describedby")?.split(" ")[0]).toBe("hint")
    await hoverPastDelay(userEvent.setup(), button)
    expect((await screen.findByRole("tooltip")).textContent).toBe("Paid invoices are locked.")
  })

  test("a press shows the reason, as a tap does on a touch screen, and a second one hides it", async () => {
    render(
      <Button key="title" disabled title="Paid invoices are locked.">
        Pay
      </Button>,
    )
    const user = userEvent.setup()
    const button = screen.getByRole("button", { name: "Pay" })
    await user.pointer({ keys: "[TouchA]", target: button })
    expect((await screen.findByRole("tooltip")).textContent).toBe("Paid invoices are locked.")
    await user.pointer({ keys: "[TouchA]", target: button })
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull())
  })

  test("an enabled button keeps its title as it is", () => {
    render(<Button title="Native">Save</Button>)
    expect(screen.getByRole("button", { name: "Save" }).getAttribute("title")).toBe("Native")
  })

  test("an agent reads the reason as the button's description, and its press fails without pressing", async () => {
    const pressed = vi.fn()
    render(
      <Button disabled tooltip="Fill the name first." onClick={pressed}>
        Pay
      </Button>,
    )
    const agent = createAgent()
    const entry = agent.snapshot().find((each) => each.label === "Pay")
    expect(entry).toMatchObject({ disabled: true, text: ["Fill the name first."] })
    const step = await act(() => agent.act({ steps: [{ ref: "Pay", action: "press" }] }))
    expect(step.ok).toBe(false)
    expect(pressed).not.toHaveBeenCalled()
  })

  test("a mouse click after hovering keeps the reason open", async () => {
    render(
      <Button disabled title="Locked.">
        Pay
      </Button>,
    )
    const user = userEvent.setup()
    const button = screen.getByRole("button", { name: "Pay" })
    await hoverPastDelay(user, button)
    expect((await screen.findByRole("tooltip")).textContent).toBe("Locked.")
    await user.click(button)
    expect(screen.getByRole("tooltip").textContent).toBe("Locked.")
  })

  test("Enter in a field neither submits the form through a disabled submit nor shows its reason", async () => {
    const submitted = vi.fn((event: SubmitEvent) => {
      event.preventDefault()
    })
    render(
      <form
        onSubmit={(event) => {
          submitted(event.nativeEvent as SubmitEvent)
        }}
      >
        <input aria-label="Name" />
        <Button type="submit" disabled tooltip="Fill the name first.">
          Save
        </Button>
      </form>,
    )
    const submit = screen.getByRole("button", { name: "Save" })
    fireEvent.click(submit, { detail: 0 })
    await userEvent.setup().type(screen.getByRole("textbox", { name: "Name" }), "{Enter}")
    expect(submitted).not.toHaveBeenCalled()
    expect(screen.queryByRole("tooltip")).toBeNull()
  })

  test("a reason joins the button's own description, the caller's first", () => {
    render(
      <>
        <span id="terms">Charges the card on file.</span>
        <Button aria-describedby="terms" disabled tooltip="Fill the name first.">
          Pay
        </Button>
      </>,
    )
    const ids = (screen.getByRole("button", { name: "Pay" }).getAttribute("aria-describedby") ?? "").split(" ")
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual([
      "Charges the card on file.",
      "Fill the name first.",
    ])
  })

  test("a button with a reason that's loading still says it's busy and shows its spinner", () => {
    render(
      <Button disabled loading tooltip="Saving the last change.">
        Save
      </Button>,
    )
    const button = screen.getByRole("button", { name: "Save" })
    expect(button.getAttribute("aria-busy")).toBe("true")
    expect(button.hasAttribute("data-pending")).toBe(true)
    expect(button.querySelector(':scope > [data-slot="spinner"]')).not.toBeNull()
  })
})
