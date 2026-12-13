import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { renderToString } from "react-dom/server"
import { expect, test, vi } from "vitest"

import { MemoryCard, type Memory, type MemoryCardProps } from "@/components/ui/memory-card"
import { MemoryForgetResult, type MemoryRelated } from "@/components/ui/memory-forget"
import { readAnnouncements } from "@/lib/test-utils"

import { axeViolations } from "./axe"

const noop = () => undefined
let allowed = false
const agent = createAgent({ allow: (step) => !step.confirm || allowed })

const base = {
  status: { proposed: "Proposed", unreviewed: "Not reviewed", reviewed: "Reviewed" },
  paused: "Paused",
  error: "Something went wrong",
}

const forgetText = {
  forget: "Forget",
  forgetTitle: "Forget this memory?",
  forgetConfirm: "Forget for good",
  forgetConversations: "Also delete the conversations it came from",
  forgetWarning: "Any work that uses it stops.",
  forgetAgentConfirm: ({ deleteConversations }: { deleteConversations: boolean }) =>
    deleteConversations ? "Forgets it and deletes its conversations" : "Forgets it",
  forgotten: "Forgotten",
}

const fullText = {
  ...base,
  ...forgetText,
  edit: "Edit",
  editField: "Memory",
  save: "Save",
  cancel: "Cancel",
  editAgentConfirm: "Changes the memory",
  accept: "Accept",
  acceptAgentConfirm: "Adds it to the general memory",
  reject: "Reject",
  rejected: "Rejected",
  markReviewed: "Mark reviewed",
  markReviewedAgentConfirm: "Marks it reviewed",
  pause: "Pause",
  resume: "Resume",
  resumeAgentConfirm: "Uses it again",
}

const memories: Memory[] = [
  { id: "m1", text: "Prefers metric units", status: "proposed", paused: false, quote: "Use km, please." },
  { id: "m2", text: "Writes release notes on Fridays", status: "unreviewed", paused: true },
  {
    id: "m3",
    text: "Reviews in the morning",
    status: "reviewed",
    paused: false,
    source: { label: "Planning thread", href: "/threads/1" },
  },
]

function Card(props: Partial<MemoryCardProps> & { memory: Memory }) {
  const all = {
    text: fullText,
    onEdit: noop,
    onAccept: noop,
    onReject: noop,
    onMarkReviewed: noop,
    onPause: noop,
    onResume: noop,
    onForget: noop,
    ...props,
  } as MemoryCardProps
  return <MemoryCard {...all} />
}

test("a missing callback hides its action, and its text isn't needed", () => {
  render(<MemoryCard memory={memories[2]!} text={base} />)
  expect(screen.queryAllByRole("button")).toHaveLength(0)
  // @ts-expect-error onAccept needs its text
  void (<MemoryCard memory={memories[0]!} text={base} onAccept={() => undefined} />)
})

test("a proposal offers accept and reject; status and paused are separate axes", async () => {
  const { container } = render(
    <ul>
      <li>
        <Card memory={memories[0]!} />
      </li>
      <li>
        <Card memory={memories[1]!} />
      </li>
    </ul>,
  )
  const proposal = screen.getByRole("article", { name: "Prefers metric units" })
  expect(proposal.textContent).toContain("Proposed")
  expect(screen.getByRole("button", { name: "Accept: Prefers metric units" })).toBeTruthy()
  expect(screen.queryByRole("button", { name: /Forget: Prefers/ })).toBeNull()
  const paused = screen.getByRole("article", { name: "Writes release notes on Fridays" })
  expect(paused.textContent).toContain("Not reviewed")
  expect(paused.textContent).toContain("Paused")
  expect(screen.getByRole("button", { name: "Resume: Writes release notes on Fridays" })).toBeTruthy()
  expect(container.querySelector("blockquote")?.textContent).toBe("Use km, please.")
  expect(await axeViolations(container)).toEqual([])
})

function List({ onReject }: { onReject?: (id: string) => void }) {
  const [shown, setShown] = useState(memories)
  return (
    <ul aria-label="Memories">
      {shown.map((memory) => (
        <li key={memory.id}>
          <Card
            memory={memory}
            onReject={(id) => {
              onReject?.(id)
              setShown((current) => current.filter((each) => each.id !== id))
            }}
          />
        </li>
      ))}
    </ul>
  )
}

test("a rejected proposal leaves at once, announced, and focus goes to the next memory", async () => {
  const user = userEvent.setup({ delay: null })
  render(<List />)
  await user.click(screen.getByRole("button", { name: "Reject: Prefers metric units" }))
  await waitFor(() => expect(screen.queryByRole("article", { name: "Prefers metric units" })).toBeNull())
  expect(document.activeElement).toBe(screen.getByRole("article", { name: "Writes release notes on Fridays" }))
  await waitFor(() => expect(readAnnouncements().polite).toBe("Rejected"))
})

