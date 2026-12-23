import { afterEach, describe, expect, test, vi } from "vitest"

import { ChunkProtocol } from "../../src/upload/transport.ts"
import {
  chunkedTransport,
  defineUpload,
  localResumeStore,
  tusTransport,
  type UploadTransport,
} from "../../src/entry/files.ts"
import { createSession, HttpMethod } from "../../src/index.ts"
import { isRecord } from "../../src/entry/blocks.ts"
import { JobState } from "../../src/entry/live.ts"
import { UploadMethod } from "../../src/upload/request.ts"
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

const blobText = (body: unknown) => (body instanceof Blob ? body.text() : Promise.resolve(String(body)))

const s3 = (calls: string[]) =>
  chunkedTransport({
    protocol: ChunkProtocol.s3,
    partSize: 4,
    start: () => {
      calls.push("start")
      return Promise.resolve({ uploadId: "u1", key: "big.mp4" })
    },
    signPart: (opened, part) => ({
      url: `https://bucket.test/${opened.key}?uploadId=${opened.uploadId}&partNumber=${String(part.number)}`,
    }),
    complete: (opened, { parts }) => {
      calls.push(`complete ${parts.map((part) => `${String(part.number)}:${part.etag ?? ""}`).join(",")}`)
      return opened.key
    },
    abort: () => {
      calls.push("abort")
    },
  })

