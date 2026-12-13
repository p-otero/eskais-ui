export type SentRequest = {
  method: string
  url: string
  headers: Record<string, string>
  body: unknown
  withCredentials: boolean
}

export const FakeFailure = { network: "network-error", hang: "hang" } as const
export type FakeFailure = (typeof FakeFailure)[keyof typeof FakeFailure]

export type FakeAnswer =
  | { status: number; body?: unknown; progress?: readonly number[]; headers?: Readonly<Record<string, string>> }
  | FakeFailure

/** An `XMLHttpRequest` that answers from `answer`, reporting upload progress first; every request lands in `sent`. */
export function fakeXhr(answer: (request: SentRequest, index: number) => FakeAnswer) {
  const sent: SentRequest[] = []
  class FakeXhr extends EventTarget {
    readonly upload = new EventTarget()
    status = 0
    statusText = ""
    responseText = ""
    withCredentials = false
    private responseHeaders: Readonly<Record<string, string>> = {}
    private request: SentRequest = { method: "", url: "", headers: {}, body: undefined, withCredentials: false }
    private done = false

    open(method: string, url: string) {
      this.request = { method, url, headers: {}, body: undefined, withCredentials: false }
    }

    setRequestHeader(name: string, value: string) {
      this.request.headers[name.toLowerCase()] = value
    }

    send(body: unknown) {
      this.request.body = body
      this.request.withCredentials = this.withCredentials
      const index = sent.length
      sent.push(this.request)
      const reply = answer(this.request, index)
      queueMicrotask(() => {
        if (this.done || reply === FakeFailure.hang) return
        if (reply === FakeFailure.network) {
          this.done = true
          this.dispatchEvent(new Event("error"))
          return
        }
        const total = 100
        for (const loaded of reply.progress ?? [50, 100]) {
          const event = Object.assign(new Event("progress"), { loaded, total, lengthComputable: true })
          this.upload.dispatchEvent(event)
        }
        this.done = true
        this.status = reply.status
        this.responseHeaders = reply.headers ?? {}
        this.responseText = reply.body === undefined ? "" : JSON.stringify(reply.body)
        this.dispatchEvent(new Event("load"))
      })
    }

    getAllResponseHeaders() {
      return Object.entries(this.responseHeaders)
        .map(([name, value]) => `${name}: ${value}\r\n`)
        .join("")
    }

    abort() {
      if (this.done) return
      this.done = true
      this.dispatchEvent(new Event("abort"))
    }
  }
  return { FakeXhr, sent }
}
