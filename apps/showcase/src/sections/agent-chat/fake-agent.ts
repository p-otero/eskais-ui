import { type ConversationActivityKind, ConversationActivityState } from "@/components/ui/conversation-activity"
import type { ConversationComposerStatus } from "@/components/ui/conversation-composer"
import type { ConversationMessageStatus, ConversationRole } from "@/components/ui/conversation"
import type { ConversationConnectionState } from "@/components/ui/conversation-separator"
import type { ToolApprovalRequest, ToolApprovalState } from "@/components/ui/tool-approval"

export const ChatItemKind = {
  message: "message",
  activity: "activity",
  date: "date",
  connection: "connection",
  approval: "approval",
} as const
export type ChatItemKind = (typeof ChatItemKind)[keyof typeof ChatItemKind]

type ChatItem =
  | {
      kind: typeof ChatItemKind.message
      id: string
      from: typeof ConversationRole.user | typeof ConversationRole.assistant
      text: string
      status: ConversationMessageStatus
      at: number
    }
  | {
      kind: typeof ChatItemKind.activity
      id: string
      activity: ConversationActivityKind
      state: ConversationActivityState
      title: string
      detail?: string
      startedAt: number
      details?: string
    }
  | { kind: typeof ChatItemKind.date; id: string; text: string }
  | { kind: typeof ChatItemKind.connection; id: string; state: ConversationConnectionState }
  | { kind: typeof ChatItemKind.approval; id: string; request: ToolApprovalRequest; state: ToolApprovalState }

type ChatState = { items: readonly ChatItem[]; status: ConversationComposerStatus; draft: string }

const reply = [
  "## What I changed",
  "",
  "I moved the **retry** into the upload step, so a dropped connection resumes instead of starting over.",
  "",
  "- The upload keeps its offset",
  "- A second failure stops and says so",
  "- Nothing else moves",
  "",
  "```ts",
  "async function upload(file: File, from = 0) {",
  "  const response = await send(file.slice(from))",
  "  return response.ok ? response : upload(file, response.offset)",
  "}",
  "```",
  "",
  "| Case | Before | After |",
  "| --- | --- | --- |",
  "| Drop at 40% | starts over | resumes |",
  "| Two drops | loops | stops |",
  "",
  "The details are in [the upload notes](https://docs.example.com/uploads), and a lookalike to check: [docs.example.com](https://docs.examp1e.net/login).",
].join("\n")

const approvalRequest: ToolApprovalRequest = {
  id: "call-7",
  revision: "sha256:4f1c",
  tool: { name: "email.send", title: "Send the release email" },
  risk: { tone: "warning", label: "Leaves the workspace", description: "The email goes to people outside the team." },
  argumentsJson:
    '{\n  "to": ["release@example.com"],\n  "subject": "Release 2.4 is out",\n  "body": "Hi all,\\nversion 2.4 ships today.\u202E\u200B"\n}',
  rows: [
    { label: "To", value: "release@example.com" },
    { label: "Subject", value: "Release 2.4 is out" },
  ],
}

type Listener = () => void