describe("chunked", () => {
  test("S3: parts in parallel with their ETags, and a retry sends only the part that failed", async () => {
    let failedOnce = false
    const sent = stub((request) => {
      const part = /partNumber=(\d+)/u.exec(request.url)?.[1] ?? ""
      if (part === "2" && !failedOnce) {
        failedOnce = true
        return { status: 503 }
      }
      return { status: 200, headers: { ETag: `"e${part}"` }, progress: [2, 4] }
    })
    const calls: string[] = []
    const { item, progress } = await sendOne(s3(calls), bytes(10))
    expect(item.status).toBe(JobState.done)
    expect(item.ref).toBe("big.mp4")
    expect(calls).toEqual(["start", 'complete 1:"e1",2:"e2",3:"e3"'])
    expect(sent.map((request) => /partNumber=(\d+)/u.exec(request.url)?.[1])).toEqual(["1", "2", "3", "2"])
    expect(await blobText(sent[2]?.body)).toHaveLength(2)
    expect(Math.max(...progress)).toBeLessThanOrEqual(10)
  })

  test("S3: cancelling aborts the multipart upload and forgets it", async () => {
    stub(() => FakeFailure.hang)
    const calls: string[] = []
    const queue = defineUpload({ transport: s3(calls) }).open({ session })
    queue.add([bytes(10)])
    await vi.waitFor(() => expect(calls).toEqual(["start"]))
    await new Promise((resolve) => setTimeout(resolve, 0))
    queue.cancel(queue.getSnapshot().items[0]!.id)
    await queue.idle()
    await vi.waitFor(() => expect(calls).toEqual(["start", "abort"]))
  })

  test("S3: with a resume store, the same file picked again after a reload sends only what's missing", async () => {
    const store = localResumeStore("test:")
    const file = bytes(10)
    const calls: string[] = []
    stub((request) =>
      request.url.includes("partNumber=3") ? FakeFailure.network : { status: 200, headers: { etag: "e" } },
    )
    const before = defineUpload({ transport: s3(calls), resume: store, retry: false }).open({ session })
    before.add([file])
    expect((await before.idle()).items[0]?.status).toBe(JobState.failed)

    const resumed = stub(() => ({ status: 200, headers: { etag: "e" } }))
    const after = defineUpload({ transport: s3(calls), resume: store }).open({ session })
    after.add([file])
    expect((await after.idle()).refs).toEqual(["big.mp4"])
    expect(resumed.map((request) => /partNumber=(\d+)/u.exec(request.url)?.[1])).toEqual(["3"])
    expect(calls).toEqual(["start", "complete 1:e,2:e,3:e"])
    expect(localStorage.length).toBe(0)
  })

  test("GCS resumable: Content-Range chunks of 256 KiB, 308 to go on, and a retry asks the session where it stopped", async () => {
    const size = 600 * 1024
    let dropped = false
    const sent = stub((request, index) => {
      const range = request.headers["content-range"] ?? ""
      if (range.startsWith("bytes */")) return { status: 308, headers: { Range: "bytes=0-262143" } }
      const end = Number(/-(\d+)\//u.exec(range)?.[1])
      if (index === 1 && !dropped) {
        dropped = true
        return FakeFailure.network
      }
      if (end + 1 < size) return { status: 308, headers: { Range: `bytes=0-${String(end)}` } }
      return { status: 200, body: { name: "big.mp4", bucket: "b" } }
    })
    const transport = chunkedTransport({
      protocol: ChunkProtocol.gcsResumable,
      partSize: 200 * 1024,
      start: () => Promise.resolve({ url: "https://storage.googleapis.test/upload?upload_id=x" }),
      complete: (_session, { response }) => (isRecord(response?.body) ? String(response.body.name) : ""),
    })
    const { item } = await sendOne(transport, bytes(size))
    expect(item.ref).toBe("big.mp4")
    expect(sent.map((request) => request.headers["content-range"])).toEqual([
      "bytes 0-262143/614400",
      "bytes 262144-524287/614400",
      "bytes */614400",
      "bytes 262144-524287/614400",
      "bytes 524288-614399/614400",
    ])
    expect(sent.every((request) => request.headers.authorization === undefined)).toBe(true)
  })

  test("Azure: blocks with ids of one length, then the block list with the file's type", async () => {
    const sent = stub(() => ({ status: 201 }))
    const transport = chunkedTransport({
      protocol: ChunkProtocol.azureBlocks,
      partSize: 4,
      parallel: 1,
      start: () => Promise.resolve({ url: "https://acct.blob.core.windows.net/c/big.mp4?sv=1&sig=x" }),
      complete: () => "c/big.mp4",
    })
    const { item } = await sendOne(transport, bytes(10))
    expect(item.ref).toBe("c/big.mp4")
    const ids = sent.slice(0, 3).map((request) => new URL(request.url).searchParams.get("blockid"))
    expect(sent.slice(0, 3).every((request) => request.url.includes("comp=block&"))).toBe(true)
    expect(new Set(ids.map((id) => id?.length)).size).toBe(1)
    expect(sent[3]?.url).toBe("https://acct.blob.core.windows.net/c/big.mp4?sv=1&sig=x&comp=blocklist")
    expect(sent[3]?.headers["x-ms-blob-content-type"]).toBe("video/mp4")
    expect(String(sent[3]?.body)).toBe(
      `<?xml version="1.0" encoding="utf-8"?><BlockList>${ids.map((id) => `<Latest>${String(id)}</Latest>`).join("")}</BlockList>`,
    )
  })
})

describe("tus", () => {
  test("creates the upload with its length and metadata, patches from the offset, and resolves with its URL", async () => {
    const sent = stub((request): FakeAnswer => {
      if (request.method === HttpMethod.post) return { status: 201, headers: { Location: "/files/abc" } }
      return {
        status: 204,
        headers: {
          "Upload-Offset": String(
            Number(request.headers["upload-offset"]) + 4 > 10 ? 10 : Number(request.headers["upload-offset"]) + 4,
          ),
        },
      }
    })
    const { item } = await sendOne(
      tusTransport({ endpoint: "https://tus.test/files/", chunkSize: 4 }),
      bytes(10, "vídeo.mp4"),
    )
    expect(item.ref).toBe("https://tus.test/files/abc")
    expect(sent[0]?.headers).toMatchObject({
      "tus-resumable": "1.0.0",
      "upload-length": "10",
      "upload-metadata": `filename ${btoa("vÃ­deo.mp4")},filetype ${btoa("video/mp4")}`,
    })
    expect(sent.slice(1).map((request) => [request.method, request.headers["upload-offset"]])).toEqual([
      [HttpMethod.patch, "0"],
      [HttpMethod.patch, "4"],
      [HttpMethod.patch, "8"],
    ])
    expect(sent[1]?.headers["content-type"]).toBe("application/offset+octet-stream")
  })

  test("a retry asks the server's offset with HEAD and sends only the rest; cancel deletes the upload", async () => {
    let patches = 0
    const sent = stub((request): FakeAnswer => {
      if (request.method === HttpMethod.post)
        return { status: 201, headers: { Location: "https://tus.test/files/abc" } }
      if (request.method === UploadMethod.head) return { status: 200, headers: { "Upload-Offset": "4" } }
      patches += 1
      if (patches === 1) return FakeFailure.network
      return { status: 204, headers: { "Upload-Offset": "10" } }
    })
    const { item } = await sendOne(tusTransport({ endpoint: "https://tus.test/files" }), bytes(10))
    expect(item.status).toBe(JobState.done)
    expect(sent.map((request) => `${request.method} ${request.headers["upload-offset"] ?? ""}`)).toEqual([
      "POST ",
      "PATCH 0",
      "HEAD ",
      "PATCH 4",
    ])

    const hung = stub((request) =>
      request.method === HttpMethod.post
        ? { status: 201, headers: { Location: "https://tus.test/files/def" } }
        : request.method === HttpMethod.delete
          ? { status: 204 }
          : FakeFailure.hang,
    )
    const queue = defineUpload({ transport: tusTransport({ endpoint: "https://tus.test/files" }) }).open({ session })
    queue.add([bytes(10)])
    await vi.waitFor(() => expect(hung.some((request) => request.method === HttpMethod.patch)).toBe(true))
    queue.cancel(queue.getSnapshot().items[0]!.id)
    await queue.idle()
    await vi.waitFor(() =>
      expect(hung.at(-1)).toMatchObject({ method: HttpMethod.delete, url: "https://tus.test/files/def" }),
    )
  })
})
