import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { ToolApproval, type ToolApprovalProps, type ToolApprovalRequest } from "@/components/ui/tool-approval"
import { readAnnouncements } from "@/lib/test-utils"

import { axeViolations } from "./axe"

let approveAllowed = false
const agent = createAgent({ allow: (step) => !step.confirm || approveAllowed })

let clock = 1000
beforeEach(() => {
  clock = 1000
  approveAllowed = false
  vi.spyOn(performance, "now").mockImplementation(() => clock)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const noop = () => undefined
const later = (ms = 600) => {
  clock += ms
}

const argumentsJson = '{\n  "to": "ops@example.com",\n  "note": "pay \u202Eeulav\u202C now",\n  "שם": "ok"\n}'

const request: ToolApprovalRequest = {
  id: "req-1",
  revision: "sha256:aaa",
  tool: { name: "email.send", title: "Send an email" },
  risk: { tone: "warning", label: "Sends outside", description: "The message leaves the workspace." },
  argumentsJson,
  rows: [{ label: "To", value: "ops@example.com" }],
}

const text = {
  approve: "Approve",
  reject: "Reject",
  arguments: "Exact arguments",
  summary: "Summary, not what is signed",
  changed: "This request changed. Review it again.",
  reviewAgain: "Review again",
  approved: "Approved",
  rejected: "Rejected",
  expired: "Expired",
  superseded: "Replaced by a newer request",
  error: "Couldn't send the decision",
}

function Approval(props: Partial<ToolApprovalProps>) {
  return (
    <ToolApproval
      request={request}
      state="pending"
      text={text}
      onApprove={() => undefined}
      onReject={() => undefined}
      {...(props as Record<string, unknown>)}
    />
  )
}

const approve = () => screen.getByRole("button", { name: "Approve" })
const shownArguments = () => document.querySelector<HTMLElement>("[data-slot=tool-approval-arguments]")!

test("the exact arguments show whole, every hidden character drawn, and nothing in them is a link", async () => {
  const { container } = render(<Approval />)
  const pre = shownArguments()
  const markers = [...pre.querySelectorAll<HTMLElement>("[data-slot=visible-text-hidden]")].map(
    (marker) => marker.dataset.codePoint,
  )
  expect(markers).toEqual(["U+202E", "U+202C"])
  const restored = pre.cloneNode(true) as HTMLElement
  for (const marker of restored.querySelectorAll<HTMLElement>("[data-slot=visible-text-hidden]")) {
    marker.replaceWith(String.fromCodePoint(Number.parseInt(marker.dataset.codePoint!.slice(2), 16)))
  }
  expect(restored.textContent).toBe(argumentsJson)
  expect(pre.querySelector("bdi[dir=rtl]")?.textContent).toBe("שם")
  expect(pre.querySelectorAll("a")).toHaveLength(0)
  expect(screen.getByRole("heading", { name: "Summary, not what is signed" })).toBeTruthy()
  const order = [...container.querySelectorAll("h4")].map((heading) => heading.textContent)
  expect(order).toEqual(["Summary, not what is signed", "Exact arguments"])
  expect(await axeViolations(container)).toEqual([])
})

test("copy puts the exact text on the clipboard", async () => {
  const writeText = vi.fn(() => Promise.resolve())
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } })
  render(<Approval />)
  fireEvent.click(screen.getByRole("button", { name: "Copy" }))
  expect(writeText).toHaveBeenCalledWith(argumentsJson)
  await waitFor(() => expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy())
})

test("presses within half a second of appearing are ignored, then approve sends the id and revision once", async () => {
  const onApprove = vi.fn(() => new Promise(() => {}))
  render(<Approval onApprove={onApprove} />)
  fireEvent.click(approve())
  expect(onApprove).not.toHaveBeenCalled()
  later()
  fireEvent.click(approve())
  fireEvent.click(approve())
  expect(onApprove).toHaveBeenCalledTimes(1)
  expect(onApprove).toHaveBeenCalledWith({ id: "req-1", revision: "sha256:aaa" })
  await waitFor(() => expect(approve().getAttribute("aria-busy")).toBe("true"))
})

function Changing({ onApprove }: { onApprove: ToolApprovalProps["onApprove"] }) {
  const [current, setCurrent] = useState(request)
  return (
    <>
      <button
        type="button"
        onClick={() => setCurrent({ ...request, revision: "sha256:bbb", argumentsJson: '{"to":"all@example.com"}' })}
      >
        Change
      </button>
      <Approval request={current} onApprove={onApprove} />
    </>
  )
}

