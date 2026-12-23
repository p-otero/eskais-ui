import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { renderToString } from "react-dom/server"
import { afterEach, expect, test, vi } from "vitest"

import { ConversationActivity } from "@/components/ui/conversation-activity"
import { ConversationComposer, type ConversationComposerStatus } from "@/components/ui/conversation-composer"
import { Conversation, ConversationMessage, ConversationMessageStatus } from "@/components/ui/conversation"
import { ConversationSeparator } from "@/components/ui/conversation-separator"
import { readAnnouncements } from "@/lib/test-utils"

import { axeViolations } from "./axe"
import type { SubmitShortcut } from "@/lib/composer"

const agent = createAgent()

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const lastAnnouncement = () => readAnnouncements().polite
const heard = (text: string) => waitFor(() => expect(lastAnnouncement()).toBe(text))
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
// Workaround: user-event keeps its own copy of a field's text, which a controller's clear doesn't reach.
function replaceText(element: HTMLTextAreaElement, text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(element, text)
    element.dispatchEvent(new Event("input", { bubbles: true }))
  })
}
const noop = () => undefined
const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message" })

function Chat({
  onSend = noop,
  onStop,
  initial = "ready",
  shortcut,
}: {
  onSend?: (text: string) => unknown
  onStop?: () => unknown
  initial?: ConversationComposerStatus
  shortcut?: SubmitShortcut
}) {
  const [status, setStatus] = useState<ConversationComposerStatus>(initial)
  return (
    <>
      <output data-testid="status">{status}</output>
      <ConversationComposer
        status={status}
        submitShortcut={shortcut}
        onSend={(text) => {
          setStatus("streaming")
          return onSend(text)
        }}
        onStop={
          onStop &&
          (() => {
            setStatus("ready")
            return onStop()
          })
        }
        text={{ error: (error, action) => `${action} failed: ${String(error)}` }}
      />
    </>
  )
}

test("Send becomes Stop in the same element, keeps focus, and Escape doesn't stop", async () => {
  const user = userEvent.setup({ delay: null })
  const onStop = vi.fn()
  render(<Chat onStop={onStop} />)
  await user.type(field(), "Hello")
  const send = screen.getByRole("button", { name: "Send" })
  send.focus()
  await user.keyboard("{Enter}")
  await flush()
  const stop = screen.getByRole("button", { name: "Stop" })
  expect(stop).toBe(send)
  expect(document.activeElement).toBe(stop)
  await user.keyboard("{Escape}")
  expect(onStop).not.toHaveBeenCalled()
  await user.click(stop)
  await flush()
  expect(onStop).toHaveBeenCalledTimes(1)
  expect(screen.getByTestId("status").textContent).toBe("ready")
  expect(field().value).toBe("")
})

test("pressing Stop never submits the draft typed meanwhile", async () => {
  const user = userEvent.setup({ delay: null })
  const onSend = vi.fn()
  render(<Chat onSend={onSend} onStop={() => undefined} />)
  await user.type(field(), "First{Enter}")
  await flush()
  replaceText(field(), "Second draft")
  await user.click(screen.getByRole("button", { name: "Stop" }))
  await flush()
  expect(onSend).toHaveBeenCalledTimes(1)
  expect(field().value).toBe("Second draft")
})

test("while busy, typing works and Enter doesn't send or queue", async () => {
  const user = userEvent.setup({ delay: null })
  const onSend = vi.fn()
  render(<Chat onSend={onSend} initial="streaming" />)
  await user.type(field(), "Next one{Enter}")
  await flush()
  expect(onSend).not.toHaveBeenCalled()
  expect(field().value).toBe("Next one")
})

test("a rejected send keeps the text and shows the error, announced", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Chat onSend={() => Promise.reject(new Error("offline"))} />)
  await user.type(field(), "Keep me{Enter}")
  await flush()
  expect(field().value).toBe("Keep me")
  const alert = screen.getByRole("alert")
  expect(alert.textContent).toBe("send failed: Error: offline")
  expect(field().getAttribute("aria-describedby")).toBe(alert.id)
})

test("a send that throws at once keeps the text and isn't left pending", async () => {
  const user = userEvent.setup({ delay: null })
  render(
    <ConversationComposer
      onSend={() => {
        throw new Error("nope")
      }}
    />,
  )
  await user.type(field(), "Again{Enter}")
  await flush()
  expect(field().value).toBe("Again")
  expect(screen.getByRole("button", { name: "Send" }).getAttribute("aria-busy")).toBeNull()
})

