import { afterEach, describe, expect, test, vi } from "vitest"

import { contentDisposition } from "../../src/upload/request.ts"
import { createSession, ErrorReason, HttpMethod } from "../../src/index.ts"
import { createUploadTracker, isRecord } from "../../src/entry/blocks.ts"
import {
  defineUpload,
  inlineTransport,
  multipartTransport,
  rawTransport,
  signedPostTransport,
  signedUrlTransport,
  UploadIssueCode,
  UploadTransportKind,
  type InlineFile,
  type UploadTransport,
} from "../../src/entry/files.ts"
import { InlineEncoding } from "../../src/upload/transport.ts"
import { JobState } from "../../src/entry/live.ts"
import { FakeFailure, fakeXhr, type FakeAnswer, type SentRequest } from "./fake-xhr.ts"

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

const noDelay = { delay: () => 0 }
const session = { ...createSession({ user: { id: "u1" } }), token: () => Promise.resolve("t0k3n") }
const bytes = (size: number, name = "video.mp4", type = "video/mp4") =>
  new File([new Uint8Array(size).map((_value, index) => index % 251)], name, { type })

function stub(answer: (request: SentRequest, index: number) => FakeAnswer) {
  const fake = fakeXhr(answer)
  vi.stubGlobal("XMLHttpRequest", fake.FakeXhr)
  return fake.sent
}

async function sendOne<Ref>(transport: UploadTransport<Ref>, file: File, options: { retry?: false } = {}) {
  const queue = defineUpload({ transport, retry: options.retry ?? noDelay }).open({ session })
  const progress: number[] = []
  queue.subscribe(() => {
    const item = queue.getSnapshot().items[0]
    if (item?.status === JobState.running) progress.push(item.loaded)
  })
  queue.add([file])
  const snapshot = await queue.idle()
  return { item: snapshot.items[0]!, progress, queue }
}

function formOf(body: unknown) {
  if (!(body instanceof FormData)) throw new TypeError("Not a form.")
  return body
}

const blobText = (body: unknown) => (body instanceof Blob ? body.text() : Promise.resolve(String(body)))

describe("signed URL PUT", () => {
  test("puts the raw file with its type and the signed headers, never the session, and confirms with complete", async () => {
    const sent = stub(() => ({ status: 200, body: { etag: "e1" }, progress: [40, 100] }))
    const transport = signedUrlTransport({
      sign: (file) =>
        Promise.resolve({
          url: "https://bucket.s3.test/uploads/a.pdf?X-Amz-Signature=s",
          headers: { "Content-Type": "application/pdf", "x-amz-acl": "private" },
          ref: `uploads/${file.name}`,
        }),
      complete: (target, { response }) => `${target.ref}#${isRecord(response.body) ? String(response.body.etag) : ""}`,
    })
    expect(transport.kind).toBe(UploadTransportKind.signedUrl)
    const { item, progress } = await sendOne(transport, bytes(10, "a.pdf", "application/octet-stream"))
    expect(item.ref).toBe("uploads/a.pdf#e1")
    expect(progress).toContain(40)
    expect(sent[0]).toMatchObject({
      method: HttpMethod.put,
      url: "https://bucket.s3.test/uploads/a.pdf?X-Amz-Signature=s",
    })
    expect(sent[0]?.headers).toEqual({ "content-type": "application/pdf", "x-amz-acl": "private" })
    expect(sent[0]?.body).toBeInstanceOf(File)
  })

  test("adds Azure's x-ms-blob-type for a blob.core.windows.net SAS URL", async () => {
    const sent = stub(() => ({ status: 201 }))
    const { item } = await sendOne(
      {
        kind: UploadTransportKind.signedUrl,
        sign: () => Promise.resolve({ url: "https://acct.blob.core.windows.net/c/a.pdf?sv=1&sig=x", ref: "a.pdf" }),
      },
      bytes(4, "a.pdf", "application/pdf"),
    )
    expect(item.ref).toBe("a.pdf")
    expect(sent[0]?.headers).toEqual({ "content-type": "application/pdf", "x-ms-blob-type": "BlockBlob" })
  })

  test("a refused PUT fails the file after its retries; cancelling aborts it", async () => {
    stub(() => ({ status: 403, body: "<Error><Code>AccessDenied</Code></Error>" }))
    const transport = signedUrlTransport({ sign: () => Promise.resolve({ url: "https://bucket.test/a", ref: "a" }) })
    const { item } = await sendOne(transport, bytes(4))
    expect(item.status).toBe(JobState.failed)
    expect(item.error?.reason).toBe(ErrorReason.forbidden)

    stub(() => FakeFailure.hang)
    const queue = defineUpload({ transport }).open({ session })
    queue.add([bytes(4)])
    await vi.waitFor(() => expect(queue.getSnapshot().items[0]?.status).toBe(JobState.running))
    await new Promise((resolve) => setTimeout(resolve, 0))
    queue.cancel(queue.getSnapshot().items[0]!.id)
    expect((await queue.idle()).items[0]?.status).toBe(JobState.cancelled)
  })
})

describe("presigned POST", () => {
  test("posts the policy's fields before the file, without the session", async () => {
    const sent = stub(() => ({ status: 204 }))
    const transport = signedPostTransport({
      sign: (file) =>
        Promise.resolve({
          url: "https://bucket.s3.test/",
          fields: { key: `tmp/${file.name}`, Policy: "p", "X-Amz-Signature": "s", "Content-Type": file.type },
          ref: `tmp/${file.name}`,
        }),
    })
    const { item } = await sendOne(transport, bytes(5, "a.pdf", "application/pdf"))
    expect(item.ref).toBe("tmp/a.pdf")
    expect(sent[0]?.method).toBe(HttpMethod.post)
    expect(sent[0]?.headers.authorization).toBeUndefined()
    expect([...formOf(sent[0]?.body).keys()]).toEqual(["key", "Policy", "X-Amz-Signature", "Content-Type", "file"])
  })

  test("a literal object of the kind works without the factory", async () => {
    stub(() => ({ status: 201 }))
    const { item } = await sendOne(
      {
        kind: UploadTransportKind.signedPost,
        sign: () => Promise.resolve({ url: "https://b.test/", fields: {}, field: "upload", ref: 1 }),
      },
      bytes(2),
    )
    expect(item.ref).toBe(1)
  })
})