test("a request that changes on screen turns Approve off until reviewed again; a decision in flight doesn't land on it", async () => {
  let finish: () => void = noop
  const onApprove = vi.fn(() => new Promise<void>((done) => (finish = done)))
  render(<Changing onApprove={onApprove} />)
  later()
  fireEvent.click(approve())
  expect(onApprove).toHaveBeenLastCalledWith({ id: "req-1", revision: "sha256:aaa" })
  fireEvent.click(screen.getByRole("button", { name: "Change" }))
  await act(async () => finish())
  await waitFor(() => expect(readAnnouncements().assertive).toBe(text.changed))
  expect(approve().getAttribute("aria-busy")).toBeNull()
  expect(approve().getAttribute("aria-disabled")).toBe("true")
  later()
  fireEvent.click(approve())
  expect(onApprove).toHaveBeenCalledTimes(1)

  fireEvent.click(screen.getByRole("button", { name: "Review again" }))
  expect(document.activeElement).toBe(shownArguments())
  expect(screen.queryByRole("button", { name: "Review again" })).toBeNull()
  fireEvent.click(approve())
  expect(onApprove).toHaveBeenCalledTimes(1)
  later()
  fireEvent.click(approve())
  expect(onApprove).toHaveBeenLastCalledWith({ id: "req-1", revision: "sha256:bbb" })
})

test("a failed decision shows its error and can be tried again", async () => {
  render(<Approval onReject={() => Promise.reject(new Error("offline"))} />)
  later()
  fireEvent.click(screen.getByRole("button", { name: "Reject" }))
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain(text.error))
  expect(screen.getByRole("button", { name: "Reject" }).getAttribute("aria-disabled")).toBeNull()
})

test("expiry stops deciding and says so", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
  const onApprove = vi.fn()
  render(<Approval onApprove={onApprove} expiresAt={Date.now() + 2000} />)
  await act(async () => vi.advanceTimersByTime(2500))
  expect(screen.getByText("Expired")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull()
})

test("once the app decides, the outcome replaces the actions and focus stays in the block", async () => {
  const { rerender, container } = render(<Approval />)
  approve().focus()
  rerender(<Approval state="approved" />)
  expect(screen.getByText("Approved")).toBeTruthy()
  expect(document.activeElement).toBe(container.querySelector("[data-slot=tool-approval]"))
})

test("an agent reads the request but can't decide it by default", async () => {
  const onApprove = vi.fn()
  render(<Approval onApprove={onApprove} />)
  later()
  const entry = agent.snapshot().find((each) => each.label === "Send an email")
  expect(entry?.actions).toEqual([])
  const read = await agent.query({ within: "Send an email" })
  expect(JSON.stringify(read)).toContain("ops@example.com")
  const labels = agent.snapshot().map((each) => each.label)
  expect(labels).not.toContain("Approve")
  const result = await agent.act({ steps: [{ ref: "Approve", action: "press" }] })
  expect(result.ok).toBe(false)
  expect(onApprove).not.toHaveBeenCalled()
})

test('with agentApproval="confirm", an agent decides only once its person allows it', async () => {
  const onApprove = vi.fn()
  render(
    <Approval
      agentApproval="confirm"
      text={{ ...text, approveAgentConfirm: "Sends the email", rejectAgentConfirm: "Drops the email" }}
      onApprove={onApprove}
    />,
  )
  later()
  const step = { steps: [{ ref: "Approve", action: "decide" }] }
  expect((await agent.act(step)).ok).toBe(false)
  expect(onApprove).not.toHaveBeenCalled()
  approveAllowed = true
  const result = await agent.act(step)
  expect(result.ok, result.error?.message).toBe(true)
  expect(onApprove).toHaveBeenCalledWith({ id: "req-1", revision: "sha256:aaa" })
})

test("an agent's decision on a changed request fails with why", async () => {
  approveAllowed = true
  const { rerender } = render(
    <Approval
      agentApproval="confirm"
      text={{ ...text, approveAgentConfirm: "Sends the email", rejectAgentConfirm: "Drops the email" }}
    />,
  )
  rerender(
    <Approval
      agentApproval="confirm"
      request={{ ...request, revision: "sha256:ccc" }}
      text={{ ...text, approveAgentConfirm: "Sends the email", rejectAgentConfirm: "Drops the email" }}
    />,
  )
  later()
  const result = await agent.act({ steps: [{ ref: "Approve", action: "decide" }] })
  expect(result.ok).toBe(false)
  expect(result.error?.message).toContain("review it again")
})

test("server render: the whole request is in the HTML", () => {
  const html = renderToString(<Approval />)
  expect(html).toContain("email.send")
  expect(html).toContain("U+202E")
  expect(html).toContain('data-slot="tool-approval"')
})
