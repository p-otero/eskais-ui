import { afterEach, describe, expect, test, vi } from "vitest"

import enCatalog from "../../locales/en.json"
import es from "../../locales/es.json"
import {
  createSession,
  defineErrors,
  defineLocale,
  ErrorReason,
  ServiceFailure,
  serviceError,
  ServiceErrorKind,
} from "../../src/index.ts"
import { defineUpload, UploadIssueCode, UploadTransportKind, type UploadSendContext } from "../../src/entry/files.ts"
import { fileSizeText, isRecord } from "../../src/entry/blocks.ts"
import { JobState } from "../../src/entry/live.ts"
import { uploadedFileOf } from "../../src/upload/upload.ts"
import { isText } from "../../src/core/guards.ts"
import { FakeFailure, fakeXhr } from "./fake-xhr.ts"
import { allowed, denied } from "../decisions.ts"

afterEach(() => {
  vi.unstubAllGlobals()
})

const pdf = (name = "factura.pdf", size = 10) => new File(["x".repeat(size)], name, { type: "application/pdf" })
const noDelay = { delay: () => 0 }
const stored = (file: File) => ({ name: file.name, url: `https://files.test/${file.name}` })

describe("defineUpload's check", () => {
  const upload = defineUpload({
    accept: [".pdf", "image/*"],
    maxSize: 1_000_000,
    maxFiles: 2,
    validate: (file) => (file.name.startsWith("draft") ? { allowed: false, reason: "No drafts, please." } : true),
    transport: { kind: UploadTransportKind.custom, send: (file) => Promise.resolve(stored(file)) },
  })

  test("leaves out files by type, size, count and validate, with a reason each", () => {
    const big = new File([new Uint8Array(1_200_000)], "big.pdf", { type: "application/pdf" })
    const result = upload.partition(
      [
        pdf(),
        new File(["x"], "virus.exe"),
        big,
        new File(["x"], "draft.png", { type: "image/png" }),
        pdf("b.pdf"),
        pdf("c.pdf"),
      ],
      { locale: defineLocale("en", { base: enCatalog }) },
    )
    expect(result.accepted.map((file) => file.name)).toEqual(["factura.pdf", "b.pdf"])
    expect(result.rejected).toEqual([
      { code: UploadIssueCode.type, file: "virus.exe", message: "virus.exe isn't a type of file this takes." },
      { code: UploadIssueCode.size, file: "big.pdf", message: "big.pdf is larger than 1 MB." },
      { code: UploadIssueCode.invalid, file: "draft.png", message: "No drafts, please." },
      { code: UploadIssueCode.count, file: "c.pdf", message: "c.pdf wasn't added: up to 2 files." },
    ])
    expect(upload.partition([pdf()], { existing: 2 }).rejected[0]?.code).toBe(UploadIssueCode.count)
  })

  test("words the issues in the locale's language", () => {
    const locale = defineLocale("es", { messages: es })
    const result = upload.partition([new File(["x"], "virus.exe"), pdf("a.pdf")], { locale, existing: 2 })
    expect(result.rejected.map((issue) => issue.message)).toEqual([
      "virus.exe no es un tipo de archivo admitido.",
      "a.pdf no se ha añadido: como máximo 2 archivos.",
    ])
    expect(fileSizeText(5_000_000, "es")).toBe("5 MB")
    expect(fileSizeText(1_500, "en")).toBe("1.5 kB")
  })

  test("reads a stored reference as a file", () => {
    expect(uploadedFileOf("https://cdn.test/a/factura%201.pdf?sig=1")).toEqual({
      name: "factura 1.pdf",
      url: "https://cdn.test/a/factura%201.pdf?sig=1",
    })
    expect(uploadedFileOf({ path: "invoices/7.pdf", size: 3, contentType: "application/pdf" })).toEqual({
      name: "7.pdf",
      size: 3,
      type: "application/pdf",
    })
    const own = defineUpload({
      transport: { kind: UploadTransportKind.custom, send: () => Promise.resolve("x") },
      describe: (ref) => ({ name: `Mine ${ref}` }),
    })
    expect(own.describe("x")).toEqual({ name: "Mine x" })
  })
})

