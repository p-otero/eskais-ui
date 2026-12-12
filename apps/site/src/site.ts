import { registryUrl } from "./release"

const siteOrigin = "https://ui.eskais.com"
const siteName = "Eskais UI"
const tagline =
  "Agent-native, accessible React components on Vercel UI SDK, styled with Tailwind v4 and installed with shadcn."
const landingDescription =
  "Agent-ready, accessible React components on Vercel UI SDK, with runtime themes, density and radius, and App SDK for data apps. Installed with shadcn."
const repositoryUrl = "https://github.com/p-otero/eskais-ui"

/** What `llms.txt` says before its index. */
const llmsIntro = {
  name: siteName,
  summary: tagline,
  details: [
    `Eskais UI is a shadcn registry. Add it to a project once with \`npx shadcn@latest registry add "@eskais=${registryUrl}"\`, then add any item with \`npx shadcn@latest add @eskais/<item>\`. The files land in the project as source.`,
    "Every control is a Vercel UI SDK part, so an agent reads the page with `agent.snapshot()` and operates it through UI SDK's agent bridge and WebMCP tools; components that ship their own behaviour list their agent actions on their page. App SDK (`@eskais/app-sdk`) is the data layer for apps: resources, views with URL state, actions, navigation and permissions.",
    "Each link below is the Markdown of a docs page: its prose, install command, API, agent actions and code samples.",
  ].join("\n\n"),
}

/** The theme's `--background` in light and dark, as the browser paints it. */
const themeColors = { light: "#ffffff", dark: "#000000" }

/** What 404.html is prerendered as; a page can't have this address. */
const notFoundRoute = "/404"

/** A page's address as Pages serves it: folders end in a slash, a fragment follows it. */
function hrefFor(route: string) {
  const [path = "/", hash] = route.split("#")
  const target = path === "/" ? "/" : `${path}/`
  return hash ? `${target}#${hash}` : target
}

const absoluteUrl = (route: string) => `${siteOrigin}${hrefFor(route)}`

export {
  absoluteUrl,
  llmsIntro,
  hrefFor,
  landingDescription,
  notFoundRoute,
  repositoryUrl,
  siteName,
  siteOrigin,
  tagline,
  themeColors,
}
