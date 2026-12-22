import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer, mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { afterAll, beforeAll, expect, test, vi } from "vitest"

import { PromptComposer, type PromptCommand, type PromptMention } from "@/components/ui/prompt-composer"
import { promptComposer, type PromptComposerBridge } from "@/components/ui/prompt-composer-primitive"
import { SnapshotTail } from "@/lib/page-step-agent"

const agent = createAgent()
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

const people: PromptMention[] = [
  { value: "rosa", label: "Rosa Díaz", description: "Design" },
  { value: "theo", label: "Theo Park" },
]
const commands: PromptCommand[] = [
  { value: "summarize", label: "summarize", description: "Sum up the thread" },
  { value: "translate", label: "translate", arguments: [{ name: "language", required: true }] },
]
const models = [
  { value: "swift", label: "Swift" },
  { value: "deep", label: "Deep" },
]

const step = (action: string, ...args: unknown[]) => act(() => agent.act({ steps: [{ ref: "Message", action, args }] }))

function fakeBridge(overrides: Partial<PromptComposerBridge> = {}): PromptComposerBridge {
  return {
    hasText: () => false,
    setText: vi.fn(),
    mention: vi.fn(),
    runCommand: vi.fn(),
    attach: () => null,
    send: vi.fn(),
    stop: vi.fn(),
    ...overrides,
  }
}

test("the primitive renders on the server and refuses what the composer doesn't offer", () => {
  checkServer(promptComposer, { status: "streaming" }, `<root data-status="streaming"></root>`)
  const bridge = fakeBridge()
  const view = mount(promptComposer, { bridge, status: "ready" }, `<root aria-label="Message"></root>`)
  try {
    expect(() => view.api.send()).toThrow("send has nothing to send: the message is empty.")
    expect(() => view.api.stop()).toThrow("stop isn't available: no reply is on its way.")
    expect(() => view.api.mention("Rosa")).toThrow("mention isn't available: this composer lists no one to mention.")
    expect(() => view.api.runCommand("summarize")).toThrow("runCommand isn't available: this composer has no commands.")
    expect(() => view.api.attach("a.txt", "hi")).toThrow("attach isn't available: this composer takes no attachments.")
    expect(view.api.send({ event: new MouseEvent("click") })).toBe(false)
    expect(view.api.setText("Hello")).toBe(true)
    expect(bridge.setText).toHaveBeenCalledWith("Hello")
  } finally {
    view.unmount()
  }
})

test("an agent writes, mentions, runs a command and sends; refusals say why", async () => {
  const onSend = vi.fn()
  const onCommand = vi.fn()
  render(
    <PromptComposer
      onSend={onSend}
      mentions={people}
      commands={commands}
      onCommand={onCommand}
      models={models}
      defaultModel="swift"
      attachments={{ maxFiles: 1 }}
    />,
  )
  await settle()
  const entries = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== SnapshotTail.more)
  for (const entry of entries) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  const composer = entries.find((entry) => entry.component === "prompt-composer")
  expect(composer?.actions).toEqual(
    expect.arrayContaining(["setText", "mention", "runCommand", "attach", "send", "stop"]),
  )
  expect(entries.some((entry) => entry.label === "Model")).toBe(true)

  expect((await step("send")).error?.message).toContain("send has nothing to send: the message is empty.")
  expect((await step("setText", "Can you check the figures, ")).ok).toBe(true)
  expect((await step("mention", "rosa díaz")).ok).toBe(true)
  expect((await step("mention", "Nobody")).error?.message).toContain('No one called "Nobody" to mention.')
  expect((await step("runCommand", "translate")).error?.message).toContain("/translate needs language.")
  expect((await step("runCommand", "/translate", "Portuguese")).ok).toBe(true)
  expect(onCommand).toHaveBeenCalledWith("translate", { language: "Portuguese" })
  expect((await step("attach", "notes.txt", "Q3 totals")).ok).toBe(true)
  expect(screen.getByRole("list", { name: "Attachments" })).toBeTruthy()
  expect((await step("attach", "more.txt", "extra")).error?.message).toContain("more.txt wasn't added: up to 1 files.")
  expect((await step("stop")).error?.message).toContain("stop isn't available: no reply is on its way.")

  const sent = await step("send")
  expect(sent.ok, sent.error?.message).toBe(true)
  await settle()
  expect(onSend).toHaveBeenCalledTimes(1)
  const [message] = onSend.mock.lastCall ?? []
  expect(message).toMatchObject({
    text: expect.stringContaining("Can you check the figures,"),
    model: "swift",
    mentions: [expect.objectContaining({ value: "rosa", label: "Rosa Díaz" })],
    commands: [expect.objectContaining({ value: "translate", label: "/translate" })],
  })
  expect(message.text).toMatch(/^\/translate/)
  expect(message.attachments.map((file: File) => file.name)).toEqual(["notes.txt"])
  expect(screen.queryByRole("list", { name: "Attachments" })).toBeNull()
})

