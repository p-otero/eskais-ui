import { StrictMode } from "react"
import { prerender } from "react-dom/static"

import { appearanceScript } from "@/components/ui/appearance"

import { App } from "./app"
import { appearance } from "./appearance"
import { pageMarkdown } from "./docs/page-markdown"
import { markdownPath, socialCardPath } from "./paths"
import { startAt } from "./router"
import { notFound, routes } from "./routes"
import { siteFiles } from "./seo/files"
import { llmsFiles } from "./seo/llms"
import { headHtml } from "./seo/html"
import { absoluteUrl } from "./site"

/** The page's markup, with everything lazy in place. One route at a time: the current one is module state. */
async function renderPage(path: string) {
  startAt(path)
  const errors: unknown[] = []
  const { prelude } = await prerender(
    <StrictMode>
      <App />
    </StrictMode>,
    {
      // Spec: past this size React moves a Suspense boundary's content to the end and swaps it in with a script, which a
      // reader without JavaScript never sees.
      progressiveChunkSize: Number.MAX_SAFE_INTEGER,
      onError: (error) => void errors.push(error),
    },
  )
  const html = await new Response(prelude).text()
  return { html, errors }
}

/** The inline script that puts the reader's saved appearance on `<html>` before the first paint. */
const appearanceHead = () => appearanceScript(appearance)

export {
  absoluteUrl,
  appearanceHead,
  headHtml,
  llmsFiles,
  markdownPath,
  notFound,
  pageMarkdown,
  renderPage,
  routes,
  siteFiles,
  socialCardPath,
}
