import { useState } from "react"

import { MemoryCard, type Memory } from "@/components/ui/memory-card"

const text = {
  status: { proposed: "Proposed", unreviewed: "Not reviewed", reviewed: "Reviewed" },
  paused: "Paused",
  error: "That didn't work. Try again.",
  accept: "Accept",
  acceptAgentConfirm: "Adds it to what the agent remembers",
  reject: "Reject",
  rejected: "Proposal rejected",
  edit: "Edit",
  editField: "Memory",
  save: "Save",
  cancel: "Cancel",
  editAgentConfirm: "Changes what the agent remembers",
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

const first: Memory[] = [
  {
    id: "a",
    text: "Prefers metric units in reports.",
    status: "proposed",
    paused: false,
    quote: "Use km and kg, please.",
  },
  { id: "b", text: "Ships releases on Thursdays.", status: "unreviewed", paused: true },
]

export default function MemoryCardDemo() {
  const [memories, setMemories] = useState(first)
  const change = (id: string, patch: Partial<Memory>) =>
    setMemories((list) => list.map((memory) => (memory.id === id ? { ...memory, ...patch } : memory)))
  const remove = (id: string) => setMemories((list) => list.filter((memory) => memory.id !== id))
  return (
    <ul aria-label="Memories" className="flex w-full max-w-md flex-col gap-items">
      {memories.map((memory) => (
        <li key={memory.id}>
          <MemoryCard
            memory={memory}
            text={text}
            onAccept={(id) => change(id, { status: "unreviewed" })}
            onReject={remove}
            onEdit={(id, value) => change(id, { text: value })}
            onMarkReviewed={(id) => change(id, { status: "reviewed" })}
            onPause={(id) => change(id, { paused: true })}
            onResume={(id) => change(id, { paused: false })}
            onForget={remove}
          />
        </li>
      ))}
    </ul>
  )
}