describe("an upload queue", () => {
  test("sends a few at a time with progress, and keeps the references in order", async () => {
    let running = 0
    let most = 0
    const upload = defineUpload({
      concurrency: 2,
      transport: {
        kind: UploadTransportKind.custom,
        send: async (file, { onProgress }) => {
          running += 1
          most = Math.max(most, running)
          onProgress(5, 10)
          await new Promise((resolve) => setTimeout(resolve, 5))
          onProgress(10, 10)
          running -= 1
          return stored(file)
        },
      },
    })
    const done = vi.fn()
    const queue = upload.open({ onSuccess: done })
    const seen = new Set<number>()
    queue.subscribe(() => {
      for (const item of queue.getSnapshot().items) seen.add(item.progress)
    })
    queue.add([pdf("a.pdf"), pdf("b.pdf"), pdf("c.pdf")])
    expect(queue.getSnapshot().items.map((item) => item.status)).toEqual([
      JobState.running,
      JobState.running,
      JobState.queued,
    ])
    const settled = await queue.idle()
    expect(most).toBe(2)
    expect(seen.has(0.5)).toBe(true)
    expect(settled.refs.map((ref) => ref.name)).toEqual(["a.pdf", "b.pdf", "c.pdf"])
    expect(settled.items.every((item) => item.status === JobState.done && item.progress === 1)).toBe(true)
    expect(done).toHaveBeenCalledTimes(3)
  })

  test("retries a failure with backoff and one idempotency key, and gives up on what retrying can't fix", async () => {
    const keys: (string | undefined)[] = []
    let calls = 0
    const send = vi.fn((file: File, context: UploadSendContext) => {
      keys.push(context.idempotencyKey)
      calls += 1
      if (file.name === "denied.pdf")
        return Promise.reject(new ServiceFailure(serviceError(ServiceErrorKind.forbidden, "No", { status: 403 })))
      if (calls < 3) return Promise.reject(new ServiceFailure(serviceError(ServiceErrorKind.network, "offline")))
      return Promise.resolve(stored(file))
    })
    const upload = defineUpload({ retry: noDelay, transport: { kind: UploadTransportKind.custom, send } })
    const queue = upload.open({ locale: defineLocale("es", { messages: es }) })
    queue.add([pdf()])
    const first = await queue.idle()
    expect(first.items[0]).toMatchObject({ status: JobState.done, attempts: 1 })
    expect(new Set(keys).size).toBe(1)
    expect(keys).toHaveLength(3)
    queue.add([pdf("denied.pdf")])
    const second = await queue.idle()
    expect(second.items[1]).toMatchObject({ status: JobState.failed, message: "No tienes permiso para hacer esto." })
    expect(second.items[1]?.error?.reason).toBe(ErrorReason.forbidden)
    expect(send).toHaveBeenCalledTimes(4)
  })

  test("`retry: false` doesn't try again, and the app's errors classify and word the failure", async () => {
    const upload = defineUpload({
      retry: false,
      transport: {
        kind: UploadTransportKind.custom,
        send: () => Promise.reject(Object.assign(new Error("quota"), { code: "storage/quota-exceeded" })),
      },
    })
    const errors = defineErrors({
      adapters: [() => serviceError(ServiceErrorKind.server, "quota", { reason: ErrorReason.rateLimited })],
      reasons: { [ErrorReason.rateLimited]: { message: "Storage is full." } },
    })
    const queue = upload.open({ errors })
    queue.add([pdf()])
    const snapshot = await queue.idle()
    expect(snapshot.items[0]).toMatchObject({ status: JobState.failed, attempts: 1, message: "Storage is full." })
  })

  test("cancels, retries what was cancelled, and refuses what doesn't apply with why", async () => {
    const upload = defineUpload({
      transport: {
        kind: UploadTransportKind.custom,
        send: (file, { signal }) =>
          new Promise((resolve, reject) => {
            const timer = setTimeout(() => resolve(stored(file)), 30)
            signal.addEventListener("abort", () => {
              clearTimeout(timer)
              reject(new DOMException("Aborted", "AbortError"))
            })
          }),
      },
    })
    const queue = upload.open()
    queue.add([pdf()])
    const id = queue.getSnapshot().items[0]!.id
    expect(queue.retry(id)).toEqual(denied("factura.pdf hasn't failed or been cancelled"))
    expect(queue.cancel(id)).toEqual(allowed)
    expect((await queue.idle()).items[0]?.status).toBe(JobState.cancelled)
    expect(queue.cancel(id)).toEqual(denied("factura.pdf isn't waiting or uploading"))
    expect(queue.retry(id)).toEqual(allowed)
    const again = await queue.idle()
    expect(again.items[0]).toMatchObject({ status: JobState.done, attempts: 2 })
    expect(queue.remove("nope")).toEqual(denied('no file named "nope"'))
    expect(queue.remove(id)).toEqual(allowed)
    expect(queue.getSnapshot().items).toEqual([])
  })

  test("transforms before sending, and checks the size of what it made", async () => {
    const send = vi.fn((file: File) => Promise.resolve({ name: file.name, size: file.size }))
    const upload = defineUpload({
      maxSize: 100,
      accept: ["image/*"],
      transform: (file) => new Blob([file.name.startsWith("small") ? "tiny" : "x".repeat(500)], { type: "image/webp" }),
      transport: { kind: UploadTransportKind.custom, send },
    })
    const queue = upload.open()
    const photo = new File([new Uint8Array(5000)], "small.heic", { type: "image/heic" })
    expect(upload.partition([photo]).accepted).toHaveLength(1)
    queue.add([photo, new File([new Uint8Array(5000)], "huge.heic", { type: "image/heic" })])
    const snapshot = await queue.idle()
    expect(snapshot.items[0]).toMatchObject({ status: JobState.done, size: 4, ref: { name: "small.heic", size: 4 } })
    expect(snapshot.items[1]).toMatchObject({
      status: JobState.failed,
      message: `huge.heic is larger than ${fileSizeText(100)}.`,
    })
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0]?.[0].type).toBe("image/webp")
  })
})

