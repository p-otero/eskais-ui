import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { afterEach, expect, expectTypeOf, test, vi } from "vitest"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { SecretList, type SecretListText, type SecretStatus, type StoredSecret } from "@/components/ui/secret-list"

import { axeViolations } from "./axe"

const agent = createAgent({ allow: (step) => !step.confirm })

afterEach(cleanup)

const text: SecretListText = {
  configured: "Configured",
  missing: "Missing",
  replace: "Replace",
  set: "Set",
  delete: "Delete",
  deleteTitle: "Delete this secret?",
  deleteConfirm: "Delete secret",
  deleteAgentConfirm: "Deletes the secret",
  emptyTitle: "No secrets yet",
  errorTitle: "Secrets couldn't load",
}

const chooserText: SecretListText<never> = {
  configured: "Found",
  missing: "Not found",
  emptyTitle: "No keys",
  errorTitle: "Keys couldn't load",
  selectAll: "Select all",
}

const rotate = vi.fn()

const secrets: StoredSecret[] = [
  {
    id: "openai",
    name: "OpenAI key",
    description: "Summaries and search",
    configured: true,
    fingerprint: "a1b2",
    status: { label: "Expired", tone: "destructive" },
    meta: [<Badge key="env">production</Badge>, <Badge key="scope">read-only</Badge>],
    actions: (
      <Button size="sm" variant="ghost" aria-label="Rotate OpenAI key" onClick={() => rotate("openai")}>
        Rotate
      </Button>
    ),
  },
  { id: "stripe", name: "Stripe key", configured: true, fingerprint: "9f2c" },
  { id: "github", name: "GitHub token", configured: false, status: { label: "Revoked", tone: "neutral" } },
]

const row = (name: string) => {
  const item = screen.getByText(name).closest('[data-slot="list-item"]')
  if (!(item instanceof HTMLElement)) throw new Error(`No row for ${name}`)
  return item
}

const pillOf = (name: string) => row(name).querySelector('[data-slot="status-pill"]')

const listEntry = () => agent.snapshot().find((entry) => entry.component === "secret-list" && !entry.offPage)

function Secrets() {
  return (
    <SecretList
      aria-label="API keys"
      secrets={secrets}
      onReplace={() => undefined}
      onDelete={() => undefined}
      text={text}
    />
  )
}

test("a secret's own status replaces the configured or missing pill, with its tone", () => {
  render(<Secrets />)
  expect(pillOf("OpenAI key")?.textContent).toBe("Expired")
  expect(pillOf("OpenAI key")?.getAttribute("data-tone")).toBe("destructive")
  expect(pillOf("Stripe key")?.textContent).toBe("Configured")
  expect(pillOf("GitHub token")?.textContent).toBe("Revoked")
  expect(within(row("GitHub token")).queryByText("Missing")).toBeNull()
})

test("the actions still follow configured: an expired key keeps Replace and Delete, a revoked missing one offers Set", () => {
  render(<Secrets />)
  expect(within(row("OpenAI key")).getByRole("button", { name: "Replace OpenAI key" })).toBeTruthy()
  expect(within(row("OpenAI key")).getByRole("button", { name: "Delete OpenAI key" })).toBeTruthy()
  expect(within(row("GitHub token")).getByRole("button", { name: "Set GitHub token" })).toBeTruthy()
  expect(within(row("GitHub token")).queryByRole("button", { name: "Delete GitHub token" })).toBeNull()
})

test("a row shows its description, its chips and its own actions before Replace and Delete", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Secrets />)
  const openai = row("OpenAI key")
  expect(within(openai).getByText("Summaries and search")).toBeTruthy()
  const meta = openai.querySelector('[data-slot="list-item-meta"]')
  expect(meta?.textContent).toBe("productionread-only")
  const names = within(openai)
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label"))
  expect(names).toEqual(["Rotate OpenAI key", "Replace OpenAI key", "Delete OpenAI key"])
  await user.click(within(openai).getByRole("button", { name: "Rotate OpenAI key" }))
  expect(rotate).toHaveBeenCalledWith("openai")
  expect(row("Stripe key").querySelector('[data-slot="list-item-meta"]')).toBeNull()
})

