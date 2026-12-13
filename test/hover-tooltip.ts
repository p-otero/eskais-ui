import { act } from "@testing-library/react"
import type { UserEvent } from "@testing-library/user-event"
import { vi } from "vitest"

// Perf: a tooltip opens after resting 600 ms on its trigger; the clock jumps past it instead of waiting. It still
// moves with real time so Testing Library's own zero-delay waits around the hover resolve.
async function hoverPastDelay(user: UserEvent, element: Element, delay = 600) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true })
  try {
    await user.hover(element)
    act(() => {
      vi.advanceTimersByTime(delay)
    })
  } finally {
    vi.useRealTimers()
  }
}

export { hoverPastDelay }
