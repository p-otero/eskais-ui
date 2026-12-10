import { act, render } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { expect, test } from "vitest"

import { appearance } from "../apps/site/src/appearance"
import { AppearanceBar } from "../apps/site/src/landing/appearance-bar"

const agent = createAgent()

test("the landing's appearance bar names every control, and an agent sets the page's appearance", async () => {
  render(<AppearanceBar />)
  const labels = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more")
    .map((entry) => entry.label)
  expect(labels).toEqual(expect.arrayContaining(["Colour scheme", "Radius", "Density", "Style"]))

  for (const [ref, value] of [
    ["Radius", "Full"],
    ["Density", "Compact"],
    ["Style", "Glass"],
    ["Colour scheme", "Dark"],
  ]) {
    const result = await act(() => agent.act({ steps: [{ ref: ref!, action: "setValue", args: [value!] }] }))
    expect(result.ok, `${ref} ${value}: ${result.error?.message ?? ""}`).toBe(true)
  }
  expect(appearance.radius.get().value).toBe("full")
  expect(appearance.density.get().value).toBe("compact")
  expect(appearance.theme.get().value).toBe("glass")
  expect(appearance.colorScheme.get().value).toBe("dark")
})
