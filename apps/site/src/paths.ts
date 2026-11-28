const componentPath = (name: string) => `/docs/components/${name}`
const guidePath = (slug: string) => `/docs/${slug}`

const docsHome = guidePath("installation")

export { componentPath, docsHome, guidePath }