describe("the transports", () => {
  test("multipart posts the file with its fields, the session's token and the key, and reads the reference", async () => {
    const { FakeXhr, sent } = fakeXhr(() => ({
      status: 201,
      body: { id: "f1", url: "/files/f1" },
      progress: [40, 100],
    }))
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const upload = defineUpload({
      transport: {
        kind: UploadTransportKind.multipart,
        url: (file) => `/api/files?name=${encodeURIComponent(file.name)}`,
        field: "document",
        fields: () => ({ folder: "invoices" }),
        read: (body) => (isRecord(body) && isText(body.id) ? body.id : ""),
      },
    })
    const session = { ...createSession({ user: { id: "u1" } }), token: () => Promise.resolve("t0k3n") }
    const queue = upload.open({ session })
    const loaded = new Set<number>()
    queue.subscribe(() => loaded.add(queue.getSnapshot().items[0]?.loaded ?? -1))
    queue.add([pdf()])
    const snapshot = await queue.idle()
    expect(snapshot.refs).toEqual(["f1"])
    expect(loaded.has(40)).toBe(true)
    const [request] = sent
    expect(request).toMatchObject({ method: "POST", url: "/api/files?name=factura.pdf" })
    expect(request?.headers.authorization).toBe("Bearer t0k3n")
    expect(request?.headers["idempotency-key"]).toMatch(/^[\da-f-]{36}$/u)
    const form = request?.body
    if (!(form instanceof FormData)) throw new Error("The request didn't send a form.")
    expect(form.get("folder")).toBe("invoices")
    const sentFile = form.get("document")
    expect(sentFile instanceof File ? sentFile.name : sentFile).toBe("factura.pdf")
  })

  test("a signed URL is asked for, then the file is PUT there; a 500 retries and a 403 doesn't", async () => {
    const { FakeXhr, sent } = fakeXhr((request, index) => {
      if (request.url.includes("denied")) return { status: 403, body: { message: "Expired signature" } }
      return index === 0 ? { status: 503 } : { status: 200 }
    })
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const sign = vi.fn((file: File) =>
      Promise.resolve({
        url: `https://bucket.test/${file.name}?sig=1`,
        headers: { "x-amz-acl": "private" },
        ref: `invoices/${file.name}`,
      }),
    )
    const upload = defineUpload({ retry: noDelay, transport: { kind: UploadTransportKind.signedUrl, sign } })
    const queue = upload.open()
    queue.add([pdf()])
    expect((await queue.idle()).refs).toEqual(["invoices/factura.pdf"])
    expect(sent.map((request) => request.method)).toEqual(["PUT", "PUT"])
    expect(sent[1]?.headers).toMatchObject({ "content-type": "application/pdf", "x-amz-acl": "private" })
    expect(sign).toHaveBeenCalledTimes(2)
    queue.add([pdf("denied.pdf")])
    const failed = (await queue.idle()).items[1]
    expect(failed).toMatchObject({ status: JobState.failed, attempts: 1 })
    expect(failed?.error?.status).toBe(403)
  })

  test("a network error and a cancel through XMLHttpRequest", async () => {
    const { FakeXhr } = fakeXhr((request) => (request.url.endsWith("hang") ? FakeFailure.hang : FakeFailure.network))
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const upload = defineUpload({
      retry: false,
      transport: { kind: UploadTransportKind.multipart, url: (file) => `/api/${file.name}`, read: () => "" },
    })
    const queue = upload.open()
    queue.add([pdf("down"), pdf("hang")])
    await vi.waitFor(() => expect(queue.getSnapshot().items[0]?.status).toBe(JobState.failed))
    expect(queue.getSnapshot().items[0]?.error?.reason).toBe(ErrorReason.network)
    const hanging = queue.getSnapshot().items[1]!
    expect(hanging.status).toBe(JobState.running)
    queue.cancel(hanging.id)
    expect((await queue.idle()).items[1]?.status).toBe(JobState.cancelled)
  })
  test("raw sends the bytes with their type to the record's URL and reads the updated record", async () => {
    const product = { id: 7, sku: "WN-M6", imageUrl: "/api/products/7/image?v=2", version: 1 }
    const { FakeXhr, sent } = fakeXhr(() => ({ status: 200, body: product }))
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const upload = defineUpload({
      accept: ["image/png", "image/jpeg", "image/webp"],
      maxSize: 2_000_000,
      transport: {
        kind: UploadTransportKind.raw,
        url: (_file, target) => `/api/products/${String(target)}/image`,
        read: (body) => (isRecord(body) ? body : {}),
      },
    })
    const session = { ...createSession({ user: {} }), token: () => Promise.resolve("t0k3n") }
    const queue = upload.open({ session, target: 7 })
    const image = new File(["png"], "wing-nut.png", { type: "image/png" })
    queue.add([image])
    queue.configure({ session, target: 8 })
    const snapshot = await queue.idle()
    expect(snapshot.refs).toEqual([product])
    const [request] = sent
    expect(request).toMatchObject({ method: "PUT", url: "/api/products/7/image" })
    expect(request?.headers["content-type"]).toBe("image/png")
    expect(request?.headers.authorization).toBe("Bearer t0k3n")
    expect(request?.body).toBe(image)
  })

  test("raw takes another method, and a 415 fails the file with the server's words", async () => {
    const { FakeXhr, sent } = fakeXhr(() => ({ status: 415, body: { message: "Image must be PNG, JPEG or WebP." } }))
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const upload = defineUpload({
      retry: false,
      transport: { kind: UploadTransportKind.raw, url: "/api/avatar", method: "POST", read: () => "" },
    })
    const queue = upload.open()
    queue.add([new File(["gif"], "a.gif", { type: "image/gif" })])
    const snapshot = await queue.idle()
    expect(sent[0]?.method).toBe("POST")
    expect(snapshot.items[0]?.status).toBe(JobState.failed)
    expect(snapshot.items[0]?.error?.message).toBe("Image must be PNG, JPEG or WebP.")
  })
})
