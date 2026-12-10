import { RotateCcwIcon } from "lucide-react"
import { useRef, useState } from "react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Conversation, ConversationMessage, type ConversationMessageStatus } from "@/components/ui/conversation"
import { ConversationActivity, type ConversationActivityState } from "@/components/ui/conversation-activity"
import { ConversationComposer, type ConversationComposerStatus } from "@/components/ui/conversation-composer"
import { ConversationMarkdown } from "@/components/ui/conversation-markdown"
import { ToolApproval, type ToolApprovalRequest, type ToolApprovalState } from "@/components/ui/tool-approval"

const Phase = {
  idle: "idle",
  proposing: "proposing",
  approval: "approval",
  answering: "answering",
  done: "done",
} as const

type Phase = (typeof Phase)[keyof typeof Phase]

type Reply = {
  id: string
  markdown: string
  shown: number
  status: ConversationMessageStatus
}

const question = "Why is CI slow today?"

const answer = `The **build cache** in \`.cache/build\` holds 2.4 GB of stale artifacts, so every job restores it first:

- Restore: 3 min 10 s
- Build: 1 min 40 s`

const suggestion = "Clear the stale build cache."

const proposal = `I'll delete \`.cache/build\`. That **can't be undone**, so it waits for your approval below.`

const approvedReply = `Done: **2.4 GB** freed. The next run skips the restore and should finish in about *2 minutes*.`

const rejectedReply = `Okay, I left the cache as it is. Nothing was deleted.`

const request: ToolApprovalRequest = {
  id: "call-7",
  revision: "sha256:41ac",
  tool: { name: "files.delete", title: "Delete the build cache" },
  risk: {
    tone: "destructive",
    label: "Can't be undone",
    description: "The folder and everything in it is removed.",
  },
  argumentsJson: '{\n  "path": ".cache/build",\n  "recursive": true\n}',
  rows: [{ label: "Folder", value: ".cache/build" }],
}

const approvalText = {
  approve: "Delete",
  reject: "Keep it",
  arguments: "Exact arguments, as signed",
  summary: "Summary (the arguments below are what is signed)",
  changed: "The agent changed this request. Review it again before deciding.",
  reviewAgain: "Review again",
  approved: "Approved: the cache is deleted.",
  rejected: "Rejected: nothing was deleted.",
  expired: "This request expired.",
  superseded: "A newer request replaced this one.",
  error: "The decision didn't reach the agent. Try again.",
}

const toolState: Record<ToolApprovalState, ConversationActivityState> = {
  pending: "running",
  approved: "done",
  rejected: "cancelled",
  expired: "cancelled",
  superseded: "cancelled",
}

const STEP_MS = 45
const STEP_CHARS = 4

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

const interrupt = (reply: Reply | null) =>
  reply?.status === "streaming" ? { ...reply, status: "interrupted" as const } : reply

const assistantAvatar = (
  <Avatar size="sm">
    <AvatarFallback>AT</AvatarFallback>
  </Avatar>
)

export default function AgentChatDemo() {
  const [phase, setPhase] = useState<Phase>(Phase.idle)
  const [draft, setDraft] = useState(suggestion)
  const [sent, setSent] = useState<string | null>(null)
  const [first, setFirst] = useState<Reply | null>(null)
  const [second, setSecond] = useState<Reply | null>(null)
  const [decision, setDecision] = useState<ToolApprovalState>("pending")
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)

  const stream = (set: (update: (reply: Reply | null) => Reply | null) => void, reply: Reply, then: () => void) => {
    clearInterval(timer.current)
    if (reducedMotion()) {
      set(() => ({
        ...reply,
        shown: reply.markdown.length,
        status: "complete",
      }))
      then()
      return
    }
    set(() => reply)
    timer.current = setInterval(() => {
      set((current) => {
        if (!current) return current
        const shown = Math.min(current.markdown.length, current.shown + STEP_CHARS)
        if (shown < current.markdown.length) return { ...current, shown }
        clearInterval(timer.current)
        queueMicrotask(then)
        return { ...current, shown, status: "complete" }
      })
    }, STEP_MS)
  }

  const send = (text: string) => {
    setSent(text)
    setDecision("pending")
    setSecond(null)
    setPhase(Phase.proposing)
    stream(setFirst, { id: "proposal", markdown: proposal, shown: 0, status: "streaming" }, () =>
      setPhase(Phase.approval),
    )
  }

  const finish = (markdown: string) => {
    setPhase(Phase.answering)
    stream(setSecond, { id: "result", markdown, shown: 0, status: "streaming" }, () => setPhase(Phase.done))
  }

  const decide = (next: ToolApprovalState) =>
    new Promise<void>((done) => setTimeout(done, 400)).then(() => {
      setDecision(next)
      finish(next === "approved" ? approvedReply : rejectedReply)
    })

  const stop = () => {
    clearInterval(timer.current)
    setFirst(interrupt)
    setSecond(interrupt)
    if (phase === Phase.approval) setDecision("rejected")
    setPhase(Phase.done)
  }

  const reset = () => {
    clearInterval(timer.current)
    setPhase(Phase.idle)
    setDraft(suggestion)
    setSent(null)
    setFirst(null)
    setSecond(null)
    setDecision("pending")
  }

  const status: ConversationComposerStatus =
    phase === Phase.proposing || phase === Phase.approval || phase === Phase.answering ? "streaming" : "ready"
  const toolShown = first?.status === "complete"

  const replyMessage = (reply: Reply) => (
    <ConversationMessage
      key={reply.id}
      messageId={reply.id}
      from="assistant"
      author="Atlas"
      avatar={assistantAvatar}
      status={reply.status}
      statusText={reply.status === "interrupted" ? "Stopped" : undefined}
    >
      <ConversationMarkdown markdown={reply.markdown.slice(0, reply.shown)} streaming={reply.status === "streaming"} />
    </ConversationMessage>
  )

  return (
    <div className="flex size-full min-w-0 flex-col gap-items">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-surface border bg-background">
        <Conversation
          label="Thread with Atlas"
          composer={
            <ConversationComposer
              value={draft}
              onValueChange={setDraft}
              onSend={send}
              status={status}
              onStop={stop}
              disabled={phase === Phase.done}
              placeholder="Ask Atlas"
            />
          }
        >
          <ConversationMessage messageId="question" from="user">
            {question}
          </ConversationMessage>
          <ConversationMessage messageId="answer" from="assistant" author="Atlas" avatar={assistantAvatar}>
            <ConversationMarkdown markdown={answer} />
          </ConversationMessage>
          {sent !== null && (
            <ConversationMessage messageId="request" from="user">
              {sent}
            </ConversationMessage>
          )}
          {first !== null && replyMessage(first)}
          {toolShown && (
            <ConversationActivity kind="tool" state={toolState[decision]} title="files.delete" detail=".cache/build" />
          )}
          {toolShown && (
            <ToolApproval
              request={request}
              state={decision}
              onApprove={() => decide("approved")}
              onReject={() => decide("rejected")}
              text={approvalText}
              headingLevel={4}
              className="rounded-surface border bg-card p-inset-surface"
            />
          )}
          {second !== null && replyMessage(second)}
        </Conversation>
      </div>
      <Button variant="outline" size="sm" className="self-start" disabled={phase === Phase.idle} onClick={reset}>
        <RotateCcwIcon />
        Replay the conversation
      </Button>
    </div>
  )
}
