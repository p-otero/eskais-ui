import { afterEach, describe, expect, test, vi } from "vitest"

import { createBackendClient } from "../../src/entry/auth.ts"
import { createSession, ServiceFailure } from "../../src/index.ts"
import { defineUpload, UploadTransportKind } from "../../src/entry/files.ts"
import { isRecord } from "../../src/entry/blocks.ts"
import { UploadAuth, uploadAuthFor, uploadRequest, type UploadRequest } from "../../src/upload/request.ts"
import { isText } from "../../src/core/guards.ts"
import { FakeFailure, fakeXhr, type FakeAnswer } from "./fake-xhr.ts"

afterEach(() => {
  vi.unstubAllGlobals()
})

const pdf = () => new File(["x"], "factura.pdf", { type: "application/pdf" })
const session = { ...createSession({ user: { id: "u1" } }), token: () => Promise.resolve("t0k3n") }

const cloudinary = (auth?: UploadAuth) =>
  defineUpload({
    transport: {
      kind: UploadTransportKind.multipart,
      url: "https://api.cloudinary.test/v1_1/demo/auto/upload",
      fields: () => ({ upload_preset: "unsigned" }),
      ...(auth === undefined ? {} : { auth }),
      read: (body) => (isRecord(body) && isText(body.public_id) ? body.public_id : ""),
    },
  })

describe("upload auth and the backend client", () => {
  test("the session's token and key go only to the app's own origin unless auth says otherwise", async () => {
    const { FakeXhr, sent } = fakeXhr(() => ({ status: 200, body: { public_id: "abc" } }))
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const third = cloudinary().open({ session })
    third.add([pdf()])
    expect((await third.idle()).refs).toEqual(["abc"])
    expect(sent[0]?.headers.authorization).toBeUndefined()
    expect(sent[0]?.headers["idempotency-key"]).toBeUndefined()

    const asked = cloudinary(UploadAuth.session).open({ session })
    asked.add([pdf()])
    await asked.idle()
    expect(sent[1]?.headers.authorization).toBe("Bearer t0k3n")

    const raw = defineUpload({
      transport: { kind: UploadTransportKind.raw, url: `${location.origin}/api/avatar`, read: () => "ok" },
    }).open({ session })
    raw.add([pdf()])
    await raw.idle()
    expect(sent[2]?.headers.authorization).toBe("Bearer t0k3n")

    expect(uploadAuthFor("/api/files")).toBe(UploadAuth.session)
    expect(uploadAuthFor("https://uploadthing.test/ingest")).toBe(UploadAuth.none)
    expect(uploadAuthFor("//uploadthing.test/ingest")).toBe(UploadAuth.none)
    const backend = createBackendClient({ baseUrl: "https://api.example.test/v1" })
    expect(uploadAuthFor("https://api.example.test/files", backend)).toBe(UploadAuth.session)
  })

  test("goes through the backend client: its base URL, headers and credentials", async () => {
    const product = { id: 7, imageUrl: "/img/7.png" }
    const { FakeXhr, sent } = fakeXhr(() => ({ status: 200, body: product }))
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const backend = createBackendClient({
      baseUrl: "https://api.example.test",
      credentials: "include",
      headers: () => ({ "x-xsrf-token": "csrf-1" }),
    })
    const upload = defineUpload({
      backend,
      transport: {
        kind: UploadTransportKind.raw,
        url: (_file, target) => `/api/products/${String(target)}/image`,
        read: (body) => (isRecord(body) ? body : {}),
      },
    })
    const queue = upload.open({ session, target: 7 })
    queue.add([new File(["png"], "a.png", { type: "image/png" })])
    expect((await queue.idle()).refs).toEqual([product])
    expect(sent[0]).toMatchObject({ url: "https://api.example.test/api/products/7/image", withCredentials: true })
    expect(sent[0]?.headers).toMatchObject({
      "x-xsrf-token": "csrf-1",
      authorization: "Bearer t0k3n",
      "content-type": "image/png",
    })
  })

  test("uploadRequest returns the status and headers, and takes a status it's told to", async () => {
    const answers: FakeAnswer[] = [
      { status: 200, headers: { ETag: '"part-1"' } },
      { status: 308, headers: { range: "bytes=0-99" } },
    ]
    const { FakeXhr, sent } = fakeXhr((_request, index) => answers[Math.min(index, 1)]!)
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const signal = new AbortController().signal
    const part = await uploadRequest(
      { method: "PUT", url: "https://bucket.test/key?partNumber=1", body: new Blob(["x"]) },
      { signal, session },
    )
    expect(part.status).toBe(200)
    expect(part.headers.get("etag")).toBe('"part-1"')
    expect(sent[0]?.headers.authorization).toBeUndefined()
    const chunk = await uploadRequest(
      { method: "PUT", url: "https://storage.test/session", body: new Blob(["x"]), accept: [308] },
      { signal },
    )
    expect(chunk.status).toBe(308)
    expect(chunk.headers.get("range")).toBe("bytes=0-99")
    await expect(
      uploadRequest({ method: "PUT", url: "https://storage.test/session", body: new Blob(["x"]) }, { signal }),
    ).rejects.toBeInstanceOf(ServiceFailure)
  })

  test("a request's own Authorization never goes with the session; its token replaces the backend client's", async () => {
    const { FakeXhr, sent } = fakeXhr(() => ({ status: 200, body: {} }))
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const backend = createBackendClient({
      baseUrl: "https://api.example.test",
      headers: () => ({ Authorization: "Basic YmFja2VuZA==" }),
    })
    const request: UploadRequest = {
      method: "PUT",
      url: "/api/files/1",
      body: new Blob(["x"]),
      headers: { Authorization: "Basic b3du" },
    }
    const signal = new AbortController().signal
    const named = (index: number) =>
      Object.entries(sent[index]?.headers ?? {}).flatMap(([name, value]) =>
        name.toLowerCase() === "authorization" ? [value] : [],
      )
    await uploadRequest(request, { signal, session, backend })
    expect(named(0)).toEqual(["Bearer t0k3n"])
    await uploadRequest(request, { signal, session: createSession({ user: { id: "u1" } }), backend })
    expect(named(1)).toEqual(["Basic YmFja2VuZA=="])
  })

  test("open gives a queue whose close cancels what's being sent; queue still works", async () => {
    const { FakeXhr } = fakeXhr(() => FakeFailure.hang)
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const upload = defineUpload({
      retry: false,
      transport: { kind: UploadTransportKind.raw, url: "/api/files", read: () => "" },
    })
    const queue = upload.open()
    queue.add([pdf()])
    expect(queue.getSnapshot().isPending).toBe(true)
    queue.close()
    expect((await queue.idle()).items).toEqual([])
    expect(upload.open().getSnapshot().items).toEqual([])
  })
})
