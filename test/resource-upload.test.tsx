import en from "@eskais/app-sdk/locales/en.json"
import { defineLocale, defineResource, memoryRouter, memoryService, msg } from "@eskais/app-sdk"
import { defineUpload, UploadTransportKind, type UploadSendContext } from "@eskais/app-sdk/files"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState, type ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { data, text, file as fileField, image as imageField } from "@/components/ui/fields"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceUpload } from "@/components/ui/resource-upload"
import { ToastStack } from "@/components/ui/toast"
import { parseActionRefusal } from "@/lib/action-refusal"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

const agent = createAgent()

afterEach(cleanup)

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/invoices/new")} locale={spanish}>
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

const invoice = z.object({
  id: z.number(),
  number: z.string().min(1),
  document: z.string(),
})
const pdfGroup = () => within(screen.getByRole("form")).getByRole("group", { name: "Subidas de Factura en PDF" })

const stored = (file: File) => `https://files.test/${encodeURIComponent(file.name)}`

function refOf(component: string) {
  const entry = agent.snapshot().find((item) => item.component === component && !item.offPage)
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

describe("ResourceUpload", () => {
  test("the drop zone says once each kind of file it takes, and how big", () => {
    const upload = defineUpload<string>({
      accept: [".pdf", "application/pdf", "image/*", "application/vnd.oasis.opendocument.text"],
      maxSize: 5_000_000,
      transport: { kind: UploadTransportKind.custom, send: async (file) => stored(file) },
    })
    render(
      <Layer>
        <ResourceUpload upload={upload} label="Factura" value={undefined} onValueChange={() => {}} />
      </Layer>,
    )
    expect(screen.getByText(/^PDF, imágenes, hasta 5\sMB$/iu)).toBeTruthy()
  })

  test("a form's file field sends the file as it's chosen and saves the stored reference", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0, applyAccept: false })
    const service = memoryService(invoice, { rows: [] })
    const pdfUpload = defineUpload<string>({
      accept: [".pdf", "application/pdf"],
      maxSize: 1_000_000,
      maxFiles: 1,
      transport: { kind: UploadTransportKind.custom, send: async (file) => stored(file) },
    })
    const invoices = defineResource("invoices", {
      one: "Factura",
      other: "Facturas",
      service,
      title: (row) => row.number,
      fields: {
        id: data(z.number()),
        number: text({ label: "Número", required: true }),
        document: fileField({ label: "Factura en PDF", required: true, upload: pdfUpload }),
      },
    })
    render(
      <Layer>
        <ResourceForm resource={invoices} />
      </Layer>,
    )
    const form = await screen.findByRole("form", { name: "Nuevo factura" })
    const group = within(form).getByRole("group", { name: "Subidas de Factura en PDF" })
    const input = group.querySelector<HTMLInputElement>('input[type="file"]')!
    await user.upload(input, new File(["%PDF"], "virus.exe", { type: "application/x-msdownload" }))
    expect(await within(group).findByText("virus.exe no es un tipo de archivo admitido.")).toBeTruthy()
    await user.upload(input, new File(["%PDF-1.7"], "F-2026-001.pdf", { type: "application/pdf" }))
    const link = await within(group).findByRole("link", { name: /F-2026-001\.pdf/u })
    expect(link.getAttribute("href")).toBe("https://files.test/F-2026-001.pdf")
    await user.type(within(form).getByRole("textbox", { name: /Número/u }), "F-2026-001")
    await user.click(within(form).getByRole("button", { name: "Crear factura" }))
    await waitFor(() => expect(service.rows()).toHaveLength(1))
    expect(service.rows()[0]).toMatchObject({ number: "F-2026-001", document: "https://files.test/F-2026-001.pdf" })
  })

  test("on its own it holds the stored file, sends it with a form by name and reports it", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0, applyAccept: false })
    const upload = defineUpload<string>({
      accept: [".pdf", "application/pdf"],
      maxFiles: 1,
      transport: { kind: UploadTransportKind.custom, send: async (file) => stored(file) },
    })
    const changes: unknown[] = []
    render(
      <Layer>
        <form aria-label="Envío">
          <ResourceUpload
            upload={upload}
            label="Factura"
            name="document"
            defaultValue="https://files.test/old.pdf"
            onValueChange={(next) => changes.push(next)}
          />
        </form>
      </Layer>,
    )
    const form = screen.getByRole<HTMLFormElement>("form", { name: "Envío" })
    expect(new FormData(form).getAll("document")).toEqual(["https://files.test/old.pdf"])
    const input = form.querySelector<HTMLInputElement>('input[type="file"]')!
    await user.upload(input, new File(["%PDF-1.7"], "F-2026-002.pdf", { type: "application/pdf" }))
    await within(form).findByRole("link", { name: /F-2026-002\.pdf/u })
    expect(new FormData(form).getAll("document")).toEqual(["https://files.test/F-2026-002.pdf"])
    expect(changes).toEqual(["https://files.test/F-2026-002.pdf"])
  })

  test("a value left undefined is its own, as a UI SDK field's is", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0, applyAccept: false })
    const upload = defineUpload<string>({
      accept: [".pdf", "application/pdf"],
      maxFiles: 1,
      transport: { kind: UploadTransportKind.custom, send: async (file) => stored(file) },
    })
    render(
      <Layer>
        <form aria-label="Envío">
          <ResourceUpload upload={upload} label="Factura" name="document" value={undefined} />
        </form>
      </Layer>,
    )
    const form = screen.getByRole<HTMLFormElement>("form", { name: "Envío" })
    const input = form.querySelector<HTMLInputElement>('input[type="file"]')!
    await user.upload(input, new File(["%PDF-1.7"], "F-2026-003.pdf", { type: "application/pdf" }))
    await within(form).findByRole("link", { name: /F-2026-003\.pdf/u })
    expect(new FormData(form).getAll("document")).toEqual(["https://files.test/F-2026-003.pdf"])
  })

  test("an edit form gives the upload its record's id and holds Save until the file is stored", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0, applyAccept: false })
    const service = memoryService(invoice, { rows: [{ id: 7, number: "F-7", document: "" }] })
    const targets: unknown[] = []
    const gates: (() => void)[] = []
    const pdfUpload = defineUpload<string>({
      maxFiles: 1,
      transport: {
        kind: UploadTransportKind.custom,
        send: (file, { target }: UploadSendContext) => {
          targets.push(target)
          return new Promise((resolve) => gates.push(() => resolve(`/api/invoices/${String(target)}/${file.name}`)))
        },
      },
    })
    const invoices = defineResource("invoices", {
      one: "Factura",
      other: "Facturas",
      service,
      title: (row) => row.number,
      fields: {
        id: data(z.number()),
        number: text({ label: "Número", required: true }),
        document: fileField({ label: "Factura en PDF", required: true, upload: pdfUpload }),
      },
    })
    render(
      <Layer>
        <ResourceForm resource={invoices} id={7} />
      </Layer>,
    )
    const form = await screen.findByRole("form")
    const name = form.getAttribute("aria-label")!
    const group = within(form).getByRole("group", { name: "Subidas de Factura en PDF" })
    const input = group.querySelector<HTMLInputElement>('input[type="file"]')!
    await user.upload(input, new File(["%PDF"], "F-7.pdf", { type: "application/pdf" }))
    await waitFor(() => expect(targets).toEqual([7]))
    const save = within(form).getByRole("button", { name: "Guardar cambios" })
    const reason = "Espera a que terminen de subirse los archivos."
    await waitFor(() => expect(save.hasAttribute("disabled")).toBe(true))
    expect(within(form).getByText(reason)).toBeTruthy()
    const held = await agent.act({ steps: [{ ref: name, action: "submit" }] })
    expect(held.ok).toBe(false)
    expect(parseActionRefusal(held.error)).toMatchObject({ action: "submit", kind: "unavailable" })
    expect(held.error?.message).toContain("Espera a que terminen de subirse los archivos")
    expect(service.rows()[0]?.document).toBe("")
    gates[0]?.()
    await waitFor(() => expect(save.hasAttribute("disabled")).toBe(false))
    expect(within(form).queryByText(reason)).toBeNull()
    const sent = await agent.act({ steps: [{ ref: name, action: "submit" }] })
    expect(sent.ok).toBe(true)
    await waitFor(() => expect(service.rows()[0]?.document).toBe("/api/invoices/7/F-7.pdf"))
  })

  test("agents cancel, retry and remove files by name, and get why when they can't", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const gates: (() => void)[] = []
    const photos = defineUpload<string>({
      accept: ["image/*"],
      transport: {
        kind: UploadTransportKind.custom,
        send: (file, { signal }: UploadSendContext) =>
          new Promise((resolve, reject) => {
            gates.push(() => resolve(stored(file)))
            signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))
          }),
      },
    })
    const values: unknown[] = []
    function Photos() {
      const [value, setValue] = useState<unknown>(["https://files.test/front.png"])
      const change = (next: unknown) => {
        values.push(next)
        setValue(next)
      }
      return <ResourceUpload upload={photos} value={value} onValueChange={change} label="Fotos" image />
    }
    render(
      <Layer>
        <Photos />
      </Layer>,
    )
    const group = await screen.findByRole("group", { name: "Subidas de Fotos" })
    const input = group.querySelector<HTMLInputElement>('input[type="file"]')!
    await user.upload(input, new File(["png"], "side.png", { type: "image/png" }))
    expect(await within(group).findByText("Subiendo side.png")).toBeTruthy()
    const ref = refOf("resource-upload")
    const cancelled = await agent.act({ steps: [{ ref, action: "cancel", args: ["side.png"] }] })
    expect(cancelled.ok).toBe(true)
    expect(await within(group).findByText("Cancelada")).toBeTruthy()
    const again = await agent.act({ steps: [{ ref, action: "cancel", args: ["side.png"] }] })
    expect(again.ok).toBe(false)
    expect(parseActionRefusal(again.error)).toMatchObject({ action: "cancel", kind: "unavailable" })
    expect(again.error?.message).toContain("side.png no está en espera ni subiéndose")
    const retried = await agent.act({ steps: [{ ref, action: "retry", args: ["side.png"] }] })
    expect(retried.ok).toBe(true)
    await waitFor(() => expect(gates).toHaveLength(2))
    gates[1]?.()
    await waitFor(() => expect(values.at(-1)).toEqual(["https://files.test/front.png", "https://files.test/side.png"]))
    const removed = await agent.act({ steps: [{ ref, action: "remove", args: ["front.png"] }] })
    expect(removed.ok).toBe(true)
    await waitFor(() => expect(values.at(-1)).toEqual(["https://files.test/side.png"]))
    const missing = await agent.act({ steps: [{ ref, action: "retry", args: ["nope.png"] }] })
    expect(missing.error?.message).toContain("no hay ningún archivo «nope.png»")
  })
  test("a field's own words and the record's name as the image's text alternative", async () => {
    const productImage = defineUpload<string>({
      accept: ["image/png"],
      maxFiles: 1,
      transport: { kind: UploadTransportKind.custom, send: (file) => Promise.resolve(stored(file)) },
    })
    render(
      <Layer>
        <ResourceUpload
          upload={productImage}
          value="https://files.test/wing-nut.png"
          onValueChange={() => undefined}
          label="Imagen del producto"
          image
          alt={() => "Tuerca de mariposa M6"}
          labels={{ browse: "Elegir imagen", drop: "Arrastra una imagen", remove: () => "Quitar imagen" }}
        />
      </Layer>,
    )
    const group = await screen.findByRole("group", { name: "Subidas de Imagen del producto" })
    expect(within(group).getByRole("img", { name: "Tuerca de mariposa M6" })).toBeTruthy()
    expect(within(group).getByRole("button", { name: "Quitar imagen" })).toBeTruthy()
    expect(within(group).getByText("Elegir imagen")).toBeTruthy()
    expect(within(group).getByText("Arrastra una imagen")).toBeTruthy()
  })

  test("an upload's own words and alt, a resource's catalog, and the alt a form's field holds", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const english = defineLocale("en", {
      base: en,
      messages: {
        products: { chooseImage: "Choose an image", retryImage: "Send {name} again" },
        resources: { products: { one: "product", other: "products", upload: { remove: "Remove image {name}" } } },
      },
    })
    const product = z.object({
      id: z.number(),
      name: z.string(),
      imageAlt: z.string(),
      image: z.string(),
    })
    const productImage = defineUpload<string>({
      accept: ["image/png"],
      maxFiles: 1,
      labels: { browse: msg("products.chooseImage"), retry: msg("products.retryImage") },
      alt: (file) => `Photo ${file.name}`,
      transport: { kind: UploadTransportKind.custom, send: () => Promise.reject(new Error("offline")) },
    })
    const products = defineResource("products", {
      one: "product",
      other: "products",
      service: memoryService(product, {
        rows: [{ id: 1, name: "Wing nut", imageAlt: "Wing nut M6", image: "https://files.test/wing.png" }],
      }),
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: text({ label: "Name" }),
        imageAlt: text({ label: "Image description" }),
        image: imageField({ label: "Image", required: true, upload: productImage, altField: "imageAlt" }),
      },
    })
    render(
      <DataLayer client={new QueryClient()} router={memoryRouter("/products/1/edit")} locale={english}>
        <ResourceForm resource={products} id={1} />
      </DataLayer>,
    )
    const group = await screen.findByRole("group", { name: "Image uploads" })
    expect(within(group).getByRole("img", { name: "Wing nut M6" })).toBeTruthy()
    expect(within(group).getByRole("button", { name: "Remove image wing.png" })).toBeTruthy()
    expect(within(group).getByText("Choose an image")).toBeTruthy()
    const altInput = screen.getByRole("textbox", { name: /Image description/u })
    await user.clear(altInput)
    await user.type(altInput, "Zinc wing nut")
    expect(within(group).getByRole("img", { name: "Zinc wing nut" })).toBeTruthy()
    await user.clear(altInput)
    expect(within(group).getByRole("img", { name: "Photo wing.png" })).toBeTruthy()

    await user.upload(
      group.querySelector<HTMLInputElement>('input[type="file"]')!,
      new File(["png"], "new.png", { type: "image/png" }),
    )
    expect(await within(group).findByRole("button", { name: "Send new.png again" })).toBeTruthy()
    expect(within(group).getByRole("button", { name: "Remove image new.png" })).toBeTruthy()
    const names = agent.snapshot().map((entry) => entry.label)
    expect(names).toContain("Image uploads")
  })

  test("a form removes the files it sent and didn't save: replaced, taken out, or left when it closes", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0, applyAccept: false })
    const service = memoryService(invoice, { rows: [{ id: 7, number: "F-7", document: "https://files.test/old.pdf" }] })
    const removed: unknown[] = []
    const pdfUpload = defineUpload<string>({
      maxFiles: 1,
      transport: {
        kind: UploadTransportKind.custom,
        send: async (file) => stored(file),
        remove: async (ref) => {
          removed.push(ref)
        },
      },
    })
    const invoices = defineResource("invoices", {
      one: "Factura",
      other: "Facturas",
      service,
      title: (row) => row.number,
      fields: {
        id: data(z.number()),
        number: text({ label: "Número", required: true }),
        document: fileField({ label: "Factura en PDF", required: true, upload: pdfUpload }),
      },
    })
    const view = render(
      <Layer>
        <ResourceForm resource={invoices} id={7} draft={false} />
      </Layer>,
    )
    await screen.findByRole("form")
    const input = () => pdfGroup().querySelector<HTMLInputElement>('input[type="file"]')!
    await within(pdfGroup()).findByRole("link", { name: /old\.pdf/u })

    await user.upload(input(), new File(["a"], "a.pdf", { type: "application/pdf" }))
    await within(pdfGroup()).findByRole("link", { name: /a\.pdf/u })
    expect(removed).toEqual([])

    await user.upload(input(), new File(["b"], "b.pdf", { type: "application/pdf" }))
    await within(pdfGroup()).findByRole("link", { name: /b\.pdf/u })
    await waitFor(() => expect(removed).toEqual(["https://files.test/a.pdf"]))

    await user.click(within(pdfGroup()).getByRole("button", { name: "Quitar b.pdf" }))
    await waitFor(() => expect(removed).toEqual(["https://files.test/a.pdf", "https://files.test/b.pdf"]))

    await user.upload(input(), new File(["c"], "c.pdf", { type: "application/pdf" }))
    await within(pdfGroup()).findByRole("link", { name: /c\.pdf/u })
    await user.click(within(screen.getByRole("form")).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(service.rows()[0]?.document).toBe("https://files.test/c.pdf"))

    await user.upload(input(), new File(["d"], "d.pdf", { type: "application/pdf" }))
    await within(pdfGroup()).findByRole("link", { name: /d\.pdf/u })
    await waitFor(() => expect(removed).toHaveLength(2))
    view.rerender(<Layer>{null}</Layer>)
    await waitFor(() =>
      expect(removed).toEqual(["https://files.test/a.pdf", "https://files.test/b.pdf", "https://files.test/d.pdf"]),
    )
  })

  test("a stored file taken out of a field is never deleted from storage", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const removed: unknown[] = []
    const pdfUpload = defineUpload<string>({
      maxFiles: 1,
      transport: {
        kind: UploadTransportKind.custom,
        send: async (file) => stored(file),
        remove: async (ref) => {
          removed.push(ref)
        },
      },
    })
    function Field() {
      const [value, setValue] = useState<unknown>("https://files.test/old.pdf")
      return <ResourceUpload upload={pdfUpload} value={value} onValueChange={setValue} label="Factura" />
    }
    render(
      <Layer>
        <Field />
      </Layer>,
    )
    const group = await screen.findByRole("group", { name: "Subidas de Factura" })
    await user.click(within(group).getByRole("button", { name: "Quitar old.pdf" }))
    await waitFor(() => expect(within(group).queryByRole("link", { name: /old\.pdf/u })).toBeNull())
    expect(removed).toEqual([])
  })
})