describe("multipart and raw to the backend", () => {
  test("multipart sends a JSON part for @RequestPart, the target to fields, and PUT when asked", async () => {
    const sent = stub(() => ({ status: 200, body: { id: 9 } }))
    const queue = defineUpload({
      transport: multipartTransport({
        url: (_file, id) => `/api/products/${String(id)}/files`,
        method: HttpMethod.put,
        fields: (file, id) => ({ meta: { json: { product: id, name: file.name } }, note: "x" }),
        headers: (_context, file) => ({ "x-file-size": String(file.size) }),
        read: (body) => (isRecord(body) ? Number(body.id) : 0),
      }),
    }).open({ session, target: 7 })
    queue.add([bytes(3, "a.pdf")])
    expect((await queue.idle()).refs).toEqual([9])
    expect(sent[0]).toMatchObject({ method: HttpMethod.put, url: "/api/products/7/files" })
    expect(sent[0]?.headers).toMatchObject({ authorization: "Bearer t0k3n", "x-file-size": "3" })
    const form = formOf(sent[0]?.body)
    const meta = form.get("meta")
    expect(meta instanceof Blob ? meta.type : meta).toBe("application/json")
    expect(JSON.parse(await blobText(meta))).toEqual({ product: 7, name: "a.pdf" })
    expect([...form.keys()]).toEqual(["meta", "note", "file"])
  })

  test("raw names the file through headers(context, file)", async () => {
    const sent = stub(() => ({ status: 201, body: { key: "k" } }))
    const { item } = await sendOne(
      rawTransport({
        url: "/api/files",
        headers: (_context, file) => ({ "content-disposition": contentDisposition(file.name) }),
        read: (body) => (isRecord(body) ? String(body.key) : ""),
      }),
      bytes(3, "informe (q3).pdf", "application/pdf"),
    )
    expect(item.ref).toBe("k")
    expect(sent[0]?.headers["content-disposition"]).toBe("attachment; filename*=UTF-8''informe%20%28q3%29.pdf")
  })
})

describe("inline", () => {
  test("reads the file into a data URL or base64, with progress, and refuses one over maxSize", async () => {
    const asUrl = await sendOne(
      inlineTransport({ encoding: InlineEncoding.dataUrl }),
      new File(["hola"], "a.txt", { type: "text/plain" }),
    )
    expect(asUrl.item.ref).toBe(`data:text/plain;base64,${btoa("hola")}`)

    const as64 = await sendOne(
      inlineTransport({ encoding: InlineEncoding.base64 }),
      new File(["hola"], "a.txt", { type: "text/plain" }),
    )
    expect(as64.item.ref).toEqual({
      name: "a.txt",
      type: "text/plain",
      size: 4,
      data: btoa("hola"),
    } satisfies InlineFile)

    const inline = inlineTransport({ encoding: InlineEncoding.dataUrl, maxSize: 3 })
    const { rejected } = defineUpload({ transport: inline })
      .open()
      .add([new File(["hola"], "a.txt")])
    expect(rejected).toMatchObject([{ code: UploadIssueCode.size, file: "a.txt" }])

    const queue = defineUpload({ transport: inline, maxSize: 100 }).open()
    queue.add([new File(["hola"], "b.txt")])
    const refused = (await queue.idle()).items[0]
    expect(refused?.status).toBe(JobState.failed)
    expect(refused?.error?.reason).toBe(ErrorReason.validation)
    expect(refused?.attempts).toBe(1)
  })
})

describe("remove", () => {
  test("upload.remove calls the transport's remove with a request that carries the session", async () => {
    const sent = stub(() => ({ status: 204 }))
    const removed: unknown[] = []
    const upload = defineUpload({
      transport: rawTransport({
        url: "/api/files",
        read: () => "k",
        remove: async (ref, { request }) => {
          removed.push(ref)
          await request({ method: HttpMethod.delete, url: `/api/files/${String(ref)}` })
        },
      }),
    })
    expect(await upload.remove("k1", { session })).toBe(true)
    expect(removed).toEqual(["k1"])
    expect(sent[0]).toMatchObject({ method: HttpMethod.delete, url: "/api/files/k1" })
    expect(sent[0]?.headers.authorization).toBe("Bearer t0k3n")
    expect(await defineUpload({ transport: rawTransport({ url: "/x", read: () => 1 }) }).remove(1)).toBe(false)
  })

  test("the tracker removes what was dropped or discarded, never what was committed", async () => {
    const removed: unknown[] = []
    const upload = defineUpload<string>({
      transport: {
        kind: UploadTransportKind.custom,
        send: (file) => Promise.resolve(file.name),
        remove: (ref) => {
          removed.push(ref)
          return Promise.resolve()
        },
      },
    })
    const tracker = createUploadTracker()
    tracker.created(upload, "a")
    tracker.created(upload, "b")
    tracker.drop("a")
    tracker.drop("stored-before")
    tracker.commit()
    tracker.created(upload, "c")
    expect(tracker.size).toBe(1)
    tracker.discard()
    await vi.waitFor(() => expect(removed).toEqual(["a", "c"]))
    expect(tracker.size).toBe(0)
  })
})
