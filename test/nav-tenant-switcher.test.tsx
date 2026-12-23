import { defineTenant, TenantLocation } from "@eskais/app-sdk/settings"
import { memoryRouter } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { useTenantInvitations } from "@eskais/app-sdk/settings/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, describe, expect, test, vi } from "vitest"

import { InvitationPanel, type InvitationPanelText } from "@/components/ui/invitation-panel"
import { NavTenantSwitcher, TenantSwitcherPlacement } from "@/components/ui/nav-tenant-switcher"
import { parseActionRefusal } from "@/lib/action-refusal"

import { axeViolations } from "./axe"

const agent = createAgent()

afterEach(cleanup)

function setup(options: { create?: boolean } = {}) {
  const known = [
    { id: "acme", name: "Acme", role: "Owner" },
    { id: "globex", name: "Globex" },
    { id: "initech", name: "Initech" },
  ]
  const change = vi.fn(() => Promise.resolve())
  const made = vi.fn((input: { name: string }) => {
    const created = { id: input.name.toLowerCase(), name: input.name }
    known.push(created)
    return Promise.resolve(created)
  })
  const tenant = defineTenant({
    location: { kind: TenantLocation.path },
    list: () => Promise.resolve([...known]),
    switch: change,
    canSwitch: (target) => (target.id === "initech" ? { allowed: false, reason: "Initech is suspended." } : true),
    ...(options.create ? { create: made } : {}),
  })
  const router = memoryRouter("/t/acme/orders")
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return { tenant, router, client, change, made }
}

