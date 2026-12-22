import { fuzzyScore } from "@ui-sdk/react/text-match"

import type { DocPage } from "./pages"

const words = (text: string) => ` ${text.toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, " ")} `

/**
 * How well a page answers a search, 0 when it doesn't: its title first, then its other names, then its description.
 * The description counts only for whole words, so "kanban" finds the board while "form" doesn't find every page that
 * says "format".
 */
function pageScore(page: DocPage, query: string) {
  const typed = words(query)
  if (!typed.trim()) return 1
  const title = fuzzyScore(page.title, query)
  const named = Math.max(0, ...page.keywords.map((keyword) => fuzzyScore(keyword, query))) * 0.9
  const described = typed.trim().length > 2 && words(page.description).includes(typed) ? 0.5 : 0
  return Math.max(title, named, described)
}

/** The pages that answer a search, best first; pages that score the same keep the sidebar's order. */
function rankPages(pages: readonly DocPage[], query: string) {
  return pages
    .map((page, index) => ({ page, index, score: pageScore(page, query) }))
    .filter((entry) => entry.score > 0)
    .toSorted((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.page)
}

export { pageScore, rankPages }
