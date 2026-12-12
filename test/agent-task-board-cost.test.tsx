import { act, render } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ComponentProps } from "react"
import { expect, test, vi } from "vitest"

import { AgentTaskBoard } from "@/components/ui/agent-task-board"

import { GENERATED_AT, generateTasks, sampleTasks } from "./fixtures/agent-tasks"

const summaryRenders = vi.hoisted(() => ({ count: 0 }))

vi.mock("@/components/ui/stat", async (importOriginal) => {
  const stat = await importOriginal<typeof import("@/components/ui/stat")>()
  function CountedStatGroup(props: ComponentProps<typeof stat.StatGroup>) {
    summaryRenders.count += 1
    return <stat.StatGroup {...props} />
  }
  return { ...stat, StatGroup: CountedStatGroup }
})

const agent = createAgent({ allow: () => true })
const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

async function renderBoard(count: number) {
  const view = render(
    <AgentTaskBoard tasks={generateTasks(count)} mode="live" timeZone="UTC" generatedAt={GENERATED_AT} />,
  )
  await tick()
  return view
}

test("every card follows the page's language through one observer on <html>", async () => {
  const observe = vi.spyOn(MutationObserver.prototype, "observe")
  await renderBoard(40)
  const onLang = observe.mock.calls.filter(
    ([target, options]) => target === document.documentElement && options?.attributeFilter?.includes("lang"),
  )
  expect(onLang.length).toBeLessThanOrEqual(1)
  observe.mockRestore()
})

function countFormatters() {
  const made = { count: 0 }
  const { DateTimeFormat, RelativeTimeFormat, NumberFormat } = Intl
  const counted = {
    DateTimeFormat: class extends DateTimeFormat {
      constructor(...args: ConstructorParameters<typeof DateTimeFormat>) {
        super(...args)
        made.count += 1
      }
    },
    RelativeTimeFormat: class extends RelativeTimeFormat {
      constructor(...args: ConstructorParameters<typeof RelativeTimeFormat>) {
        super(...args)
        made.count += 1
      }
    },
    NumberFormat: class extends NumberFormat {
      constructor(...args: ConstructorParameters<typeof NumberFormat>) {
        super(...args)
        made.count += 1
      }
    },
  }
  Object.assign(Intl, counted)
  return {
    made,
    restore: () => {
      Object.assign(Intl, { DateTimeFormat, RelativeTimeFormat, NumberFormat })
    },
  }
}

test("the cards' dates and costs build their Intl formatters once, however many cards there are", async () => {
  const formatters = countFormatters()
  try {
    ;(await renderBoard(10)).unmount()
    formatters.made.count = 0
    ;(await renderBoard(10)).unmount()
    const forFew = formatters.made.count
    formatters.made.count = 0
    await renderBoard(60)
    expect(formatters.made.count).toBe(forFew)
  } finally {
    formatters.restore()
  }
})

test("selecting a task or switching the view leaves the summary as it was; a filter renders it again", async () => {
  render(<AgentTaskBoard tasks={sampleTasks} mode="snapshot" generatedAt={GENERATED_AT} detailPresentation="side" />)
  await tick()
  summaryRenders.count = 0
  const steady = await agent.act({
    steps: [
      { ref: "Agent tasks", action: "selectTask", args: ["T-014"] },
      { ref: "Agent tasks", action: "selectTask", args: ["T-015"] },
      { ref: "Agent tasks", action: "setView", args: ["table"] },
    ],
  })
  expect(steady.ok, steady.error?.message).toBe(true)
  expect(summaryRenders.count).toBe(0)
  const filtered = await agent.act({ steps: [{ ref: "Agent tasks", action: "filter", args: [{ profile: "review" }] }] })
  expect(filtered.ok, filtered.error?.message).toBe(true)
  expect(summaryRenders.count).toBeGreaterThan(0)
})
