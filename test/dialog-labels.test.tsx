import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, expect, test, vi } from "vitest"
import { z } from "zod"

import { AccountMenu } from "@/components/ui/account-menu"
import { Command, CommandInput, CommandList } from "@/components/ui/command"
import { CommandDialog, CommandDialogContent } from "@/components/ui/command-dialog"
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogHeader,
  DialogLabelsProvider,
  DialogTitle,
  type DialogContentProps,
  type DialogLabels,
} from "@/components/ui/dialog"
import { DocumentQuickOpen, DocumentWorkspace, type DocumentQuickOpenProps } from "@/components/ui/document-workspace"
import { FormDialog } from "@/components/ui/form-dialog"
import { Shell, type ShellProps, type ShellRoute } from "@/components/ui/shell"
import { ShortcutsDialog } from "@/components/ui/shortcuts-dialog"
import { Sidebar, SidebarGroup, SidebarItem } from "@/components/ui/sidebar"

import { settle } from "./overlay-helpers"

const agent = createAgent()

const spanish: DialogLabels = {
  close: "Cerrar",
  maximize: "Maximizar",
  restore: "Restaurar",
  window: "Tamaño del diálogo",
}

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

function Report(props: Partial<DialogContentProps>) {
  return (
    <Dialog defaultOpen>
      <DialogBackdrop />
      <DialogContent {...props}>
        <DialogHeader>
          <DialogTitle>Informe</DialogTitle>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  )
}

const buttonNames = (dialog: HTMLElement) =>
  within(dialog)
    .queryAllByRole("button")
    .map((button) => button.getAttribute("aria-label"))

test("a DialogLabelsProvider names every dialog's close and maximize buttons", async () => {
  const user = userEvent.setup({ delay: null })
  render(
    <DialogLabelsProvider labels={spanish}>
      <Report />
    </DialogLabelsProvider>,
  )
  const dialog = await screen.findByRole("dialog", { name: "Informe" })
  expect(buttonNames(dialog)).toEqual(["Maximizar", "Cerrar"])
  expect(within(dialog).getByRole("group", { name: "Tamaño del diálogo" })).toBeTruthy()
  await user.click(within(dialog).getByRole("button", { name: "Maximizar" }))
  expect(within(dialog).getByRole("button", { name: "Restaurar" })).toBeTruthy()
})

test("a dialog's own labels win over the provider's, and an inner provider changes only what it gives", async () => {
  render(
    <DialogLabelsProvider labels={spanish}>
      <DialogLabelsProvider labels={{ maximize: "Ampliar" }}>
        <Report labels={{ close: "Salir" }} />
      </DialogLabelsProvider>
    </DialogLabelsProvider>,
  )
  const dialog = await screen.findByRole("dialog", { name: "Informe" })
  expect(buttonNames(dialog)).toEqual(["Ampliar", "Salir"])
  expect(within(dialog).getByRole("group", { name: "Tamaño del diálogo" })).toBeTruthy()
})

test("an agent maximizes a dialog by the provider's group name", async () => {
  render(
    <DialogLabelsProvider labels={spanish}>
      <Report />
    </DialogLabelsProvider>,
  )
  const dialog = await screen.findByRole("dialog", { name: "Informe" })
  const entry = agent.snapshot().find((item) => item.label === "Tamaño del diálogo")
  expect(entry?.actions).toEqual(expect.arrayContaining(["maximize", "restore"]))
  const result = await agent.act({ steps: [{ ref: "Tamaño del diálogo", action: "maximize" }] })
  expect(result.ok, result.error?.message).toBe(true)
  await waitFor(() => expect(dialog.hasAttribute("data-maximized")).toBe(true))
})

test("dialogs built on Dialog follow the provider, and their dialogLabels win", async () => {
  render(
    <DialogLabelsProvider labels={spanish}>
      <FormDialog
        defaultOpen
        title="Nuevo proyecto"
        labels={{ submit: "Crear", cancel: "Cancelar" }}
        schema={z.object({ name: z.string() })}
        defaultValues={{ name: "" }}
        onSubmit={() => {}}
        dialogLabels={{ close: "X" }}
      >
        <p>Campos</p>
      </FormDialog>
      <ShortcutsDialog defaultOpen shortcut={null} labels={{ title: "Atajos" }} maximizable={false} />
    </DialogLabelsProvider>,
  )
  const form = await screen.findByRole("dialog", { name: "Nuevo proyecto" })
  expect(within(form).getByRole("button", { name: "Maximizar" })).toBeTruthy()
  expect(within(form).getByRole("button", { name: "X" })).toBeTruthy()
  const shortcuts = await screen.findByRole("dialog", { name: "Atajos" })
  expect(buttonNames(shortcuts)).toEqual(["Cerrar"])
})

