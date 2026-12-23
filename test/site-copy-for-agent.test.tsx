import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, describe, expect, test, vi } from "vitest"

import { CopyForAgent } from "../apps/site/src/docs/copy-for-agent"
import type { ItemDetails } from "../apps/site/src/docs/item-details"
import { itemBrief } from "../apps/site/src/docs/item-markdown"
import { findItem } from "../apps/site/src/registry"
import { shadcn } from "../apps/site/src/release"

vi.mock("../apps/site/src/docs/agent-brief", () => ({
  agentBrief: async (route: string) => `# Brief\n\nFull docs as Markdown: https://ui.eskais.com${route}.md\n`,
}))

afterEach(cleanup)

describe("Copy for agent", () => {
  test("copies the page's brief from the keyboard, says so and shows it was copied", async () => {
    const user = userEvent.setup()
    render(<CopyForAgent route="/docs/components/button" />)
    const button = screen.getByRole("button", { name: "Copy for agent" })
    await user.tab()
    expect(document.activeElement).toBe(button)
    await user.keyboard("{Enter}")
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Copied" })))
    expect(await navigator.clipboard.readText()).toBe(
      "# Brief\n\nFull docs as Markdown: https://ui.eskais.com/docs/components/button.md\n",
    )
    await waitFor(() => expect(document.body.textContent).toContain("Copied for your agent"))
  })

  test("is a button agents can press by its name", () => {
    render(<CopyForAgent route="/docs/theming" />)
    const entry = createAgent()
      .snapshot()
      .find((item) => item.label === "Copy for agent")
    expect(entry).toMatchObject({ component: "button" })
  })
})

describe("the brief", () => {
  test("holds the install command, the props, the agent actions and the Markdown link", () => {
    const details: ItemDetails = {
      dependencies: [],
      registryDependencies: [],
      modules: [
        {
          path: "registry/ui/search-field.tsx",
          api: {
            exports: ["SearchField"],
            types: [],
            components: [
              {
                name: "SearchField",
                props: [
                  { name: "label", type: "string", optional: false },
                  { name: "onSearch", type: "(query: string) => void", optional: true },
                ],
                inherits: [],
              },
            ],
          },
        },
      ],
      agentActions: [{ primitive: "search-field", actions: ["submit"] }],
    }
    const brief = itemBrief(findItem("search-field")!, details)
    expect(brief).toContain(`npx ${shadcn} add @eskais/search-field`)
    expect(brief).toContain("- SearchField: label, onSearch?")
    expect(brief).toContain("- `search-field`: `submit`")
    expect(brief).toContain("Exposes a submit action to agents")
    expect(brief).toContain("Full docs as Markdown: https://ui.eskais.com/docs/components/search-field.md")
  })
})
