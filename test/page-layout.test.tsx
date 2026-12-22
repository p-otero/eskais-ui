import { act, render, screen } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { expect, expectTypeOf, test, vi } from "vitest"

import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/ui/page-header"
import { PageLayout, PageLayoutVariant, type PageLayoutProps } from "@/components/ui/page-layout"

import { axeViolations } from "./axe"

const agent = createAgent()

test("a page layout is a centered column with the header first and no landmark of its own", async () => {
  const { container } = render(
    <PageLayout header={<PageHeader title="Projects" />}>
      <p>Body</p>
    </PageLayout>,
  )
  const root = container.querySelector("[data-slot=page-layout]")!
  const content = root.querySelector("[data-slot=page-layout-content]")!
  expect(root.tagName).toBe("DIV")
  expect(root.getAttribute("data-width")).toBe("dense")
  expect(root.className).toContain("px-section")
  expect(content.className).toContain("gap-section")
  expect(content.className).toContain("max-w-295")
  expect(content.firstElementChild?.getAttribute("data-slot")).toBe("page-header")
  expect(screen.queryByRole("main")).toBeNull()
  expect(await axeViolations(container)).toEqual([])
})

test("widths cap the content, and the workspace variant drops padding and cap", () => {
  const { container, rerender } = render(<PageLayout width="wide">x</PageLayout>)
  const content = () => container.querySelector("[data-slot=page-layout-content]")!
  expect(content().className).toContain("max-w-360")
  rerender(<PageLayout width="full">x</PageLayout>)
  expect(content().className).not.toMatch(/max-w-/)
  const ignoredWidth = { variant: PageLayoutVariant.workspace, width: "dense" } as const
  // @ts-expect-error the workspace variant takes no width
  rerender(<PageLayout {...ignoredWidth}>x</PageLayout>)
  const root = container.querySelector("[data-slot=page-layout]")!
  expect(root.getAttribute("data-variant")).toBe("workspace")
  expect(root.className).not.toMatch(/\bp[xy]-/)
  expect(content().className).not.toMatch(/max-w-|gap-section/)
})

test("the workspace variant rejects a width at compile time", () => {
  /* oxlint-disable p-otero/no-loose-semantic-literals -- the props as a consumer writes them, literals included */
  expectTypeOf<{ variant: "workspace"; width: "full" }>().not.toExtend<PageLayoutProps>()
  expectTypeOf<{ variant: typeof PageLayoutVariant.workspace; width: "full" }>().not.toExtend<PageLayoutProps>()
  expectTypeOf<{ variant: "workspace" }>().toExtend<PageLayoutProps>()
  expectTypeOf<{ variant: "default"; width: "full" }>().toExtend<PageLayoutProps>()
  expectTypeOf<{ width: "wide" }>().toExtend<PageLayoutProps>()
  /* oxlint-enable p-otero/no-loose-semantic-literals */
  const ignored = (
    <PageLayout
      variant="workspace"
      // @ts-expect-error `width` has no effect with the workspace variant
      // oxlint-disable-next-line eskais/no-ignored-props -- the type error is what this checks
      width="full"
    />
  )
  const padded = <PageLayout variant={PageLayoutVariant.default} width="full" />
  expect([ignored, padded]).toHaveLength(2)
})

test("as main renders the main landmark with a focusable #main target", async () => {
  const { container, rerender } = render(<PageLayout as="main">Body</PageLayout>)
  const main = screen.getByRole("main")
  expect(main.id).toBe("main")
  expect(main.tabIndex).toBe(-1)
  expect(await axeViolations(container)).toEqual([])
  rerender(
    <PageLayout as="main" id="content">
      Body
    </PageLayout>,
  )
  expect(screen.getByRole("main").id).toBe("content")
})

test("the layout is never a live region, even while its content changes", () => {
  const { container, rerender } = render(<PageLayout as="main">Loading</PageLayout>)
  rerender(<PageLayout as="main">Loaded</PageLayout>)
  const root = container.querySelector("[data-slot=page-layout]")!
  for (const element of [root, ...root.querySelectorAll("*")]) {
    expect(element.hasAttribute("aria-live")).toBe(false)
    expect(element.getAttribute("role") ?? "").not.toMatch(/status|alert|log/)
  }
})

test("an agent finds the controls inside a page by name", async () => {
  const create = vi.fn()
  render(
    <PageLayout
      as="main"
      header={<PageHeader title="Projects" actions={<Button onClick={create}>New project</Button>} />}
    >
      <p>Body</p>
    </PageLayout>,
  )
  const entries = agent.snapshot().filter((entry) => !entry.offPage)
  for (const entry of entries) expect(entry.label, `${entry.component} has no name`).toBeTruthy()
  const result = await act(() => agent.act({ steps: [{ ref: "New project", action: "press" }] }))
  expect(result.ok, result.error?.message).toBe(true)
  expect(create).toHaveBeenCalledOnce()
})
