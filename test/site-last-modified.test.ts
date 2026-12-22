import { describe, expect, it } from "vitest"

import { newestDates, pageDates } from "../apps/site/build/page-dates"

const log = [
  "",
  "2026-12-10T10:00:00+01:00\n\nregistry/ui/button.tsx\napps/site/src/guides/theming.tsx\n",
  "2026-12-12T09:00:00+01:00\n\napps/site/src/examples/button/variants.tsx\n",
  "2026-12-01T00:00:00+00:00\n\nregistry/ui/button.tsx\napps/site/src/landing/hero.tsx\n",
].join("\0")

describe("sitemap dates", () => {
  it("keep each file's newest commit, in UTC", () => {
    const dates = newestDates(log)
    expect(dates.get("registry/ui/button.tsx")).toBe("2026-12-10T09:00:00Z")
    expect(dates.get("apps/site/src/landing/hero.tsx")).toBe("2026-12-01T00:00:00Z")
  })

  it("date a page by its own sources, and the catalogue by its newest component", () => {
    const routes = ["/", "/docs/theming", "/docs/components/button", "/docs/components", "/docs/nothing"]
    const itemFiles = new Map([["button", ["registry/ui/button.tsx"]]])
    expect(
      pageDates(
        routes.map((path) => ({ path })),
        newestDates(log),
        itemFiles,
      ),
    ).toEqual({
      "/": "2026-12-01T00:00:00Z",
      "/docs/theming": "2026-12-10T09:00:00Z",
      "/docs/components/button": "2026-12-12T08:00:00Z",
      "/docs/components": "2026-12-12T08:00:00Z",
    })
  })
})
