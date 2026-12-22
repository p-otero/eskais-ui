import { defineImport, defineUpload, UploadTransportKind, type ServerImport } from "@eskais/app-sdk/files"
import { defineResource, httpServiceError, memoryRouter, memoryService, ServiceFailure } from "@eskais/app-sdk"
import { DataLayer, useResource } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { data as dataField, text } from "@/components/ui/fields"
import { ResourceImport } from "@/components/ui/resource-import"
import { ResourceUpload } from "@/components/ui/resource-upload"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

function Layer({ children, data = client() }: { children: ReactNode; data?: QueryClient }) {
  return (
    <DataLayer client={data} router={memoryRouter("/products")} locale={spanish}>
      {children}
    </DataLayer>
  )
}

const product = z.object({
  id: z.number(),
  sku: z.string().min(1),
  name: z.string().min(1),
  imageUrl: z.string().nullable().optional(),
})
type Product = z.infer<typeof product>

function catalog() {
  const service = memoryService(product, { rows: [{ id: 1, sku: "WN-M6", name: "Tuerca", imageUrl: null }] })
  const products = defineResource("dry-run-products", {
    one: "Producto",
    other: "Productos",
    service,
    title: (row) => row.sku,
    fields: {
      id: dataField(z.number()),
      sku: text({ label: "SKU", required: true }),
      name: text({ label: "Nombre", required: true }),
      imageUrl: text({ readOnly: true, nullable: true }),
    },
  })
  return { products, service }
}

describe("ResourceImport with a server dry run", () => {
  test("shows the server's per-row errors and plan, then commits the file in one call", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const { products } = catalog()
    const calls: { dryRun: boolean; rows: unknown[] }[] = []
    const server: ServerImport<Product> = {
      async check(rows) {
        calls.push({ dryRun: true, rows })
        return {
          created: 1,
          updated: 1,
          issues: rows.flatMap((row, index) =>
            row.sku === "NEW-1" && index > 0 ? [{ index, field: "sku", message: "El SKU se repite." }] : [],
          ),
        }
      },
      async commit(rows) {
        calls.push({ dryRun: false, rows })
        return { created: 1, updated: 1 }
      },
    }
    const importer = defineImport(products, { server })
    render(
      <Layer>
        <ResourceImport importer={importer} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Importar archivo" }))
    const dialog = await screen.findByRole("dialog", { name: "Importar productos" })
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!
    const csv = ["SKU,Nombre", "NEW-1,Perno", "WN-M6,Tuerca M6", "NEW-1,Perno otra vez"].join("\n")
    await user.upload(input, new File([csv], "productos.csv", { type: "text/csv" }))
    await user.click(await within(dialog).findByRole("button", { name: "Siguiente" }))
    expect(
      await within(dialog).findByText(/2 filas listas, 1 con errores · 1 para crear, 1 para actualizar/u),
    ).toBeTruthy()
    expect(within(dialog).getByText("sku: El SKU se repite.")).toBeTruthy()
    expect(calls[0]).toMatchObject({ dryRun: true })
    await user.click(within(dialog).getByRole("button", { name: "Importar 2 filas" }))
    expect(await within(dialog).findByText("1 creadas, 1 actualizadas, 0 con error.")).toBeTruthy()
    expect(calls.map((call) => [call.dryRun, call.rows.length])).toEqual([
      [true, 3],
      [false, 2],
    ])
  })

  test("a commit refused with rows[i] errors lists them by line", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const { products } = catalog()
    const importer = defineImport(products, {
      server: {
        check: async () => ({ issues: [] }),
        commit: async () => {
          throw new ServiceFailure(
            httpServiceError(400, { errors: [{ property: "rows[1].sku", message: "Ya existe." }] }),
          )
        },
      },
    })
    render(
      <Layer>
        <ResourceImport importer={importer} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Importar archivo" }))
    const dialog = await screen.findByRole("dialog", { name: "Importar productos" })
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!
    await user.upload(input, new File(["SKU,Nombre\nA-1,Uno\nB-1,Dos"], "p.csv", { type: "text/csv" }))
    await user.click(await within(dialog).findByRole("button", { name: "Siguiente" }))
    await user.click(await within(dialog).findByRole("button", { name: "Importar 2 filas" }))
    expect(await within(dialog).findByText(/sku: Ya existe\./u)).toBeTruthy()
    expect(within(dialog).getByText("0 creadas, 0 actualizadas, 1 con error.")).toBeTruthy()
  })
})

describe("ResourceUpload with a record answer", () => {
  test("a raw PUT's answer is the record, written into the resource's cache", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const { products } = catalog()
    const sent: { target: unknown; type: string }[] = []
    const productImage = defineUpload<Product>({
      accept: ["image/png"],
      maxFiles: 1,
      resource: () => products,
      describe: (row) => ({ name: row.sku, ...(row.imageUrl ? { url: row.imageUrl } : {}) }),
      transport: {
        kind: UploadTransportKind.custom,
        send: async (file, context) => {
          sent.push({ target: context.target, type: file.type })
          return { id: 1, sku: "WN-M6", name: "Tuerca", imageUrl: "https://files.test/1.png?v=1" }
        },
      },
    })
    function ProductImage() {
      const { row } = useResource(products, 1)
      return (
        <>
          <output>{row?.imageUrl ?? "sin imagen"}</output>
          <ResourceUpload
            upload={productImage}
            target={1}
            value={row}
            onValueChange={() => undefined}
            label="Imagen"
            image
          />
        </>
      )
    }
    render(
      <Layer>
        <ProductImage />
      </Layer>,
    )
    expect(await screen.findByText("sin imagen")).toBeTruthy()
    const group = await screen.findByRole("group", { name: "Subidas de Imagen" })
    await user.upload(
      group.querySelector<HTMLInputElement>('input[type="file"]')!,
      new File(["png"], "t.png", { type: "image/png" }),
    )
    await waitFor(() => expect(screen.getByText("https://files.test/1.png?v=1")).toBeTruthy())
    expect(sent).toEqual([{ target: 1, type: "image/png" }])
  })
})
