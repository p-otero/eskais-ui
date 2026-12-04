import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test, vi } from "vitest"

import es from "../../locales/es.json"
import {
  createSession,
  defineLocale,
  defineUpload,
  JobState,
  ServiceErrorKind,
  ServiceFailure,
  serviceError,
  UploadTransportKind,
  type UploadSendContext,
} from "../../src/index.ts"
import { DataLayer, useUpload } from "../../src/react/index.ts"

const locale = defineLocale("es", { messages: es })

function wrapper({ children }: { children: ReactNode }) {
  return (
    <DataLayer locale={locale} session={createSession({ user: {}, token: () => Promise.resolve("abc") })}>
      {children}
    </DataLayer>
  )
}

describe("useUpload", () => {
  test("sends with the DataLayer's session, words failures in its language, and cancels on unmount", async () => {
    const tokens: (string | undefined)[] = []
    const pending: AbortSignal[] = []
    const send = vi.fn(async (file: File, context: UploadSendContext) => {
      tokens.push(await context.session?.token?.())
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
    const { result, unmount } = renderHook(() => useUpload(upload, { existing: 1, onDone: done }), { wrapper })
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
    await waitFor(() => expect(result.current.busy).toBe(false))
    expect(result.current.refs).toEqual(["stored/a.pdf"])
    expect(result.current.items[1]).toMatchObject({
      state: JobState.failed,
      message: "No tienes permiso para hacer esto.",
    })
    expect(tokens).toEqual(["abc", "abc"])
    expect(done).toHaveBeenCalledWith(expect.objectContaining({ name: "a.pdf", ref: "stored/a.pdf" }))
    act(() => {
      result.current.remove(result.current.items[1]!.id)
      result.current.add([new File(["x"], "slow.pdf")])
    })
    await waitFor(() => expect(pending).toHaveLength(1))
    unmount()
    expect(pending[0]?.aborted).toBe(true)
  })
})
