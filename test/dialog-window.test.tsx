import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { afterEach, expect, test, vi } from "vitest"
import { z } from "zod"

import { CommandDialog, CommandDialogContent } from "@/components/ui/command-dialog"
import { Command, CommandInput, CommandList } from "@/components/ui/command"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  type DialogContentProps,
} from "@/components/ui/dialog"
import { FormDialog } from "@/components/ui/form-dialog"
import { FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"

const agent = createAgent()

afterEach(() => {
  vi.unstubAllGlobals()
})

function Report(
  props: Partial<DialogContentProps> & {
    onOpenChange?: (open: boolean) => void
  },
) {
  const { onOpenChange, ...content } = props
  return (
    <Dialog defaultOpen onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent size="lg" {...content}>
        <DialogHeader>
          <DialogTitle>Weekly report</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <p>Seven tasks done.</p>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

test("a dialog has a close button and a maximize button at its top end", async () => {
  const user = userEvent.setup({ delay: null })
  const onOpenChange = vi.fn()
  render(<Report onOpenChange={onOpenChange} />)
  const dialog = await screen.findByRole("dialog", { name: "Weekly report" })
  expect(dialog.getAttribute("data-dialog-controls")).toBe("2")
  const maximize = within(dialog).getByRole("button", { name: "Maximize" })
  expect(maximize.closest('[data-slot="dialog-controls"]')).not.toBeNull()

  await user.click(maximize)
  expect(dialog.hasAttribute("data-maximized")).toBe(true)
  const restore = within(dialog).getByRole("button", { name: "Restore" })
  expect(restore).toBe(maximize)
  expect(document.activeElement).toBe(restore)
  await user.click(restore)
  expect(dialog.hasAttribute("data-maximized")).toBe(false)

  await user.click(within(dialog).getByRole("button", { name: "Close" }))
  expect(onOpenChange).toHaveBeenCalledWith(false, expect.objectContaining({ reason: "close-press" }))
})

test("closeButton={false} and maximizable={false} leave the top end empty", async () => {
  render(<Report closeButton={false} maximizable={false} />)
  const dialog = await screen.findByRole("dialog", { name: "Weekly report" })
  expect(dialog.hasAttribute("data-dialog-controls")).toBe(false)
  expect(within(dialog).queryByRole("button")).toBeNull()
})

test("the maximized state can be controlled and the names overridden", async () => {
  const user = userEvent.setup({ delay: null })
  const onMaximizedChange = vi.fn()
  function Controlled() {
    const [maximized, setMaximized] = useState(true)
    return (
      <Report
        maximized={maximized}
        onMaximizedChange={(next) => {
          onMaximizedChange(next)
          setMaximized(next)
        }}
        labels={{
          close: "Schließen",
          maximize: "Maximieren",
          restore: "Wiederherstellen",
        }}
      />
    )
  }
  render(<Controlled />)
  const dialog = await screen.findByRole("dialog", { name: "Weekly report" })
  expect(dialog.hasAttribute("data-maximized")).toBe(true)
  await user.click(within(dialog).getByRole("button", { name: "Wiederherstellen" }))
  expect(onMaximizedChange).toHaveBeenCalledWith(false)
  expect(dialog.hasAttribute("data-maximized")).toBe(false)
  expect(within(dialog).getByRole("button", { name: "Schließen" })).toBeTruthy()
})

test("an agent maximizes and restores the dialog by the group's name", async () => {
  render(<Report />)
  const dialog = await screen.findByRole("dialog", { name: "Weekly report" })
  const entry = agent.snapshot().find((item) => item.label === "Dialog size")
  expect(entry?.actions).toEqual(expect.arrayContaining(["maximize", "restore"]))
  const maximized = await agent.act({
    steps: [{ ref: "Dialog size", action: "maximize" }],
  })
  expect(maximized.ok, maximized.error?.message).toBe(true)
  await waitFor(() => expect(dialog.hasAttribute("data-maximized")).toBe(true))
  const restored = await agent.act({
    steps: [{ ref: "Dialog size", action: "restore" }],
  })
  expect(restored.ok, restored.error?.message).toBe(true)
  await waitFor(() => expect(dialog.hasAttribute("data-maximized")).toBe(false))
})

test("on a narrow screen an agent's maximize fails with why", async () => {
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: query.includes("47.5rem"),
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  )
  render(<Report />)
  const dialog = await screen.findByRole("dialog", { name: "Weekly report" })
  const result = await agent.act({
    steps: [{ ref: "Dialog size", action: "maximize" }],
  })
  expect(result.ok).toBe(false)
  expect(result.error?.message).toContain("isn't available while the dialog fills the screen")
  expect(dialog.hasAttribute("data-maximized")).toBe(false)
})

test("an alert dialog keeps only its answers: no close or maximize button", async () => {
  render(
    <ConfirmDialog defaultOpen title="Delete Apollo?" labels={{ confirm: "Delete forever" }} onConfirm={() => {}} />,
  )
  const dialog = await screen.findByRole("alertdialog", {
    name: "Delete Apollo?",
  })
  expect(within(dialog).queryByRole("button", { name: "Close" })).toBeNull()
  expect(within(dialog).queryByRole("button", { name: "Maximize" })).toBeNull()
})

test("a command dialog closes from its X but doesn't maximize", async () => {
  render(
    <CommandDialog defaultOpen>
      <CommandDialogContent title="Palette">
        <Command>
          <CommandInput aria-label="Find a command" />
          <CommandList />
        </Command>
      </CommandDialogContent>
    </CommandDialog>,
  )
  const dialog = await screen.findByRole("dialog", { name: "Palette" })
  expect(within(dialog).getByRole("button", { name: "Close" })).toBeTruthy()
  expect(within(dialog).queryByRole("button", { name: "Maximize" })).toBeNull()
})

test("a dirty FormDialog asks before its X closes it", async () => {
  const user = userEvent.setup({ delay: null })
  const onOpenChange = vi.fn()
  render(
    <FormDialog
      defaultOpen
      title="Rename"
      labels={{ submit: "Save", cancel: "Cancel" }}
      confirmDiscard="Discard your changes?"
      schema={z.object({ name: z.string() })}
      defaultValues={{ name: "Apollo" }}
      onSubmit={() => {}}
      onOpenChange={onOpenChange}
    >
      <FormField name="name" label="Name">
        <Input />
      </FormField>
    </FormDialog>,
  )
  const dialog = await screen.findByRole("dialog", { name: "Rename" })
  await user.type(within(dialog).getByRole("textbox", { name: "Name" }), " 2")
  await user.click(within(dialog).getByRole("button", { name: "Close" }))
  expect(await screen.findByRole("alertdialog", { name: "Discard your changes?" })).toBeTruthy()
  expect(onOpenChange).not.toHaveBeenCalled()
  await act(async () => {})
})