test("while a reply streams, Send becomes Stop, and an agent can stop it but not send", async () => {
  const onStop = vi.fn()
  const { rerender } = render(<PromptComposer onSend={vi.fn()} status="streaming" onStop={onStop} />)
  await settle()
  expect((await step("setText", "next")).ok).toBe(true)
  expect((await step("send")).error?.message).toContain("send isn't available while a reply is on its way.")
  const stopButton = screen.getByRole("button", { name: "Stop" })
  await userEvent.setup({ delay: null }).click(stopButton)
  expect(onStop).toHaveBeenCalledTimes(1)
  await settle()
  expect((await step("stop")).ok).toBe(true)
  expect(onStop).toHaveBeenCalledTimes(2)
  rerender(<PromptComposer onSend={vi.fn()} status="streaming" />)
  expect((await step("stop")).error?.message).toContain("stop isn't available: this composer can't stop a reply.")
})

test("a person's Send keeps the message when onSend rejects and shows the error", async () => {
  const onSend = vi.fn(() => Promise.reject(new Error("offline")))
  render(
    <PromptComposer
      onSend={onSend}
      error={(error) => `Not sent: ${error instanceof Error ? error.message : ""}`}
      onVoice={({ insertText }) => {
        insertText("heard words")
      }}
    />,
  )
  await settle()
  const user = userEvent.setup({ delay: null })
  const send = screen.getByRole("button", { name: "Send" })
  expect(send.getAttribute("aria-disabled") ?? send.getAttribute("disabled")).not.toBeNull()
  await user.click(screen.getByRole("button", { name: "Dictate" }))
  await settle()
  await user.click(screen.getByRole("button", { name: "Send" }))
  await settle()
  expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ text: "heard words" }))
  expect(screen.getByRole("alert").textContent).toBe("Not sent: offline")
  expect(screen.getByRole("group", { name: "Message" }).textContent).toContain("heard words")
})

const crew: PromptMention[] = [
  { value: "rosa", label: "Rosa Díaz", kind: "person" },
  { value: "plan", label: "plan.md", description: "Edited today", kind: "file" },
  { value: "ops", label: "Ops", icon: <img alt="" src="ops.png" /> },
]

// jsdom has no layout, so a Range has no box to open the suggestions at.
beforeAll(() => {
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})
afterAll(() => {
  Reflect.deleteProperty(Range.prototype, "getBoundingClientRect")
})

async function suggestions(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("textbox", { name: "Message" }))
  await user.keyboard("@")
  return screen.findAllByRole("option")
}

test("the suggestions tell a person from a file, by picture and by name", async () => {
  render(<PromptComposer onSend={vi.fn()} mentions={crew} />)
  const [rosa, plan, ops] = await suggestions(userEvent.setup({ delay: null }))
  expect(rosa?.querySelector("[data-slot=prompt-mention-tile]")?.textContent).toBe("RD")
  expect(rosa?.textContent).toContain("person")
  expect(plan?.querySelector("[data-slot=prompt-mention-tile] svg")).toBeTruthy()
  expect(plan?.textContent).toContain("file")
  expect(plan?.textContent).toContain("Edited today")
  expect(ops?.querySelector("img")).toBeTruthy()
})

test("mentions without a kind or a picture show none", async () => {
  render(<PromptComposer onSend={vi.fn()} mentions={people} />)
  const options = await suggestions(userEvent.setup({ delay: null }))
  expect(options[0]?.querySelector("[data-slot=prompt-mention-tile]")).toBeNull()
})

test("a loader's mentions keep their description, kind and picture, chosen or mentioned by an agent", async () => {
  const onSend = vi.fn()
  render(
    <PromptComposer
      onSend={onSend}
      mentions={(query) =>
        Promise.resolve(crew.filter((entry) => entry.label.toLowerCase().includes(query.toLowerCase())))
      }
    />,
  )
  const user = userEvent.setup({ delay: null })
  await suggestions(user)
  await settle()
  expect(screen.getByText("Edited today")).toBeTruthy()
  await user.keyboard("plan")
  await waitFor(() => {
    expect(screen.getAllByRole("option")).toHaveLength(1)
  })
  await user.keyboard("{Enter}")
  expect((await step("mention", "Ops")).ok).toBe(true)
  await settle()
  expect(screen.getByRole("textbox", { name: "Message" }).querySelector("img")).toBeTruthy()
  expect((await step("send")).ok).toBe(true)
  expect(onSend.mock.lastCall?.[0].mentions).toEqual([
    expect.objectContaining({ value: "plan", label: "plan.md", data: expect.objectContaining({ kind: "file" }) }),
    expect.objectContaining({ value: "ops", label: "Ops" }),
  ])
})
