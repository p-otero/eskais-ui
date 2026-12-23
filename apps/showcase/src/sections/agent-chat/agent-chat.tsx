import { useState } from "react"
import { BrainIcon, ListIcon, MessageSquareIcon, OctagonXIcon, WifiIcon, WifiOffIcon } from "lucide-react"

import { ConversationList, type ConversationListItem } from "@/components/conversation-list"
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
import { ConversationMarkdown } from "@/components/ui/conversation-markdown"
import { ConversationSeparator, ConversationConnectionState } from "@/components/ui/conversation-separator"
import { KillSwitch } from "@/components/ui/kill-switch"
import type { KillSwitchState } from "@/components/ui/kill-switch-primitive"
import { MemoryCard, type Memory } from "@/components/ui/memory-card"
import { MemoryForgetResult, type MemoryRelated } from "@/components/ui/memory-forget"
import { MobileNav, type MobileNavItem } from "@/components/ui/mobile-nav"
import { useNow } from "@/components/ui/relative-time"
import { ToolApproval } from "@/components/ui/tool-approval"
import { ToolApprovalState } from "@/components/ui/tool-approval-primitive"

import { type ChatItem, type FakeAgent, ChatItemKind } from "./fake-agent"
import { useFakeAgent } from "./use-fake-agent"

const params = new URLSearchParams(location.search)
const DemoView = { chat: "chat", threads: "threads", memory: "memory", stop: "stop" } as const
const view = params.get("view") ?? DemoView.chat
const fast = params.has("fast")

const views = [
  { id: DemoView.chat, label: "Chat", icon: <MessageSquareIcon /> },
  { id: DemoView.threads, label: "Threads", icon: <ListIcon /> },
  { id: DemoView.memory, label: "Memory", icon: <BrainIcon /> },
  { id: DemoView.stop, label: "Stop", icon: <OctagonXIcon /> },
]

const navItems: MobileNavItem[] = views.map((each) => ({
  label: each.label,
  icon: each.icon,
  href: `?demo=agent-chat&view=${each.id}${fast ? "&fast" : ""}`,
  current: each.id === view,
}))

const approvalText = {
  approve: "Approve",
  reject: "Reject",
  arguments: "Exact arguments, as signed",
  summary: "Summary (the arguments below are what is signed)",
  changed: "This request changed. Review it again before deciding.",
  reviewAgain: "Review again",
  approved: "Approved: the email is on its way.",
  rejected: "Rejected: nothing was sent.",
  expired: "This request expired.",
  superseded: "A newer request replaced this one.",
  error: "The decision didn't reach the agent. Try again.",
}

function ChatItemView({ item, agent, now }: { item: ChatItem; agent: FakeAgent; now: number }) {
  if (item.kind === ChatItemKind.date) return <ConversationSeparator kind="date">{item.text}</ConversationSeparator>
  if (item.kind === ChatItemKind.connection) {
    const words = { offline: "Offline: messages wait", reconnecting: "Reconnecting…", reconnected: "Back online" }
    return (
      <ConversationSeparator
        kind="connection"
        state={item.state}
        action={
          item.state === ConversationConnectionState.offline ? (
            <Button size="sm" variant="outline" onClick={() => agent.connection("reconnecting")}>
              Try now
            </Button>
          ) : undefined
        }
      >
        {words[item.state]}
      </ConversationSeparator>
    )
  }
  if (item.kind === ChatItemKind.activity) {
    return (
      <ConversationActivity
        kind={item.activity}
        state={item.state}
        title={item.title}
        detail={item.detail}
        startedAt={item.startedAt}
      >
        {item.details === undefined ? undefined : (
          <pre className="font-mono text-caption whitespace-pre-wrap">{item.details}</pre>
        )}
      </ConversationActivity>
    )
  }
  if (item.kind === ChatItemKind.approval) {
    return (
      <div className="flex flex-col gap-items rounded-surface border bg-card p-inset-surface">
        <ToolApproval
          request={item.request}
          state={item.state}
          headingLevel={2}
          text={approvalText}
          onApprove={() => agent.decide(item.id, "approved")}
          onReject={() => agent.decide(item.id, "rejected")}
        />
        {item.state === ToolApprovalState.pending && item.request.revision === "sha256:4f1c" ? (
          <Button variant="link" size="sm" className="self-start" onClick={() => agent.changeApproval(item.id)}>
            Change the request
          </Button>
        ) : null}
      </div>
    )
  }
  const assistant = item.from === ConversationRole.assistant
  return (
    <ConversationMessage
      messageId={item.id}
      from={item.from}
      author={assistant ? "Agent" : undefined}
      avatar={
        assistant ? (
          <Avatar size="sm">
            <AvatarFallback>AG</AvatarFallback>
          </Avatar>
        ) : undefined
      }
      time={Math.min(item.at, now)}
      now={now}
      status={item.status}
      statusText={
        item.status === ConversationMessageStatus.interrupted ? "Stopped. The text so far is kept." : undefined
      }
      onRetry={() => agent.retry(item.id)}
      labels={{ retry: "Try again" }}
    >
      {assistant ? (
        <ConversationMarkdown markdown={item.text} streaming={item.status === ConversationMessageStatus.streaming} />
      ) : (
        item.text
      )}
    </ConversationMessage>
  )
}

