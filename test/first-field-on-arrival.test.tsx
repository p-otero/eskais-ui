import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { StrictMode } from "react"
import { expect, test } from "vitest"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useFirstFieldOnArrival } from "@/components/ui/use-first-field-on-arrival"

function Fields({ waiting }: { waiting: boolean }) {
  const standIn = useFirstFieldOnArrival(waiting)
  if (waiting) return <div key="pending" ref={standIn} />
  return (
    <div>
      <Input aria-label="Name" defaultValue="Core" />
    </div>
  )
}

function Rename({ waiting }: { waiting: boolean }) {
  return (
    <StrictMode>
      <Dialog defaultOpen>
        <DialogContent>
          <DialogTitle>Rename team</DialogTitle>
          <Fields waiting={waiting} />
          <Button>Cancel</Button>
          <Button>Rename</Button>
        </DialogContent>
      </Dialog>
    </StrictMode>
  )
}

const button = (name: string) => screen.getByRole("button", { name })

async function openWaiting() {
  const view = render(<Rename waiting />)
  await waitFor(() => expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true))
  return view
}

test("a dialog that opened before its fields focuses the first one as they arrive, its text selected", async () => {
  const view = await openWaiting()
  view.rerender(<Rename waiting={false} />)
  const name = screen.getByRole<HTMLInputElement>("textbox", { name: "Name" })
  expect(document.activeElement).toBe(name)
  expect([name.selectionStart, name.selectionEnd]).toEqual([0, 4])
})

test("the focus stays where a person moved it while the fields loaded", async () => {
  const view = await openWaiting()
  button("Cancel").focus()
  await userEvent.tab()
  expect(document.activeElement).toBe(button("Rename"))
  view.rerender(<Rename waiting={false} />)
  expect(document.activeElement).toBe(button("Rename"))
})

test("the focus stays on the dialog itself, where a touch leaves it", async () => {
  const view = await openWaiting()
  const dialog = screen.getByRole("dialog")
  dialog.tabIndex = -1
  dialog.focus()
  view.rerender(<Rename waiting={false} />)
  expect(document.activeElement).toBe(dialog)
})

test("fields that load in a dialog already in use leave the focus alone", async () => {
  const view = render(<Rename waiting={false} />)
  await waitFor(() => expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true))
  button("Rename").focus()
  view.rerender(<Rename waiting />)
  view.rerender(<Rename waiting={false} />)
  expect(document.activeElement).toBe(button("Rename"))
})
