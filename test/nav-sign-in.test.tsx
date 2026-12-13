import {
  backendSession,
  createBackendClient,
  defineLocale,
  definePermissions,
  onSessionEnd,
  type SignInInput,
} from "@eskais/app-sdk"
import es from "@eskais/app-sdk/locales/es.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { NavSignIn, NavSignOut } from "@/components/ui/nav-sign-in"
import { ignoreAnnouncer, isAnnouncer, resetAnnouncer } from "@/lib/test-utils"

import { avery, benchBackend, type BenchUser } from "../packages/app-sdk/test/backend/session-backend"
import { axeViolations } from "./axe"

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })
const locale = defineLocale("es", { base: es })

function Layer({ children }: { children: ReactNode }) {
  return <DataLayer locale={locale}>{children}</DataLayer>
}

function setup(options: { cookie?: string } = {}) {
  const server = benchBackend()
  const backend = createBackendClient({
    fetch: server.handle,
    headers: (): Record<string, string> => (options.cookie === undefined ? {} : { cookie: options.cookie }),
  })
  return { server, session: backendSession<BenchUser>({ backend }) }
}

afterEach(() => {
  cleanup()
  approve = false
})

const emailField = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Correo electrónico" })
const submit = () => screen.getByRole("button", { name: "Iniciar sesión" })

describe("NavSignIn", () => {
  test("an empty email is caught here, on its field, in the DataLayer's language", async () => {
    const { server, session } = setup()
    render(<NavSignIn session={session} />, { wrapper: Layer })
    expect(screen.getByRole("heading", { name: "Iniciar sesión" })).toBeTruthy()
    fireEvent.click(submit())
    const field = emailField()
    await waitFor(() => expect(field.getAttribute("aria-invalid")).toBe("true"))
    expect(screen.getByText("Escribe tu correo electrónico.")).toBeTruthy()
    expect(field.getAttribute("aria-describedby")).toBeTruthy()
    expect(document.activeElement).toBe(field)
    expect(server.calls).toEqual([])
    expect(await axeViolations(document.body)).toEqual([])
  })

  test("a backend field error is written once, in the field's error, outside UI SDK's live regions", async () => {
    const { session } = setup()
    render(<NavSignIn session={session} />, { wrapper: Layer })
    fireEvent.change(emailField(), { target: { value: "nobody@tasks.example" } })
    fireEvent.click(submit())
    const message = "No hay ninguna cuenta con este correo."
    const shown = await screen.findByText(message, { ignore: ignoreAnnouncer })
    expect(shown.getAttribute("data-slot")).toBe("field-error")
    expect(emailField().getAttribute("aria-describedby")).toContain(shown.id)
    expect(screen.getAllByText(message, { ignore: "script, style" }).filter((node) => !isAnnouncer(node))).toEqual([
      shown,
    ])
    resetAnnouncer()
  })

  test("the backend's unknown email shows on the field, and a good one goes to `next`", async () => {
    const { session } = setup()
    const onSignedIn = vi.fn()
    render(<NavSignIn session={session} next="/projects/1" onSignedIn={onSignedIn} />, { wrapper: Layer })
    fireEvent.change(emailField(), { target: { value: "nobody@tasks.example" } })
    fireEvent.click(submit())
    expect(await screen.findByText("No hay ninguna cuenta con este correo.")).toBeTruthy()
    expect(onSignedIn).not.toHaveBeenCalled()

    fireEvent.change(emailField(), { target: { value: ` ${avery.email} ` } })
    fireEvent.click(submit())
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(avery, "/projects/1"))
    expect(screen.queryByText("No hay ninguna cuenta con este correo.")).toBeNull()
  })

  test("never sends the person off the site, whatever `next` it was given", async () => {
    const { session } = setup()
    const onSignedIn = vi.fn()
    render(<NavSignIn session={session} next="//evil.example/x" onSignedIn={onSignedIn} />, { wrapper: Layer })
    fireEvent.change(emailField(), { target: { value: avery.email } })
    fireEvent.click(submit())
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(avery, "/"))
  })

  test("with a password, a 401 is wrong credentials above the form", async () => {
    const session = backendSession<BenchUser, SignInInput>({
      backend: createBackendClient({
        fetch: () => Promise.resolve(Response.json({ message: "Bad credentials." }, { status: 401 })),
      }),
    })
    render(<NavSignIn session={session} password onSignedIn={vi.fn()} />, { wrapper: Layer })
    fireEvent.change(emailField(), { target: { value: "a@b.c" } })
    fireEvent.click(submit())
    expect(await screen.findByText("Escribe tu contraseña.")).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "nope" } })
    fireEvent.click(submit())
    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toContain("El correo o la contraseña no son correctos.")
  })

  test("an agent fills the email and signs in", async () => {
    const { session } = setup()
    const onSignedIn = vi.fn()
    render(<NavSignIn session={session} onSignedIn={onSignedIn} />, { wrapper: Layer })
    const entries = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "closed")
    for (const entry of entries) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
    const names = entries.map((entry) => entry.label)
    expect(names).toContain("Correo electrónico")
    expect(names).toContain("Iniciar sesión")
    const result = await act(() =>
      agent.act({
        steps: [
          { ref: "Correo electrónico", action: "setValue", args: [avery.email] },
          { ref: "Iniciar sesión", action: "press" },
        ],
      }),
    )
    expect(result.ok, result.error?.message).toBe(true)
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(avery, "/"))
  })
})

describe("NavSignOut", () => {
  test("flushes what listens for the session's end, deletes the session, then opens the sign-in page", async () => {
    const { server, session } = setup({ cookie: "sid=s1" })
    server.signInAs("s1")
    const order: string[] = []
    const off = onSessionEnd(() => order.push("flush"))
    const onSignedOut = vi.fn((path: string) => order.push(`open ${path}`))
    render(<NavSignOut session={session} onSignedOut={onSignedOut} />, { wrapper: Layer })
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }))
    await waitFor(() => expect(onSignedOut).toHaveBeenCalledWith("/sign-in"))
    expect(order).toEqual(["flush", "open /sign-in"])
    expect(server.sessions.size).toBe(0)
    off()
  })

  test("signs out under permissions that grant nothing else", async () => {
    const { server, session } = setup({ cookie: "sid=s1" })
    server.signInAs("s1")
    const permissions = definePermissions({
      operations: { read: "read" },
      uses: {},
      roles: () => "guest",
      rules: { roles: {} },
    })
    const guest = permissions.session({ user: { name: "Ana" }, claims: {} })
    const onSignedOut = vi.fn()
    render(
      <DataLayer locale={locale} session={guest}>
        <NavSignOut session={session} onSignedOut={onSignedOut} />
      </DataLayer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }))
    await waitFor(() => expect(onSignedOut).toHaveBeenCalledWith("/sign-in"))
    expect(server.sessions.size).toBe(0)
  })

  test("an agent signs out only with a person's approval", async () => {
    const { session } = setup()
    const onSignedOut = vi.fn()
    render(<NavSignOut session={session} onSignedOut={onSignedOut} />, { wrapper: Layer })
    const press = { steps: [{ ref: "Cerrar sesión", action: "press" }] }
    expect((await act(() => agent.act(press))).ok).toBe(false)
    expect(onSignedOut).not.toHaveBeenCalled()
    approve = true
    const approved = await act(() => agent.act(press))
    expect(approved.ok, approved.error?.message).toBe(true)
    await waitFor(() => expect(onSignedOut).toHaveBeenCalledTimes(1))
  })
})