test("text typed while a send is pending stays once it lands", async () => {
  const user = userEvent.setup({ delay: null })
  let resolve: () => void = noop
  render(<ConversationComposer onSend={() => new Promise<void>((done) => (resolve = done))} />)
  await user.type(field(), "First{Enter}")
  await user.type(field(), " and more")
  await act(async () => resolve())
  await flush()
  expect(field().value).toBe("and more")
})

test("Cmd/Ctrl+Enter always sends; IME composition never does", async () => {
  const user = userEvent.setup({ delay: null })
  const onSend = vi.fn()
  render(<ConversationComposer onSend={onSend} submitShortcut="mod+enter" />)
  await user.type(field(), "Line{Enter}two")
  expect(onSend).not.toHaveBeenCalled()
  await user.keyboard("{Control>}{Enter}{/Control}")
  expect(onSend).toHaveBeenCalledWith("Line\ntwo")

  await user.type(field(), "日本")
  act(() => {
    field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }))
    field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true }))
  })
  expect(onSend).toHaveBeenCalledTimes(1)
})

function stubTouch({ keyboardOpen }: { keyboardOpen: boolean }) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("coarse") }) as MediaQueryList)
  vi.stubGlobal("visualViewport", { height: keyboardOpen ? 400 : 800, scale: 1 })
  vi.stubGlobal("screen", { width: 390, height: 844 })
  vi.stubGlobal("innerWidth", 390)
  vi.stubGlobal("innerHeight", 800)
}

test('submitShortcut="auto": Enter starts a line on a touch keyboard and sends from a hardware one', async () => {
  const user = userEvent.setup({ delay: null })
  const onSend = vi.fn()
  render(<ConversationComposer onSend={onSend} submitShortcut="auto" />)
  stubTouch({ keyboardOpen: true })
  await user.type(field(), "One{Enter}two")
  expect(onSend).not.toHaveBeenCalled()
  expect(field().value).toBe("One\ntwo")
  stubTouch({ keyboardOpen: false })
  await user.keyboard("{Enter}")
  expect(onSend).toHaveBeenCalledWith("One\ntwo")
  vi.unstubAllGlobals()
  replaceText(field(), "Desk")
  await user.keyboard("{Enter}")
  expect(onSend).toHaveBeenLastCalledWith("Desk")
})

function Drafts() {
  const [draft, setDraft] = useState("Saved draft")
  const [shown, setShown] = useState(true)
  return (
    <>
      <output data-testid="draft">{draft}</output>
      <button type="button" onClick={() => setShown((value) => !value)}>
        Toggle
      </button>
      {shown ? <ConversationComposer onSend={() => undefined} value={draft} onValueChange={setDraft} /> : null}
    </>
  )
}

test("a controlled draft survives unmounting, and text set without an input event is reported on pagehide", async () => {
  const user = userEvent.setup({ delay: null })
  render(<Drafts />)
  expect(field().value).toBe("Saved draft")
  await user.type(field(), "!")
  expect(screen.getByTestId("draft").textContent).toBe("Saved draft!")
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
    setter?.call(field(), "Dictated text")
    window.dispatchEvent(new Event("pagehide"))
  })
  expect(screen.getByTestId("draft").textContent).toBe("Dictated text")
  await user.click(screen.getByRole("button", { name: "Toggle" }))
  await user.click(screen.getByRole("button", { name: "Toggle" }))
  expect(field().value).toBe("Dictated text")
})

test("bottom placement is a named bar above the keyboard, and server renders", async () => {
  const html = renderToString(<ConversationComposer onSend={() => undefined} placement="bottom" status="ready" />)
  expect(html).toContain('aria-label="Message composer"')
  const { container } = render(<ConversationComposer onSend={() => undefined} placement="bottom" />)
  expect(screen.getByRole("region", { name: "Message composer" }).dataset.slot).toBe("mobile-action-bar")
  expect(await axeViolations(container)).toEqual([])
})

test("an agent can stop a reply but not send while one is on its way", async () => {
  const onStop = vi.fn()
  render(<Chat onStop={onStop} initial="streaming" />)
  const labels = agent
    .snapshot()
    .filter((entry) => !entry.offPage)
    .map((entry) => entry.label)
  expect(labels).toContain("Stop")
  expect(labels).not.toContain("Send")
  const result = await agent.act({ steps: [{ ref: "Stop", action: "press" }] })
  expect(result.ok, result.error?.message).toBe(true)
  expect(onStop).toHaveBeenCalledTimes(1)
})

