const componentsIndexPath = "/docs/components"
const componentPath = (name: string) => `${componentsIndexPath}/${name}`
const guidePath = (slug: string) => `/docs/${slug}`

const docsHome = guidePath("installation")

/** The page's Markdown, beside its folder: `/docs/components/button.md` for `/docs/components/button/`. */
const markdownPath = (route: string) => `${route.replace(/\/$/, "")}.md`

/** Where the build writes a page's own social card: `/og/docs/components/button.png` for `/docs/components/button`. */
const socialCardPath = (route: string) => `/og${route}.png`

export { componentPath, componentsIndexPath, docsHome, guidePath, markdownPath, socialCardPath }