function ChatView() {
  const [state, agent] = useFakeAgent(fast ? { step: 400, tick: 16 } : {})
  const now = useNow({ intervalMs: 10_000 })
  const connection = state.items.find((item) => item.kind === ChatItemKind.connection)
  const offline =
    connection?.kind === ChatItemKind.connection && connection.state === ConversationConnectionState.offline
  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-items border-b px-inset-surface py-items">
        <h1 className="text-title tracking-tight">Agent</h1>
        <Button size="sm" variant="outline" onClick={() => agent.connection(offline ? "reconnected" : "offline")}>
          {offline ? <WifiIcon /> : <WifiOffIcon />}
          {offline ? "Reconnect" : "Drop connection"}
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        <Conversation
          label="Thread with the agent"
          composer={
            <ConversationComposer
              placement="bottom"
              status={state.status}
              onStop={() => agent.stop()}
              onSend={(text) => agent.send(text)}
              value={state.draft}
              onValueChange={(text) => agent.setDraft(text)}
              submitShortcut="auto"
              placeholder="Ask the agent (try “send the email”)"
              text={{ error: (error) => (error instanceof Error ? error.message : "Couldn't send.") }}
            />
          }
        >
          {state.items.map((item) => (
            <ChatItemView key={item.id} item={item} agent={agent} now={now} />
          ))}
        </Conversation>
      </div>
    </main>
  )
}

const threads: ConversationListItem[] = [
  { id: "t1", title: "Upload retries", updatedAt: Date.now() - 60_000, running: true },
  { id: "t2", title: "Release email", updatedAt: Date.now() - 3_600_000, unread: true },
  { id: "t3", title: "Flaky checkout test", updatedAt: Date.now() - 86_400_000 },
  { id: "t4", title: "Pricing page copy", updatedAt: Date.now() - 3 * 86_400_000 },
]

function ThreadsView() {
  const [items, setItems] = useState(threads)
  const [current, setCurrent] = useState("t1")
  return (
    <main className="flex flex-col gap-group p-inset-surface">
      <h1 className="text-title tracking-tight">Threads</h1>
      <ConversationList
        label="Conversations"
        conversations={items}
        current={current}
        onSelect={setCurrent}
        onRename={(id, title) => setItems((list) => list.map((item) => (item.id === id ? { ...item, title } : item)))}
        onDelete={(id) => setItems((list) => list.filter((item) => item.id !== id))}
        text={{
          rename: "Rename",
          delete: "Delete",
          deleteTitle: (title) => `Delete “${title}”?`,
          deleteDescription: "Its messages are deleted too. This can't be undone.",
          deleteConfirm: "Delete for good",
          deleteAgentConfirm: "Deletes a conversation and its messages",
          renameError: "Couldn't rename it.",
          empty: "No conversations yet.",
        }}
      />
    </main>
  )
}

const memoryText = {
  status: { proposed: "Proposed", unreviewed: "Not reviewed", reviewed: "Reviewed" },
  paused: "Paused",
  error: "That didn't work. Try again.",
  edit: "Edit",
  editField: "Memory",
  save: "Save",
  cancel: "Cancel",
  editAgentConfirm: "Changes what the agent remembers",
  accept: "Accept",
  acceptAgentConfirm: "Adds it to what the agent remembers",
  reject: "Reject",
  rejected: "Proposal rejected",
  markReviewed: "Mark reviewed",
  markReviewedAgentConfirm: "Marks it reviewed",
  pause: "Pause",
  resume: "Resume",
  resumeAgentConfirm: "Lets the agent use it again",
  forget: "Forget",
  forgetTitle: "Forget this memory?",
  forgetDescription: "The agent stops using it at once. There is no undo.",
  forgetConfirm: "Forget for good",
  forgetConversations: "Also delete the conversations it came from",
  forgetWarning: "Work the agent is doing with it is cancelled.",
  forgetAgentConfirm: ({ deleteConversations }: { deleteConversations: boolean }) =>
    deleteConversations ? "Forgets it and deletes its conversations" : "Forgets it",
  forgotten: "Memory forgotten",
}