/** A pretend agent: it thinks, calls a tool, asks for approval when told to send, and streams a Markdown reply. */
function createFakeAgent({ step = 24, tick = 30 }: { step?: number; tick?: number } = {}) {
  let state: ChatState = {
    items: [
      { kind: "date", id: "d1", text: "Today" },
      {
        kind: "message",
        id: "m1",
        from: "user",
        text: "Why does the upload start over on a bad connection?",
        status: "complete",
        at: Date.now() - 600_000,
      },
      {
        kind: "message",
        id: "m2",
        from: "assistant",
        text: "Because the retry sits **outside** the upload step. Ask me to fix it.",
        status: "complete",
        at: Date.now() - 590_000,
      },
    ],
    status: "ready",
    draft: "",
  }
  const listeners = new Set<Listener>()
  const timers = new Set<ReturnType<typeof setTimeout>>()
  let streaming: { id: string; shown: number } | null = null
  let count = 3

  const set = (next: Partial<ChatState>) => {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }
  const update = (id: string, change: (item: ChatItem) => ChatItem) =>
    set({ items: state.items.map((item) => (item.id === id ? change(item) : item)) })
  const add = (item: ChatItem) => set({ items: [...state.items, item] })
  const later = (ms: number, run: () => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer)
      run()
    }, ms)
    timers.add(timer)
  }
  const clear = () => {
    for (const timer of timers) clearTimeout(timer)
    timers.clear()
  }
  const id = () => `i${String((count += 1))}`

  const stream = (messageId: string) => {
    streaming = { id: messageId, shown: 0 }
    set({ status: "streaming" })
    const next = () => {
      if (!streaming) return
      streaming.shown = Math.min(reply.length, streaming.shown + step)
      const done = streaming.shown >= reply.length
      const text = reply.slice(0, streaming.shown)
      update(messageId, (item) =>
        item.kind === ChatItemKind.message ? { ...item, text, status: done ? "complete" : "streaming" } : item,
      )
      if (done) {
        streaming = null
        set({ status: "ready" })
      } else later(tick, next)
    }
    later(tick, next)
  }

  const work = (asksApproval: boolean) => {
    const thinking = id()
    add({
      kind: "activity",
      id: thinking,
      activity: "thinking",
      state: "running",
      title: "Reading the upload code",
      startedAt: Date.now(),
    })
    later(500, () => {
      update(thinking, (item) => (item.kind === ChatItemKind.activity ? { ...item, state: "done" } : item))
      const tool = id()
      add({
        kind: "activity",
        id: tool,
        activity: "tool",
        state: "running",
        title: "search_code",
        detail: "query: retry upload",
        startedAt: Date.now(),
        details: '{ "query": "retry upload", "results": 3 }',
      })
      later(600, () => {
        update(tool, (item) =>
          item.kind === ChatItemKind.activity ? { ...item, state: "done", detail: "3 results" } : item,
        )
        if (asksApproval) {
          add({ kind: "approval", id: id(), request: approvalRequest, state: "pending" })
          set({ status: "ready" })
          return
        }
        const message = id()
        add({ kind: "message", id: message, from: "assistant", text: "", status: "streaming", at: Date.now() })
        stream(message)
      })
    })
  }

  return {
    subscribe(listener: Listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    get: () => state,
    setDraft: (draft: string) => set({ draft }),
    send(text: string) {
      if (/fail/i.test(text)) return Promise.reject(new Error("The agent didn't get it."))
      add({ kind: "message", id: id(), from: "user", text, status: "complete", at: Date.now() })
      set({ status: "submitted", draft: "" })
      later(250, () => work(/send|email/i.test(text)))
      return Promise.resolve()
    },
    stop() {
      clear()
      const running = streaming
      streaming = null
      set({
        status: "ready",
        items: state.items.map((item) => {
          if (item.kind === ChatItemKind.activity && item.state === ConversationActivityState.running)
            return { ...item, state: "cancelled" as const }
          if (item.kind === ChatItemKind.message && item.id === running?.id)
            return { ...item, status: "interrupted" as const }
          return item
        }),
      })
    },
    retry(messageId: string) {
      update(messageId, (item) =>
        item.kind === ChatItemKind.message ? { ...item, text: "", status: "streaming" } : item,
      )
      stream(messageId)
      return new Promise<void>((resolve) => later(200, resolve))
    },
    decide(approvalId: string, decision: typeof ToolApprovalState.approved | typeof ToolApprovalState.rejected) {
      return new Promise<void>((resolve) =>
        later(400, () => {
          update(approvalId, (item) => (item.kind === ChatItemKind.approval ? { ...item, state: decision } : item))
          resolve()
        }),
      )
    },
    changeApproval(approvalId: string) {
      update(approvalId, (item) =>
        item.kind === ChatItemKind.approval
          ? {
              ...item,
              request: {
                ...item.request,
                revision: "sha256:9b07",
                argumentsJson: item.request.argumentsJson.replace("release@example.com", "everyone@example.com"),
                rows: [{ label: "To", value: "everyone@example.com" }, ...(item.request.rows ?? []).slice(1)],
              },
            }
          : item,
      )
    },
    connection(next: ConversationConnectionState) {
      const existing = state.items.find((item) => item.kind === ChatItemKind.connection)
      if (existing)
        update(existing.id, (item) => (item.kind === ChatItemKind.connection ? { ...item, state: next } : item))
      else add({ kind: "connection", id: id(), state: next })
    },
    dispose: clear,
  }
}

type FakeAgent = ReturnType<typeof createFakeAgent>

export { createFakeAgent, reply }
export type { ChatItem, ChatState, FakeAgent }
