const componentPath = (name: string) => `/docs/components/${name}`
const guidePath = (slug: string) => `/docs/${slug}`

const docsHome = guidePath("installation")

/** The page's Markdown, beside its folder: `/docs/components/button.md` for `/docs/components/button/`. */
const markdownPath = (route: string) => `${route.replace(/\/$/, "")}.md`

export { componentPath, docsHome, guidePath, markdownPath }
