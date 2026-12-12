import { docSections, findPage } from "../pages"
import { markdownPath } from "../paths"
import { findRoute } from "../routes"
import { llmsIntro, siteOrigin } from "../site"

/** The docs pages that have a `.md`: every guide and component page in the sidebar. */
const markdownRoutes = () => docSections.flatMap((section) => section.pages.map((page) => page.route))

const markdownOf = (path: string) => {
  const route = path.replace(/\/$/, "")
  return findPage(route) ? markdownPath(route) : undefined
}

type MarkdownPage = { route: string; markdown: string }

function markdownOrder(pages: readonly MarkdownPage[]) {
  const order = markdownRoutes()
  return pages.toSorted((a, b) => order.indexOf(a.route) - order.indexOf(b.route))
}

const pageLink = ({ route, title }: { route: string; title: string }) =>
  `- [${title}](${siteOrigin}${markdownPath(route)}): ${findRoute(route).description}`

/** `/llms.txt` (llmstxt.org): what the site is, then every docs page's `.md` with its one-line description. */
function llmsTxt(intro: { name: string; summary: string; details: string }) {
  return [
    `# ${intro.name}`,
    "",
    `> ${intro.summary}`,
    "",
    intro.details,
    "",
    ...docSections.flatMap((section) => [`## ${section.name}`, "", ...section.pages.map(pageLink), ""]),
    "## Optional",
    "",
    `- [Every page in one file](${siteOrigin}/llms-full.txt): the guides in full and a summary of every component page (install, usage, props, agent actions), concatenated.`,
    `- [Registry index](${siteOrigin}/r/registry.json): every item shadcn can add, as JSON.`,
    "",
  ].join("\n")
}

function llmsFullTxt(header: string, pages: readonly MarkdownPage[]) {
  const body = pages.map(
    ({ route, markdown }) => `---\n\nSource: ${siteOrigin}${markdownPath(route)}\n\n${markdown.trim()}\n`,
  )
  return `${header.trim()}\n\n${body.join("\n")}`
}

/** `llms.txt` and `llms-full.txt`, from the `.md` of every docs page. */
function llmsFiles(pages: readonly MarkdownPage[]) {
  const index = llmsTxt(llmsIntro)
  return { "llms.txt": index, "llms-full.txt": llmsFullTxt(index.split("\n## ")[0]!, markdownOrder(pages)) }
}

export { llmsFiles, llmsTxt, markdownOf, markdownRoutes }
export type { MarkdownPage }
