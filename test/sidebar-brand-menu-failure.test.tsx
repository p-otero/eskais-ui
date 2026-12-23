import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

let loads = 0

// Spec: `vi.resetModules` gives the test a menu nobody has loaded yet, as a browser that opens the page.
beforeEach(() => {
  vi.resetModules()
  loads = 0
  vi.doMock("@/components/ui/sidebar-brand-menu", (original) => {
    loads += 1
    return loads === 1 ? Promise.reject(new Error("The chunk failed to load.")) : original()
  })
})

afterEach(() => {
  cleanup()
  vi.doUnmock("@/components/ui/sidebar-brand-menu")
})

test("a brand whose menu couldn't load asks for it again when pressed, and opens it", async () => {
  const { DropdownMenuItem } = await import("@/components/ui/dropdown-menu")
  const { SidebarBrand } = await import("@/components/ui/sidebar-brand")
  const user = userEvent.setup({ delay: null })
  render(
    <SidebarBrand icon={<svg />} title="Acme" menu={<DropdownMenuItem value="other">Other team</DropdownMenuItem>} />,
  )
  const brand = screen.getByRole("button", { name: "Acme" })
  expect(brand.getAttribute("aria-haspopup")).toBe("menu")
  expect(brand.getAttribute("data-slot")).toBe("sidebar-brand")
  await waitFor(() => expect(loads).toBe(1))
  // Spec: the load has failed by the press, which would otherwise wait for it and fail with it.
  await new Promise((settled) => setTimeout(settled))
  await user.click(brand)
  const first = await screen.findByRole("menuitem", { name: "Other team" })
  await waitFor(() => expect(document.activeElement).toBe(first))
  expect(loads).toBe(2)
})
