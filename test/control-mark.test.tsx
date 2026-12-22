import { fireEvent, render, waitFor } from "@testing-library/react"
import { beforeAll, expect, test, vi } from "vitest"

import { ControlMarkLook, ControlMarks } from "@/components/ui/control-mark"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { PageAssistant } from "@/components/ui/page-assistant"
import { StepComponent } from "@/lib/page-step"
import { onPageChange } from "@/lib/page-step-changes"

// Workaround: the marks find their controls on timers and in React at once, which never ends inside "act".
beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = false
})

vi.setConfig({ testTimeout: 15_000 })

function Form({ count }: { count: number }) {
  const labels = Array.from({ length: count }, (_, index) => `Field ${String(index + 1)}`)
  return (
    <>
      {labels.map((label) => (
        <Field key={label}>
          <FieldLabel>{label}</FieldLabel>
          <Input />
        </Field>
      ))}
      <PageAssistant>
        <ControlMarks
          targets={labels.map((label) => ({ component: StepComponent.field, label }))}
          look={ControlMarkLook.pointed}
        />
      </PageAssistant>
    </>
  )
}

const rings = () => document.querySelectorAll('[data-slot="control-mark"]')
const outlined = () => document.querySelectorAll("[data-assistant-mark]")

test("a few marks are rings above the page", async () => {
  render(<Form count={3} />)
  await waitFor(() => {
    expect(rings()).toHaveLength(3)
  })
  expect(outlined()).toHaveLength(0)
})

test("many marks are the controls' own outlines, gone with the marks", async () => {
  const { unmount } = render(<Form count={12} />)
  await waitFor(() => {
    expect(outlined()).toHaveLength(12)
  })
  expect(rings()).toHaveLength(0)
  expect(outlined()[0]?.getAttribute("data-assistant-mark")).toBe(ControlMarkLook.pointed)
  unmount()
  expect(outlined()).toHaveLength(0)
})

test("a value typed with nothing else changed wakes only who reads values", async () => {
  render(<input aria-label="Name" />)
  const reader = vi.fn()
  const placer = vi.fn()
  const stops = [onPageChange(reader), onPageChange(placer, { whenTyped: false })]
  fireEvent.input(document.querySelector("input")!, { target: { value: "typed" } })
  await waitFor(() => {
    expect(reader).toHaveBeenCalledOnce()
  })
  expect(placer).not.toHaveBeenCalled()
  document.body.append(document.createElement("p"))
  await waitFor(() => {
    expect(placer).toHaveBeenCalledOnce()
  })
  for (const stop of stops) stop()
})