test("message status: interrupted keeps its text, retry stays busy until it settles and can't run twice", async () => {
  const user = userEvent.setup({ delay: null })
  let finish: () => void = noop
  const onRetry = vi.fn(() => new Promise<void>((done) => (finish = done)))
  function Message() {
    const [status, setStatus] = useState<
      typeof ConversationMessageStatus.interrupted | typeof ConversationMessageStatus.pending
    >(ConversationMessageStatus.interrupted)
    return (
      <Conversation label="Thread">
        <ConversationMessage
          from="assistant"
          author="Agent"
          status={status}
          statusText={status === ConversationMessageStatus.interrupted ? "Stopped" : undefined}
          labels={{ retry: "Try again" }}
          onRetry={() => {
            setStatus("pending")
            return onRetry()
          }}
        >
          Partial answer
        </ConversationMessage>
      </Conversation>
    )
  }
  render(<Message />)
  const article = screen.getByRole("article", { name: "Agent" })
  expect(article.textContent).toContain("Partial answer")
  expect(article.textContent).toContain("Stopped")
  const retry = screen.getByRole("button", { name: "Try again" })
  await user.click(retry)
  await user.click(retry)
  expect(onRetry).toHaveBeenCalledTimes(1)
  expect(retry.getAttribute("aria-busy")).toBe("true")
  retry.focus()
  await act(async () => finish())
  await waitFor(() => expect(screen.queryByRole("button", { name: "Try again" })).toBeNull())
  expect(document.activeElement).toBe(article)
})

test("streaming stays an alias of status streaming", () => {
  render(
    <ConversationMessage from="assistant" author="Agent" status="streaming">
      Typing
    </ConversationMessage>,
  )
  const article = screen.getByRole("article", { name: "Agent" })
  expect(article.getAttribute("aria-busy")).toBe("true")
  expect(article.dataset.status).toBe("streaming")
})

test("activity: announces its start and its end once, keeps one row, opens its details", async () => {
  const user = userEvent.setup({ delay: null })
  const { rerender, container } = render(
    <ConversationActivity kind="tool" state="running" title="Search the docs" startedAt={Date.now()}>
      <pre>query: tokens</pre>
    </ConversationActivity>,
  )
  await heard("Tool: Search the docs, running")
  const root = container.querySelector<HTMLElement>("[data-slot=conversation-activity]")!
  expect(root.getAttribute("aria-live")).toBe("off")
  rerender(
    <ConversationActivity kind="tool" state="running" title="Search the docs" detail="3 results">
      <pre>query: tokens</pre>
    </ConversationActivity>,
  )
  await heard("Tool: Search the docs, running")
  rerender(
    <ConversationActivity kind="tool" state="done" title="Search the docs" detail="3 results">
      <pre>query: tokens</pre>
    </ConversationActivity>,
  )
  await heard("Tool: Search the docs, done")
  expect(container.querySelectorAll("[data-slot=conversation-activity]")).toHaveLength(1)
  const trigger = screen.getByRole("button", { name: /Search the docs/ })
  await user.click(trigger)
  expect(screen.getByText("query: tokens")).toBeTruthy()
  expect(await axeViolations(container)).toEqual([])
})

test("activity: a finished one in history says nothing when it mounts", async () => {
  render(<ConversationActivity kind="thinking" state="done" title="Planned the change" />)
  await flush()
  await act(() => new Promise((resolve) => setTimeout(resolve, 200)))
  expect(lastAnnouncement()).toBe("")
})

test("separator: in reading order, a connection change announced once per change", async () => {
  const { rerender } = render(
    <Conversation label="Thread">
      <ConversationMessage from="user">Before</ConversationMessage>
      <ConversationSeparator kind="date">Yesterday</ConversationSeparator>
      <ConversationSeparator kind="connection" state="reconnecting">
        Reconnecting
      </ConversationSeparator>
    </Conversation>,
  )
  const log = screen.getByRole("log", { name: "Thread" })
  expect(log.textContent).toMatch(/Before.*Yesterday.*Reconnecting/)
  await heard("Reconnecting")
  rerender(
    <Conversation label="Thread">
      <ConversationMessage from="user">Before</ConversationMessage>
      <ConversationSeparator kind="date">Yesterday</ConversationSeparator>
      <ConversationSeparator kind="connection" state="reconnected">
        Back online
      </ConversationSeparator>
    </Conversation>,
  )
  await heard("Back online")
})
