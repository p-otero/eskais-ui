import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, test, vi } from "vitest"

import { SettingsPage, SettingsSection } from "@/components/ui/settings-page"

function Page() {
  return (
    <SettingsPage>
      <SettingsSection id="account" title="Account">
        Name
      </SettingsSection>
      <SettingsSection id="danger" title="Danger zone">
        Delete
      </SettingsSection>
    </SettingsPage>
  )
}

const picker = () => screen.getByRole("combobox", { name: "Go to section" })

async function closed() {
  await waitFor(() => {
    expect(screen.queryByRole("listbox")).toBeNull()
  })
}

test("choosing a section in the picker with the keyboard moves focus to its heading, not back to the picker", async () => {
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined)
  const user = userEvent.setup()
  render(<Page />)
  picker().focus()
  await user.keyboard("{Enter}")
  await screen.findByRole("option", { name: "Danger zone" })
  await user.keyboard("{End}{Enter}")
  await closed()
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Danger zone" }))

  picker().focus()
  await user.keyboard("{Enter}")
  await screen.findByRole("option", { name: "Danger zone" })
  await user.keyboard("{Escape}")
  await closed()
  expect(document.activeElement).toBe(picker())
})
