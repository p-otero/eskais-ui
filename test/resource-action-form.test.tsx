import esCatalog from "@eskais/app-sdk/locales/es.json"
import {
  defineAction,
  defineErrors,
  defineLocale,
  memoryRouter,
  msg,
  PendingError,
  restErrors,
  ServiceFailure,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { text, flag } from "@/components/ui/fields"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ActionForm } from "@/components/ui/resource-action-form"
import { ToastStack } from "@/components/ui/toast"
import { parseActionRefusal } from "@/lib/action-refusal"

import { axeViolations } from "./axe"

const agent = createAgent()

afterEach(cleanup)

const es = defineLocale("es", {
  base: esCatalog,
  messages: {
    errors: { codes: { min_length: "{field} necesita al menos {min} caracteres." } },
    tickets: {
      replied: "Respuesta enviada a {customer}.",
      partly: "{count} adjuntos no se pudieron subir.",
      withoutFiles: "Enviar sin adjuntos",
    },
  },
})

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer
      client={client}
      router={memoryRouter("/tickets/1")}
      locale={es}
      errors={defineErrors({ retry: { attempts: 0 } })}
    >
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

const replyInput = z.object({
  body: z.string().min(1),
  skipFiles: z.boolean().optional(),
})
type Reply = z.infer<typeof replyInput>

const tooShort = () =>
  new ServiceFailure(
    restErrors({
      status: 422,
      body: {
        code: "validation_failed",
        errors: [{ field: "body", code: "min_length", message: "Too short.", params: { min: 10 } }],
      },
    }),
  )

function replyAction(
  answer: (input: Reply) => Promise<{ customer: string }>,
  can?: () => boolean | { allowed: false; reason: string },
) {
  return defineAction({
    id: "tickets.reply",
    label: "Responder",
    input: {
      body: text({ label: "Mensaje", required: true }),
      skipFiles: flag(),
    },
    run: (input) => answer(input),
    success: (result) => msg("tickets.replied", { customer: result.customer }),
    ...(can ? { can } : {}),
  })
}