describe("NavTenantSwitcher", () => {
  test("names the active tenant, lists the others and switches to the one chosen", async () => {
    const user = userEvent.setup({ delay: null })
    const { tenant, router, client, change } = setup()
    const { container } = render(
      <DataLayer client={client} user={{ id: "u1" }} tenant="acme" router={router}>
        <NavTenantSwitcher tenant={tenant} />
      </DataLayer>,
    )
    const trigger = await screen.findByRole("button", { name: "Workspace: Acme" })
    expect(trigger.textContent).toContain("Acme")
    expect(await axeViolations(container)).toEqual([])
    await user.click(trigger)
    const acme = await screen.findByRole("menuitemradio", { name: /^Acme/u })
    expect(acme.getAttribute("aria-checked")).toBe("true")
    await user.click(screen.getByRole("menuitemradio", { name: "Globex" }))
    await waitFor(() => expect(router.location().pathname).toBe("/t/globex/"))
    expect(change).toHaveBeenCalledWith("globex", expect.objectContaining({ session: expect.anything() }))
  })

  test("a tenant canSwitch refuses stays unchosen", async () => {
    const user = userEvent.setup({ delay: null })
    const { tenant, router, client, change } = setup()
    render(
      <DataLayer client={client} user={{ id: "u1" }} tenant="acme" router={router}>
        <NavTenantSwitcher tenant={tenant} placement={TenantSwitcherPlacement.sidebar} />
      </DataLayer>,
    )
    await user.click(await screen.findByRole("button", { name: "Workspace: Acme" }))
    await user.click(await screen.findByRole("menuitemradio", { name: "Initech" }))
    expect(change).not.toHaveBeenCalled()
    expect(router.location().pathname).toBe("/t/acme/orders")
  })

  test("shows the create item only when the app wires it and the tenant creates", async () => {
    const user = userEvent.setup({ delay: null })
    const plain = setup()
    const onCreate = vi.fn()
    const { unmount } = render(
      <DataLayer client={plain.client} user={{ id: "u1" }} tenant="acme" router={plain.router}>
        <NavTenantSwitcher tenant={plain.tenant} onCreate={onCreate} />
      </DataLayer>,
    )
    await user.click(await screen.findByRole("button", { name: "Workspace: Acme" }))
    await screen.findByRole("menuitemradio", { name: "Globex" })
    expect(screen.queryByRole("menuitem", { name: "New workspace" })).toBeNull()
    unmount()

    const creating = setup({ create: true })
    render(
      <DataLayer client={creating.client} user={{ id: "u1" }} tenant="acme" router={creating.router}>
        <NavTenantSwitcher tenant={creating.tenant} onCreate={onCreate} />
      </DataLayer>,
    )
    await user.click(await screen.findByRole("button", { name: "Workspace: Acme" }))
    await user.click(await screen.findByRole("menuitem", { name: "New workspace" }))
    expect(onCreate).toHaveBeenCalledOnce()
  })

  test("agents switch by name, and a tenant the user can't reach fails with why", async () => {
    const { tenant, router, client, change, made } = setup({ create: true })
    render(
      <DataLayer client={client} user={{ id: "u1" }} tenant="acme" router={router}>
        <NavTenantSwitcher tenant={tenant} />
      </DataLayer>,
    )
    await screen.findByRole("button", { name: "Workspace: Acme" })
    const entry = agent.snapshot().find((item) => item.component === "nav-tenant-switcher")
    expect(entry).toBeTruthy()
    const ref = entry!.ref

    const unknown = await agent.act({ steps: [{ ref, action: "switch", args: ["Umbrella"] }] })
    expect(unknown.ok).toBe(false)
    expect(parseActionRefusal(unknown.error)).toMatchObject({ action: "switch" })
    expect(unknown.error?.message).toContain("switch isn't available: no workspace is named Umbrella")

    const refused = await agent.act({ steps: [{ ref, action: "switch", args: ["Initech"] }] })
    expect(refused.ok).toBe(false)
    expect(refused.error?.message).toContain("switch isn't available: Initech is suspended")
    expect(change).not.toHaveBeenCalled()

    const nameless = await agent.act({ steps: [{ ref, action: "create", args: [""] }] })
    expect(nameless.ok).toBe(false)
    expect(nameless.error?.message).toContain("create isn't available: give the new tenant a name")

    const created = await agent.act({ steps: [{ ref, action: "create", args: ["Hooli"] }] })
    expect(created.ok, created.error?.message).toBe(true)
    await waitFor(() =>
      expect(made).toHaveBeenCalledWith(expect.objectContaining({ name: "Hooli" }), expect.anything()),
    )

    const switched = await agent.act({ steps: [{ ref, action: "switch", args: ["Globex"] }] })
    expect(switched.ok, switched.error?.message).toBe(true)
    await waitFor(() => expect(router.location().pathname).toBe("/t/globex/"))
  })

  test("useTenantInvitations gives InvitationPanel the active tenant's invitations", async () => {
    const user = userEvent.setup({ delay: null })
    const asked: string[] = []
    const tenant = defineTenant({
      location: { kind: TenantLocation.session },
      list: () => Promise.resolve([{ id: "acme", name: "Acme" }]),
      switch: () => Promise.resolve(),
      invitations: {
        list: (id) => {
          asked.push(`list ${id}`)
          return Promise.resolve([{ id: "inv-1", createdBy: "Ana Ruiz", expiresAt: Date.now() + 86_400_000 }])
        },
        create: (id) => {
          asked.push(`create ${id}`)
          return Promise.resolve({
            id: "inv-2",
            url: "https://app.example/join/token",
            expiresAt: Date.now() + 86_400_000,
          })
        },
        revoke: (id, invitation) => {
          asked.push(`revoke ${id} ${invitation}`)
          return Promise.resolve()
        },
      },
    })
    const text = {
      create: "Create invitation",
      role: "Role",
      createError: "The invitation couldn't be created.",
      newLink: "New invitation link",
      newLinkDescription: "Copy it now.",
      copy: "Copy link",
      copied: "Copied",
      expiresIn: () => "Expires soon",
      expired: "This link has expired.",
      revoke: "Revoke",
      revokeTitle: "Revoke this invitation?",
      revokeConfirm: "Revoke invitation now",
      revokeAgentConfirm: "Revokes the invitation",
      dismiss: "Done",
      pending: "Pending invitations",
      createdBy: (name: string) => `Created by ${name}`,
      emptyTitle: "No pending invitations",
      errorTitle: "Invitations couldn't load",
      retry: "Try again",
    } satisfies InvitationPanelText
    function Invitations() {
      return <InvitationPanel aria-label="Invitations" text={text} locale="en" {...useTenantInvitations(tenant)} />
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <DataLayer client={client} user={{ id: "u1" }} tenant="acme">
        <Invitations />
      </DataLayer>,
    )
    await screen.findByText("Created by Ana Ruiz")
    await user.click(screen.getByRole("button", { name: "Create invitation" }))
    await screen.findByText("New invitation link")
    expect(asked).toEqual(expect.arrayContaining(["list acme", "create acme"]))
  })
})
