import { describe, expect, it } from "vitest"

import { docPages, docSections } from "../apps/site/src/pages"
import { rankPages } from "../apps/site/src/search-rank"

const titles = (query: string) => rankPages(docPages, query).map((page) => page.title)

describe("site search", () => {
  it("puts a title that starts with the search before one that only contains it", () => {
    const form = titles("form")
    expect(form[0]).toBe("Form")
    expect(form.indexOf("Forms and flows")).toBeLessThan(form.indexOf("Performance"))
    expect(titles("table")[0]).toBe("Table")
    expect(titles("data table")[0]).toBe("Data Table")
  })

  it("finds a page by a whole word of its description", () => {
    expect(titles("virtualized").length).toBeGreaterThan(0)
    expect(titles("kanban")).toContain("Board")
  })

  it("keeps every page, in the sidebar's order, before anything is typed", () => {
    expect(rankPages(docPages, "  ")).toEqual(docPages)
  })

  it("names every sidebar section once, so each keeps its own open state", () => {
    const names = docSections.map((section) => section.name)
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([])
  })
})