const firstMemories: Memory[] = [
  {
    id: "n1",
    text: "Prefers metric units in every report.",
    status: "proposed",
    paused: false,
    quote: "Use km and kg, please.",
    source: { label: "Upload retries", href: "?demo=agent-chat&view=chat" },
  },
  { id: "n2", text: "Ships releases on Thursdays.", status: "unreviewed", paused: true },
  { id: "n3", text: "Reviews code in the morning.", status: "reviewed", paused: false },
]

function MemoryView() {
  const [memories, setMemories] = useState(firstMemories)
  const [related, setRelated] = useState<readonly MemoryRelated[]>([])
  const change = (id: string, patch: Partial<Memory>) =>
    setMemories((list) => list.map((memory) => (memory.id === id ? { ...memory, ...patch } : memory)))
  const remove = (id: string) => setMemories((list) => list.filter((memory) => memory.id !== id))
  return (
    <main className="flex flex-col gap-group p-inset-surface">
      <h1 className="text-title tracking-tight">Memory</h1>
      {related.length > 0 ? (
        <MemoryForgetResult
          related={related}
          title={`${String(related.length)} related memories were kept`}
          actions={{
            keep: { label: "Keep", onKeep: (id) => setRelated((list) => list.filter((item) => item.id !== id)) },
          }}
        />
      ) : null}
      <ul aria-label="Memories" className="flex flex-col gap-items">
        {memories.map((memory) => (
          <li key={memory.id}>
            <MemoryCard
              memory={memory}
              text={memoryText}
              onAccept={(id) => change(id, { status: "unreviewed" })}
              onReject={remove}
              onEdit={(id, text) => change(id, { text })}
              onMarkReviewed={(id) => change(id, { status: "reviewed" })}
              onPause={(id) => change(id, { paused: true })}
              onResume={(id) => change(id, { paused: false })}
              onForget={(id) => {
                const left = [{ id: "k1", label: "Writes in British English", detail: "From the same thread" }]
                setRelated(left)
                remove(id)
                return { related: left }
              }}
            />
          </li>
        ))}
      </ul>
    </main>
  )
}

function StopView() {
  const [state, setState] = useState<KillSwitchState>("running")
  return (
    <main className="flex flex-col gap-group p-inset-surface">
      <h1 className="text-title tracking-tight">Stop the agent</h1>
      <KillSwitch
        state={state}
        onStop={() =>
          navigator.onLine
            ? new Promise((resolve) => setTimeout(resolve, 400)).then(() => {
                setState("stopping")
                setTimeout(() => setState("stopped"), 800)
              })
            : Promise.reject(new Error("offline"))
        }
        onResume={() => setState("running")}
        text={{
          title: "Agent",
          status: {
            running: "The agent is running.",
            sending: "Sending the stop order…",
            unsent: "The stop order has NOT arrived. The agent is still running.",
            stopping: "Stopping: the agent is finishing its current step.",
            stopped: "Stopped. Nothing is running.",
            unknown: "Can't tell whether the agent is running.",
          },
          stop: "Stop everything",
          retry: "Send the stop again",
          withdraw: "Don't stop",
          resume: "Resume",
          resumeTitle: "Start the agent again?",
          resumeDescription: "It picks up the work it had queued.",
          resumeConfirm: "Start again",
        }}
      />
    </main>
  )
}

function AgentChatDemo() {
  return (
    <div className="mx-auto flex h-dvh w-full max-w-2xl flex-col pb-(--mobile-nav-offset)">
      {view === DemoView.threads ? (
        <ThreadsView />
      ) : view === DemoView.memory ? (
        <MemoryView />
      ) : view === DemoView.stop ? (
        <StopView />
      ) : (
        <ChatView />
      )}
      <MobileNav label="Agent" items={navItems} always />
    </div>
  )
}

export { AgentChatDemo }