test("agents read each secret's status by name: its own label, or the configured and missing text", () => {
  render(<Secrets />)
  expect(listEntry()?.statuses).toEqual({
    "OpenAI key": "Expired",
    "Stripe key": "Configured",
    "GitHub token": "Revoked",
  })
})

test("agents read a status that changes", () => {
  const { rerender } = render(
    <SecretList aria-label="API keys" secrets={[{ id: "a", name: "A key", configured: true }]} text={chooserText} />,
  )
  expect(listEntry()?.statuses).toEqual({ "A key": "Found" })
  rerender(
    <SecretList
      aria-label="API keys"
      secrets={[{ id: "a", name: "A key", configured: true, status: { label: "Valid", tone: "success" } }]}
      text={chooserText}
    />,
  )
  expect(listEntry()?.statuses).toEqual({ "A key": "Valid" })
})

test("a status text that isn't a string is left out of what agents read, not guessed", () => {
  render(
    <SecretList
      aria-label="API keys"
      secrets={[
        { id: "a", name: "A key", configured: true },
        { id: "b", name: "B key", configured: true, status: { label: "Expired", tone: "warning" } },
      ]}
      text={{ ...chooserText, configured: <strong>Found</strong> }}
    />,
  )
  expect(listEntry()?.statuses).toEqual({ "B key": "Expired" })
})

function Chooser() {
  const [selected, setSelected] = useState<string[]>([])
  return (
    <SecretList
      aria-label="Local keys"
      secrets={[
        { id: "openai", name: "OpenAI key", configured: true, status: { label: "Valid", tone: "success" } },
        { id: "aws", name: "AWS key", configured: true, status: { label: "Expired", tone: "destructive" } },
      ]}
      selectable
      selected={selected}
      onSelectedChange={setSelected}
      text={chooserText}
    />
  )
}

test("a chooser shows each status and still selects; agents read statuses and the selection together", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Chooser />)
  expect(pillOf("AWS key")?.textContent).toBe("Expired")
  expect(screen.queryByRole("button")).toBeNull()
  await user.click(screen.getByRole("checkbox", { name: "OpenAI key" }))
  const result = await agent.act({ steps: [{ ref: "Local keys", action: "select", args: ["AWS key"] }] })
  expect(result.ok, result.error?.message).toBe(true)
  expect(listEntry()?.selected).toEqual(["OpenAI key", "AWS key"])
  expect(listEntry()?.statuses).toEqual({ "OpenAI key": "Valid", "AWS key": "Expired" })
})

test("a row's actions reach agents by name, and nothing they read holds more than the name, status and fingerprint", async () => {
  render(<Secrets />)
  const snapshot = agent.snapshot().filter((entry) => !entry.offPage)
  const button = snapshot.find((entry) => entry.label === "Rotate OpenAI key")
  expect(button?.actions).toContain("press")
  const result = await agent.act({ steps: [{ ref: "Rotate OpenAI key", action: "press" }] })
  expect(result.ok, result.error?.message).toBe(true)
  expect(rotate).toHaveBeenLastCalledWith("openai")
  const list = snapshot.find((entry) => entry.component === "secret-list")
  expect(Object.keys(list ?? {}).toSorted()).toEqual(
    ["actions", "component", "items", "label", "ref", "selected", "selectedIds", "statuses"].toSorted(),
  )
  expectTypeOf<StoredSecret>().not.toHaveProperty("value")
  expectTypeOf<SecretStatus>().toEqualTypeOf<{ label: string; tone: SecretStatus["tone"] }>()
})

test("has no axe violations with statuses, chips and row actions", async () => {
  const { container } = render(<Secrets />)
  expect(await axeViolations(container)).toEqual([])
})