test("a command dialog follows the provider and can opt in to maximize", async () => {
  render(
    <DialogLabelsProvider labels={spanish}>
      <CommandDialog defaultOpen>
        <CommandDialogContent title="Paleta" maximizable>
          <Command>
            <CommandInput aria-label="Buscar" />
            <CommandList />
          </Command>
        </CommandDialogContent>
      </CommandDialog>
    </DialogLabelsProvider>,
  )
  const dialog = await screen.findByRole("dialog", { name: "Paleta" })
  expect(buttonNames(dialog)).toEqual(["Maximizar", "Cerrar"])
})

const routes: ShellRoute[] = [
  { id: "inbox", label: "Inbox", href: "/inbox", group: "work" },
  { id: "tasks", label: "Tasks", href: "/tasks", group: "work" },
]

async function openPalette(props: Partial<ShellProps>, wrap: (node: ReactNode) => ReactNode = (node) => node) {
  const user = userEvent.setup({ delay: null })
  render(
    wrap(
      <Shell routes={routes} currentHref="/tasks" labels={{ palette: "Paleta" }} {...props}>
        <h1>Tasks</h1>
      </Shell>,
    ),
  )
  await settle()
  await user.keyboard("{Control>}k{/Control}")
  await settle()
  return screen.getByRole("dialog", { name: "Paleta" })
}

test("the Shell's palette follows the provider", async () => {
  const dialog = await openPalette({}, (node) => <DialogLabelsProvider labels={spanish}>{node}</DialogLabelsProvider>)
  expect(buttonNames(dialog)).toEqual(["Cerrar"])
})

test("the Shell's palette hides its close button", async () => {
  const hidden = await openPalette({ searchCloseButton: false })
  expect(hidden.hasAttribute("data-dialog-controls")).toBe(false)
  expect(buttonNames(hidden)).toEqual([])
})

test("the Shell's palette relabels its buttons over the provider", async () => {
  const dialog = await openPalette(
    { searchMaximizable: true, searchDialogLabels: { close: "Cerrar la paleta", maximize: "Ampliar la paleta" } },
    (node) => <DialogLabelsProvider labels={spanish}>{node}</DialogLabelsProvider>,
  )
  expect(buttonNames(dialog)).toEqual(["Ampliar la paleta", "Cerrar la paleta"])
})

function Workspace(props: Pick<DocumentQuickOpenProps<never>, "closeButton" | "maximizable" | "dialogLabels">) {
  return (
    <DocumentWorkspace
      narrow={-1}
      document={<textarea aria-label="Nota" />}
      quickOpen={<DocumentQuickOpen items={[{ value: "plan", label: "Plan" }]} onOpen={() => {}} {...props} />}
    />
  )
}

async function openQuickOpen() {
  fireEvent.click(screen.getByRole("button", { name: "Quick open" }))
  return screen.findByRole("dialog", { name: "Quick open" })
}

test("DocumentQuickOpen follows the provider, and hides or relabels its buttons", async () => {
  const { unmount } = render(
    <DialogLabelsProvider labels={spanish}>
      <Workspace />
    </DialogLabelsProvider>,
  )
  expect(buttonNames(await openQuickOpen())).toEqual(["Cerrar"])
  unmount()

  const hidden = render(<Workspace closeButton={false} />)
  expect(buttonNames(await openQuickOpen())).toEqual([])
  hidden.unmount()

  render(
    <DialogLabelsProvider labels={spanish}>
      <Workspace maximizable dialogLabels={{ close: "Cerrar la búsqueda" }} />
    </DialogLabelsProvider>,
  )
  expect(buttonNames(await openQuickOpen())).toEqual(["Maximizar", "Cerrar la búsqueda"])
})

test("in the rail the sidebar footer keeps only what is marked for it, like the account menu's avatar", async () => {
  render(
    <Sidebar
      label="Main"
      defaultCollapsed
      footer={
        <>
          <div data-testid="plan">Plan Pro</div>
          <AccountMenu
            placement="sidebar"
            user={{ name: "Ana Ruiz" }}
            labels={{ signOut: "Salir" }}
            onSignOut={() => {}}
          />
        </>
      }
    >
      <SidebarGroup label="Workspace">
        <SidebarItem href="#/" icon={<span aria-hidden="true">·</span>}>
          Overview
        </SidebarItem>
      </SidebarGroup>
    </Sidebar>,
  )
  await settle()
  const footer = document.querySelector<HTMLElement>('[data-slot="sidebar-footer"]')!
  expect(footer.closest("[data-collapsed]")).not.toBeNull()
  const kept = ":not([data-sidebar-rail], [data-sidebar-rail] *, :has([data-sidebar-rail]))"
  expect(footer.className).toContain(
    "[&:not([data-sidebar-rail],[data-sidebar-rail]_*,:has([data-sidebar-rail]))]:hidden",
  )
  const avatar = within(footer).getByRole("button", { name: /Ana Ruiz/ })
  expect(avatar.hasAttribute("data-sidebar-rail")).toBe(true)
  expect(screen.getByTestId("plan").matches(kept)).toBe(true)
  expect(avatar.matches(kept)).toBe(false)
  for (const inside of avatar.querySelectorAll("*")) expect(inside.matches(kept)).toBe(false)
})
