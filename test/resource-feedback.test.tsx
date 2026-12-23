import { defineAction, defineApp, FeedbackPlace } from "@eskais/app-sdk"
import { DataLayer, useAction } from "@eskais/app-sdk/react"
import { fireEvent, render, screen } from "@testing-library/react"
import { expect, test } from "vitest"

import { FeedbackRegion } from "@/components/ui/resource-feedback"

test("a failure whose place is the page shows as an alert at the FeedbackRegion, until a run goes through", async () => {
  let fails = true
  const save = defineAction({
    id: "report.save",
    label: "Save",
    success: "Saved.",
    error: "Someone saved it first.",
    run: () => (fails ? Promise.reject(new Error("409")) : Promise.resolve()),
  })
  const app = defineApp({ actions: [save], feedback: { error: { place: FeedbackPlace.page } } })
  function SaveButton() {
    const action = useAction(save)
    return (
      <button type="button" onClick={action.props.onClick}>
        Save
      </button>
    )
  }
  const { container } = render(
    <DataLayer app={app}>
      <FeedbackRegion />
      <SaveButton />
    </DataLayer>,
  )
  const region = container.querySelector("[data-slot=feedback-region]")!
  expect(region.childElementCount).toBe(0)

  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  const alert = await screen.findByRole("alert")
  expect(region.contains(alert)).toBe(true)
  expect(alert.dataset.tone).toBe("destructive")
  expect(alert.textContent).toContain("Someone saved it first.")

  fails = false
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  const done = await screen.findByRole("status")
  expect(done.dataset.tone).toBe("success")
  expect(screen.queryByRole("alert")).toBeNull()
})
