const siteOrigin = "https://ui.eskais.com"
const siteName = "Eskais UI"
const tagline =
  "Agent-native, accessible React components on Vercel UI SDK, styled with Tailwind v4 and installed with shadcn."
const landingDescription =
  "Agent-ready, accessible React components on Vercel UI SDK, with runtime themes, density and radius, and App SDK for data apps. Installed with shadcn."
const repositoryUrl = "https://github.com/p-otero/eskais-ui"

/** The theme's `--background` in light and dark, as the browser paints it. */
const themeColors = { light: "#ffffff", dark: "#0a0a0a" }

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
  hrefFor,
  landingDescription,
  notFoundRoute,
  repositoryUrl,
  siteName,
  siteOrigin,
  tagline,
  themeColors,
}
