import { useRef, useState } from "react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  Conversation,
  ConversationMessage,
  ConversationMessageStatus,
  ConversationRole,
} from "@/components/ui/conversation"
import { ConversationActivity } from "@/components/ui/conversation-activity"
import { ConversationComposer } from "@/components/ui/conversation-composer"
import { useNow } from "@/components/ui/relative-time"

type Message = {
  id: string
  from: typeof ConversationRole.user | typeof ConversationRole.assistant | typeof ConversationRole.system
  text: string
  at: number
  status?: ConversationMessageStatus
}

const minutesAgo = (minutes: number) => Date.now() - minutes * 60_000

const seed: Message[] = [
  { id: "m1", from: "system", text: "Atlas joined the thread", at: minutesAgo(30) },
  { id: "m2", from: "user", text: "Can you triage the failing checkout tests?", at: minutesAgo(29) },
  {
    id: "m3",
    from: "assistant",
    text: "Three fail on the coupon step. The fixture expects a 10% discount, the API now returns 12%.",
    at: minutesAgo(28),
  },
  { id: "m4", from: "user", text: "Update the fixture, not the API.", at: minutesAgo(20) },
  { id: "m5", from: "assistant", text: "Done. The fixture now reads 12% and all three pass.", at: minutesAgo(19) },
]

const reply =
  "Here is what changed: the coupon fixture, its snapshot, and a note in the changelog. Scroll up while this arrives and the thread stays where you are."

export default function ConversationDemo() {
  const [messages, setMessages] = useState(seed)
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const now = useNow()

  const [streamingId, setStreamingId] = useState<string | null>(null)

  const streamInto = (id: string) => {
    clearInterval(timer.current)
    const words = reply.split(" ")
    let shown = 0
    setStreamingId(id)
    timer.current = setInterval(() => {
      shown += 1
      const done = shown >= words.length
      if (done) {
        clearInterval(timer.current)
        setStreamingId(null)
      }
      setMessages((current) =>
        current.map((message) =>
          message.id === id
            ? { ...message, text: words.slice(0, shown).join(" "), status: done ? "complete" : "streaming" }
            : message,
        ),
      )
    }, 120)
  }

  const streamReply = () => {
    const id = `m${String(Date.now())}`
    setMessages((current) => [...current, { id, from: "assistant", text: "", at: Date.now(), status: "streaming" }])
    streamInto(id)
  }

  const stop = () => {
    clearInterval(timer.current)
    setMessages((current) =>
      current.map((message) => (message.id === streamingId ? { ...message, status: "interrupted" } : message)),
    )
    setStreamingId(null)
  }

  const send = (text: string) => {
    setMessages((current) => [...current, { id: `m${String(Date.now())}`, from: "user", text, at: Date.now() }])
    setTimeout(streamReply, 400)
  }

  return (
    <div className="flex w-full flex-col gap-items">
      <div className="h-112 overflow-hidden rounded-surface border border-border bg-card">
        <Conversation
          label="Thread with Atlas"
          composer={
            <ConversationComposer
              onSend={send}
              status={streamingId === null ? "ready" : "streaming"}
              onStop={stop}
              placeholder="Ask Atlas"
            />
          }
        >
          {messages.map((message) => (
            <ConversationMessage
              key={message.id}
              messageId={message.id}
              from={message.from}
              author={message.from === ConversationRole.assistant ? "Atlas" : undefined}
              avatar={
                message.from === ConversationRole.assistant ? (
                  <Avatar size="sm">
                    <AvatarFallback>AT</AvatarFallback>
                  </Avatar>
                ) : undefined
              }
              time={message.from === ConversationRole.system ? undefined : message.at}
              now={now}
              status={message.status}
              statusText={message.status === ConversationMessageStatus.interrupted ? "Stopped" : undefined}
              onRetry={() => streamInto(message.id)}
              labels={{ retry: "Try again" }}
            >
              {message.text}
            </ConversationMessage>
          ))}
          {streamingId === null ? null : (
            <ConversationActivity kind="thinking" state="running" title="Writing the reply" />
          )}
        </Conversation>
      </div>
      <Button variant="outline" className="self-start" onClick={streamReply}>
        Stream a reply
      </Button>
    </div>
  )
}