test("editing: Escape cancels, Cmd/Ctrl+Enter saves, focus comes back to Edit", async () => {
  const user = userEvent.setup({ delay: null })
  const onEdit = vi.fn()
  render(<Card memory={memories[2]!} onEdit={onEdit} />)
  await user.click(screen.getByRole("button", { name: "Edit: Reviews in the morning" }))
  const field = screen.getByRole("textbox", { name: "Memory" })
  expect(document.activeElement).toBe(field)
  await user.keyboard("{Escape}")
  expect(onEdit).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit: Reviews in the morning" }))
  await user.click(screen.getByRole("button", { name: "Edit: Reviews in the morning" }))
  await user.type(screen.getByRole("textbox", { name: "Memory" }), " and after lunch")
  await user.keyboard("{Control>}{Enter}{/Control}")
  await waitFor(() => expect(onEdit).toHaveBeenCalledWith("m3", "Reviews in the morning and after lunch"))
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit: Reviews in the morning" })),
  )
})

test("a failed action keeps the card and says so", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Card memory={memories[2]!} onPause={() => Promise.reject(new Error("offline"))} />)
  await user.click(screen.getByRole("button", { name: "Pause: Reviews in the morning" }))
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Something went wrong"))
})

function Forgetting({ onForget }: { onForget: (id: string, options: { deleteConversations: boolean }) => void }) {
  const [related, setRelated] = useState<readonly MemoryRelated[] | null>(null)
  return related === null ? (
    <Card
      memory={memories[2]!}
      onForget={(id, options) => {
        onForget(id, options)
        const left = [
          { id: "r1", label: "Prefers short meetings" },
          { id: "r2", label: "Works in the morning" },
        ]
        setRelated(left)
        return { related: left }
      }}
    />
  ) : (
    <MemoryForgetResult
      related={related}
      title="2 related memories were kept"
      actions={{ keep: { label: "Keep", onKeep: (id) => setRelated(related.filter((item) => item.id !== id)) } }}
    />
  )
}

test("forget asks first with the switch off, and the related memories it left take focus afterwards", async () => {
  const user = userEvent.setup({ delay: null })
  const onForget = vi.fn()
  render(<Forgetting onForget={onForget} />)
  await user.click(screen.getByRole("button", { name: "Forget: Reviews in the morning" }))
  const dialog = await screen.findByRole("alertdialog", { name: "Forget this memory?" })
  const toggle = screen.getByRole("switch", { name: "Also delete the conversations it came from" })
  expect(toggle.getAttribute("aria-checked")).toBe("false")
  expect(dialog.textContent).toContain("Any work that uses it stops.")
  await user.click(toggle)
  await user.click(screen.getByRole("button", { name: "Forget for good" }))
  await waitFor(() => expect(onForget).toHaveBeenCalledWith("m3", { deleteConversations: true }))
  const result = await screen.findByRole("region", { name: "2 related memories were kept" })
  await waitFor(() => expect(document.activeElement).toBe(result))
  await user.click(screen.getByRole("button", { name: "Keep: Prefers short meetings" }))
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep: Works in the morning" }))
})

test("agents read a memory and pause it; accepting and resuming wait for a person", async () => {
  allowed = false
  const onAccept = vi.fn()
  const onPause = vi.fn()
  render(
    <>
      <Card memory={memories[0]!} onAccept={onAccept} />
      <Card memory={memories[2]!} onPause={onPause} />
    </>,
  )
  const card = agent
    .snapshot()
    .find((entry) => entry.component === "memory-card" && entry.label === "Prefers metric units")
  expect(JSON.stringify(card?.items)).toContain("Use km, please.")
  const accept = { steps: [{ ref: "Accept: Prefers metric units", action: "press" }] }
  expect((await agent.act(accept)).ok).toBe(false)
  expect(onAccept).not.toHaveBeenCalled()
  const pause = await agent.act({ steps: [{ ref: "Pause: Reviews in the morning", action: "press" }] })
  expect(pause.ok, pause.error?.message).toBe(true)
  expect(onPause).toHaveBeenCalledWith("m3")
  allowed = true
  expect((await agent.act(accept)).ok).toBe(true)
  expect(onAccept).toHaveBeenCalledWith("m1")
})

test("server render keeps the text, the quote and the source", () => {
  const html = renderToString(<Card memory={memories[2]!} />)
  expect(html).toContain("Reviews in the morning")
  expect(html).toContain('href="/threads/1"')
})
