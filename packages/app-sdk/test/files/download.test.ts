import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import { fileOf } from "../../src/files/download.ts"
import { saveDownload } from "../../src/entry/blocks.ts"
import { ServiceErrorKind, ServiceFailure } from "../../src/index.ts"

const answer = (
  body: string,
  type: string,
  { status = 200, disposition }: { status?: number; disposition?: string } = {},
) =>
  new Response(body, {
    status,
    headers: { "content-type": type, ...(disposition === undefined ? {} : { "content-disposition": disposition }) },
  })

const clicks: { href: string; download: string; target: string }[] = []

beforeEach(() => {
  clicks.length = 0
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function click(this: HTMLAnchorElement) {
    clicks.push({ href: this.href, download: this.download, target: this.target })
  })
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:file", revokeObjectURL: () => undefined }))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("a download", () => {
  test("is saved once the server answers with the file, under its own name or the server's", async () => {
    const named = { disposition: `attachment; filename*=UTF-8''pedidos%20a%C3%B1o.csv` }
    const fetch = vi.fn(() => Promise.resolve(answer("a,b", "text/csv", named)))
    await saveDownload("/exports/7", { fetch })
    await saveDownload("/exports/7", { fetch, filename: "orders.csv", mediaType: "text/csv;charset=utf-8" })
    await saveDownload("/exports/r-1.pdf", { fetch: () => Promise.resolve(answer("%PDF", "application/pdf")) })
    expect(clicks.map((click) => click.download)).toEqual(["pedidos año.csv", "orders.csv", "r-1.pdf"])
  })

  test("an error, a login page or a problem under a 200 is a failure, not the file", async () => {
    const refused = answer(JSON.stringify({ detail: "Only managers export." }), "application/problem+json", {
      status: 403,
    })
    await expect(saveDownload("/exports/7", { fetch: () => Promise.resolve(refused) })).rejects.toMatchObject({
      error: { kind: ServiceErrorKind.forbidden },
    })
    const csv = "text/csv;charset=utf-8"
    await expect(fileOf(answer("<html>", "text/html; charset=utf-8"), csv)).rejects.toBeInstanceOf(ServiceFailure)
    await expect(fileOf(answer("{}", "application/json"), csv)).rejects.toBeInstanceOf(ServiceFailure)
    await expect(fileOf(answer("{}", "application/problem+json"))).rejects.toBeInstanceOf(ServiceFailure)
    expect(await (await fileOf(answer("[]", "application/json"), "application/json;charset=utf-8")).text()).toBe("[]")
    expect(clicks).toEqual([])
  })

  test("another site's link opens there, since the page can't read its answer", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    await saveDownload("https://storage.example/orders.csv?signature=x", { fetch })
    expect(fetch).not.toHaveBeenCalled()
    expect(clicks).toEqual([{ href: "https://storage.example/orders.csv?signature=x", download: "", target: "_blank" }])
  })
})
