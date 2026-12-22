import { afterEach, describe, expect, test, vi } from "vitest"

import en from "../../locales/en.json"
import { backendSession, createBackendClient } from "../../src/entry/auth.ts"
import {
  createSession,
  defineErrors,
  defineLocale,
  ErrorMessage,
  ErrorReason,
  onSessionEnd,
  SessionEndReason,
} from "../../src/index.ts"
import { defineUpload, UploadTransportKind } from "../../src/entry/files.ts"
import { isRecord } from "../../src/entry/blocks.ts"
import { JobState } from "../../src/entry/live.ts"
import { isText } from "../../src/core/guards.ts"
import { fakeXhr, type FakeAnswer } from "./fake-xhr.ts"

const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  vi.unstubAllGlobals()
})

const pdf = () => new File(["x"], "contract.pdf", { type: "application/pdf" })
const english = defineLocale("en", { messages: en })

let token = "old"
const session = { ...createSession({ user: { id: "u1" } }), token: () => Promise.resolve(token) }

const avatar = () =>
  defineUpload({
    retry: false,
    backend: createBackendClient({ baseUrl: "https://api.example.test" }),
    transport: {
      kind: UploadTransportKind.raw,
      url: "/api/avatar",
      read: (body) => (isRecord(body) && isText(body.url) ? body.url : ""),
    },
  })

function answering(...answers: FakeAnswer[]) {
  const { FakeXhr, sent } = fakeXhr((_request, index) => answers[Math.min(index, answers.length - 1)]!)
  vi.stubGlobal("XMLHttpRequest", FakeXhr)
  return sent
}

describe("an upload and the session", () => {
  test.each([401, 419])(
    "a %i waits for the app's re-authentication and sends again with the new token",
    async (status) => {
      const sent = answering({ status }, { status: 200, body: { url: "/a.png" } })
      token = "old"
      const errors = defineErrors()
      const reauthenticate = vi.fn(() => {
        token = "new"
        return true
      })
      stops.push(errors.onReauthenticate(reauthenticate))
      const queue = avatar().open({ errors, session })
      queue.add([pdf()])
      const snapshot = await queue.idle()
      expect(snapshot.items[0]).toMatchObject({ status: JobState.done, ref: "/a.png" })
      expect(reauthenticate).toHaveBeenCalledOnce()
      expect(sent.map((request) => request.headers.authorization)).toEqual(["Bearer old", "Bearer new"])
    },
  )

  test("several files share one re-authentication", async () => {
    let signedIn = false
    const { FakeXhr } = fakeXhr(() => (signedIn ? { status: 200, body: { url: "/a.png" } } : { status: 401 }))
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const errors = defineErrors()
    const reauthenticate = vi.fn(async () => {
      await Promise.resolve()
      signedIn = true
      return true
    })
    stops.push(errors.onReauthenticate(reauthenticate))
    const queue = avatar().open({ errors, session })
    queue.add([pdf(), pdf(), pdf()])
    const snapshot = await queue.idle()
    expect(snapshot.items.map((item) => item.status)).toEqual([JobState.done, JobState.done, JobState.done])
    expect(reauthenticate).toHaveBeenCalledOnce()
  })

  test("an expired session ends it and opens the sign-in page, as any other call does", async () => {
    answering({ status: 401 })
    const ended: string[] = []
    stops.push(onSessionEnd((ending) => void ended.push(ending.reason)))
    window.history.replaceState(null, "", "/profile")
    const onExpired = vi.fn()
    const account = backendSession({ onExpired })
    const errors = defineErrors({ reauthenticate: account.reauthenticate })
    const queue = avatar().open({ errors, session, locale: english })
    queue.add([pdf()])
    const snapshot = await queue.idle()
    expect(snapshot.items[0]).toMatchObject({ status: JobState.failed, message: en.errors.unauthorized })
    expect(snapshot.items[0]?.error?.reason).toBe(ErrorReason.unauthorized)
    expect(ended).toEqual([SessionEndReason.expired])
    expect(onExpired).toHaveBeenCalledWith("/sign-in?next=%2Fprofile")
    window.history.replaceState(null, "", "/")
  })

  test("words a failure with the app's errors, the server's message included", async () => {
    answering({ status: 413, body: { detail: "Avatars are at most 2 MB." } })
    const catalog = avatar().open({ errors: defineErrors({ messageSource: ErrorMessage.catalog }), locale: english })
    catalog.add([pdf()])
    expect((await catalog.idle()).items[0]?.message).toBe(en.errors.server)

    const errors = defineErrors({ messageSource: ErrorMessage.server })
    const queue = avatar().open({ errors, locale: english })
    queue.add([pdf()])
    const snapshot = await queue.idle()
    expect(snapshot.items[0]).toMatchObject({ status: JobState.failed, message: "Avatars are at most 2 MB." })
  })

  test("the app's codes classify an upload's failure", async () => {
    answering({ status: 400, body: { code: "quota_exceeded", message: "Over quota." } })
    const errors = defineErrors({
      codes: { quota_exceeded: { reason: ErrorReason.rateLimited, message: "Storage is full." } },
    })
    const queue = avatar().open({ errors, locale: english })
    queue.add([pdf()])
    const item = (await queue.idle()).items[0]
    expect(item?.error?.reason).toBe(ErrorReason.rateLimited)
    expect(item?.message).toBe("Storage is full.")
  })
})
