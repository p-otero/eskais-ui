import { useState } from "react"

import { ConversationList, type ConversationListItem } from "@/components/conversation-list"

const now = "2026-12-01T12:00:00Z"

const first: ConversationListItem[] = [
  { id: "a", title: "Upload retries", updatedAt: "2026-12-01T11:58:00Z", running: true },
  { id: "b", title: "Release email", updatedAt: "2026-12-01T09:30:00Z", unread: true },
  { id: "c", title: "Flaky checkout test", updatedAt: "2026-11-30T16:00:00Z" },
]

export default function ConversationListDemo() {
  const [items, setItems] = useState(first)
  const [current, setCurrent] = useState("a")
  return (
    <ConversationList
      className="w-full max-w-sm"
      label="Conversations"
      conversations={items}
      currentId={current}
      onSelect={setCurrent}
      now={now}
      locale="en"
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
  )
}