function refOf(component: string) {
  const entry = agent.snapshot().find((item) => item.component === component && !item.offPage)
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

describe("ActionForm", () => {
  test("the server's field error lands on its field worded with its value, then success shows and resets", async () => {
    const sent: Reply[] = []
    const reply = replyAction((input) => {
      sent.push(input)
      return sent.length === 1 ? Promise.reject(tooShort()) : Promise.resolve({ customer: "Ana" })
    })
    const { container } = render(
      <Layer>
        <ActionForm action={reply} fields={["body"]} defaults={{ body: "" }} />
      </Layer>,
    )
    const body = screen.getByRole("textbox", { name: /Mensaje/u })
    fireEvent.input(body, { target: { value: "Hola" } })
    fireEvent.click(screen.getByRole("button", { name: "Responder" }))
    expect(await screen.findByText("Mensaje necesita al menos 10 caracteres.")).toBeTruthy()
    await waitFor(() => expect(body.getAttribute("aria-invalid")).toBe("true"))
    expect(container.querySelector('[data-slot="form-root-error"]')).toBeNull()
    expect(await axeViolations(container)).toEqual([])
    fireEvent.input(body, { target: { value: "Hola, ya está resuelto." } })
    fireEvent.click(screen.getByRole("button", { name: "Responder" }))
    const done = await screen.findByText("Respuesta enviada a Ana.")
    expect(done.closest('[role="status"]')).toBeTruthy()
    await waitFor(() =>
      expect(screen.getByRole<HTMLTextAreaElement | HTMLInputElement>("textbox", { name: /Mensaje/u }).value).toBe(""),
    )
    expect(sent.at(-1)).toEqual({ body: "Hola, ya está resuelto." })
  })

  test("a partial answer stays open with its message and a retry that sends the values again", async () => {
    const sent: Reply[] = []
    const reply = replyAction((input) => {
      sent.push(input)
      if (input.skipFiles === true) return Promise.resolve({ customer: "Ana" })
      return Promise.reject(new ServiceFailure(restErrors({ status: 409, body: { code: "files_failed", failed: 2 } })))
    })
    render(
      <Layer>
        <ActionForm
          action={reply}
          fields={["body"]}
          defaults={{ body: "" }}
          partial={(answer) =>
            answer.error?.code === "files_failed"
              ? {
                  message: msg("tickets.partly", { count: 2 }),
                  retry: { label: msg("tickets.withoutFiles"), input: { skipFiles: true } },
                }
              : undefined
          }
        />
      </Layer>,
    )
    fireEvent.input(screen.getByRole("textbox", { name: /Mensaje/u }), { target: { value: "Adjunto el informe" } })
    fireEvent.click(screen.getByRole("button", { name: "Responder" }))
    const notice = await screen.findByText("2 adjuntos no se pudieron subir.")
    fireEvent.click(
      within(notice.closest('[data-slot="action-form-partial"]')!).getByRole("button", { name: "Enviar sin adjuntos" }),
    )
    expect(await screen.findByText("Respuesta enviada a Ana.")).toBeTruthy()
    expect(sent.at(-1)).toEqual({ body: "Adjunto el informe", skipFiles: true })
  })

  test("agents submit it and are told the field errors, and a refused action says why", async () => {
    const reply = replyAction(() => Promise.reject(tooShort()))
    const { unmount } = render(
      <Layer>
        <ActionForm action={reply} fields={["body"]} defaults={{ body: "" }} />
      </Layer>,
    )
    const failed = await agent.act({
      steps: [{ ref: refOf("action-form"), action: "submit", args: [{ body: "Hola" }] }],
    })
    expect(failed.ok).toBe(false)
    expect(failed.error?.message).toContain("Mensaje necesita al menos 10 caracteres.")
    expect(await screen.findByText("Mensaje necesita al menos 10 caracteres.")).toBeTruthy()
    const retry = await agent.act({ steps: [{ ref: refOf("action-form"), action: "retry" }] })
    expect(retry.error?.message).toContain("no hay nada que reintentar")
    unmount()

    const closed = replyAction(
      () => Promise.resolve({ customer: "Ana" }),
      () => ({ allowed: false, reason: "El ticket está cerrado." }),
    )
    render(
      <Layer>
        <ActionForm action={closed} fields={["body"]} defaults={{ body: "" }} />
      </Layer>,
    )
    expect(screen.getByText("El ticket está cerrado.")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Responder" }).hasAttribute("disabled")).toBe(true)
    const refused = await agent.act({
      steps: [{ ref: refOf("action-form"), action: "submit", args: [{ body: "Hola" }] }],
    })
    expect(refused.ok).toBe(false)
    expect(parseActionRefusal(refused.error)).toMatchObject({ action: "submit", kind: "unavailable" })
    expect(refused.error?.message).toContain("El ticket está cerrado")
  })
})

describe("ResourceActionButton with input", () => {
  test("its dialog puts the server's field errors on their fields and stays open, then closes with a toast", async () => {
    let calls = 0
    const reply = replyAction(() => {
      calls += 1
      return calls === 1 ? Promise.reject(tooShort()) : Promise.resolve({ customer: "Ana" })
    })
    render(
      <Layer>
        <ResourceActionButton action={reply} />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Responder" }))
    const dialog = await screen.findByRole("dialog", { name: "Responder" })
    const body = within(dialog).getByRole("textbox", { name: /Mensaje/u })
    fireEvent.input(body, { target: { value: "Hola" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Responder" }))
    expect(await within(dialog).findByText("Mensaje necesita al menos 10 caracteres.")).toBeTruthy()
    await waitFor(() => expect(body.getAttribute("aria-invalid")).toBe("true"))
    fireEvent.input(body, { target: { value: "Hola, ya está resuelto." } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Responder" }))
    expect(await screen.findByText("Respuesta enviada a Ana.")).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  test("a 202 closes its dialog with the reason as a warning, and nothing sends it again", async () => {
    let calls = 0
    const reply = replyAction(() => {
      calls += 1
      return Promise.reject(new PendingError("Un responsable revisa las respuestas largas."))
    })
    render(
      <Layer>
        <ResourceActionButton action={reply} />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Responder" }))
    const dialog = await screen.findByRole("dialog", { name: "Responder" })
    fireEvent.input(within(dialog).getByRole("textbox", { name: /Mensaje/u }), {
      target: { value: "Hola, ya está resuelto." },
    })
    fireEvent.click(within(dialog).getByRole("button", { name: "Responder" }))
    expect(await screen.findByText("Un responsable revisa las respuestas largas.")).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(document.querySelector('[data-slot="toast"][data-type="warning"]')).not.toBeNull()
    expect(calls).toBe(1)
  })
})
