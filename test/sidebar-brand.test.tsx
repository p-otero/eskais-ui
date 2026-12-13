import { render, screen } from "@testing-library/react"
import { expect, test } from "vitest"

import { SidebarBrand } from "@/components/ui/sidebar-brand"

const Mark = () => <svg data-testid="mark" />

test("draws the icon on a primary tile by default", () => {
  render(<SidebarBrand icon={<Mark />} title="Acme" />)
  const icon = screen.getByTestId("mark").parentElement
  expect(icon?.getAttribute("data-slot")).toBe("sidebar-brand-icon")
  expect(icon?.className).toContain("bg-primary")
})

test("tile={false} draws a logo as itself, in the text colour", () => {
  render(<SidebarBrand icon={<Mark />} tile={false} title="Acme" />)
  const icon = screen.getByTestId("mark").parentElement
  expect(icon?.className).not.toContain("bg-primary")
  expect(icon?.className).toContain("text-foreground")
})
