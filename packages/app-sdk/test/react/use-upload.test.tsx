import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test, vi } from "vitest"

import es from "../../locales/es.json"
import {
  data,
  defineApp,
  defineLocale,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  textField,
} from "../../src/index.ts"
import { defineUpload, UploadTransportKind, type UploadSendContext } from "../../src/entry/files.ts"
import { JobState } from "../../src/entry/live.ts"
import { defineResource, memoryService } from "../../src/index.ts"
import { DataLayer, useResource } from "../../src/react/index.ts"
import { useUpload } from "../../src/react/entry/files.ts"
import { QueryClient } from "@tanstack/react-query"
import { z } from "zod"

const locale = defineLocale("es", { messages: es })

const ana = { id: "ana" }

function wrapper({ children }: { children: ReactNode }) {
  return (
    <DataLayer locale={locale} app={defineApp()} user={ana}>
      {children}
    </DataLayer>
  )
}

describe("useUpload", () => {
  test("sends with the DataLayer's session, words failures in its language, and cancels on unmount", async () => {
    const users: unknown[] = []
    const pending: AbortSignal[] = []
    const send = vi.fn(async (file: File, context: UploadSendContext) => {
      users.push(context.session?.user)
      if (file.name === "bad.pdf") throw new ServiceFailure(serviceError(ServiceErrorKind.forbidden, "nope"))
      if (file.name === "slow.pdf") {
        pending.push(context.signal)
        return new Promise<string>(() => {})
      }
      return `stored/${file.name}`
    })
    const upload = defineUpload({
      maxFiles: 3,
      accept: [".pdf"],
      transport: { kind: UploadTransportKind.custom, send },
    })
    const done = vi.fn()
    const { result, unmount } = renderHook(() => useUpload(upload, { existing: 1, onSuccess: done }), { wrapper })
    act(() => {
      result.current.add([
        new File(["x"], "a.pdf"),
        new File(["x"], "bad.pdf"),
        new File(["x"], "c.pdf"),
        new File(["x"], "d.txt"),
      ])
    })
    expect(result.current.rejected.map((issue) => issue.message)).toEqual([
      "c.pdf no se ha añadido: como máximo 3 archivos.",
      "d.txt no es un tipo de archivo admitido.",
    ])
    await waitFor(() => expect(result.current.isPending).toBe(false))
    expect(result.current.refs).toEqual(["stored/a.pdf"])
    expect(result.current.items[1]).toMatchObject({
      status: JobState.failed,
      message: "No tienes permiso para hacer esto.",
    })
    expect(users).toEqual([ana, ana])
    expect(done).toHaveBeenCalledWith(expect.objectContaining({ name: "a.pdf", ref: "stored/a.pdf" }))
    act(() => {
      result.current.remove(result.current.items[1]!.id)
      result.current.add([new File(["x"], "slow.pdf")])
    })
    await waitFor(() => expect(pending).toHaveLength(1))
    unmount()
    expect(pending[0]?.aborted).toBe(true)
  })
  test("an upload that answers with a record writes it into its resource's cache, for the target it was given", async () => {
    const product = z.object({ id: z.number(), name: z.string(), imageUrl: z.string().nullable() })
    const service = memoryService(product, { rows: [{ id: 7, name: "Wing nut", imageUrl: null }] })
    const products = defineResource("upload-products", {
      one: "Product",
      other: "Products",
      service,
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
        imageUrl: textField({ nullable: true }),
      },
    })
    const targets: unknown[] = []
    const image = defineUpload({
      resource: () => products,
      transport: {
        kind: UploadTransportKind.custom,
        send: (_file, context: UploadSendContext) => {
          targets.push(context.target)
          return Promise.resolve({ id: 7, name: "Wing nut", imageUrl: "/api/products/7/image?v=1" })
        },
      },
    })
    const client = new QueryClient()
    function withClient({ children }: { children: ReactNode }) {
      return (
        <DataLayer locale={locale} client={client}>
          {children}
        </DataLayer>
      )
    }
    const { result } = renderHook(
      () => ({ upload: useUpload(image, { target: 7 }), product: useResource(products, 7) }),
      { wrapper: withClient },
    )
    await waitFor(() => expect(result.current.product.row?.imageUrl).toBeNull())
    act(() => {
      result.current.upload.add([new File(["png"], "nut.png", { type: "image/png" })])
    })
    await waitFor(() => expect(result.current.product.row?.imageUrl).toBe("/api/products/7/image?v=1"))
    expect(targets).toEqual([7])
  })
})
