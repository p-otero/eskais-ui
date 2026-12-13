import { use } from "react"

import { CodeTabs } from "@/components/ui/code-tabs"

const sources = import.meta.glob<string>("../../demo/**/*.{ts,tsx,json}", {
  query: "?raw",
  import: "default",
})

const order = ["app.tsx", "orders.tsx", "customers.tsx", "products.ts", "nav.ts", "permissions.ts"]

const rank = (file: string) => {
  const index = order.indexOf(file)
  return index === -1 ? order.length : index
}

const languageOf = (file: string) => (file.endsWith(".json") ? "json" : file.endsWith(".tsx") ? "tsx" : "ts")

const loading = Promise.all(
  Object.entries(sources).map(async ([path, load]) => {
    const file = path.replace("../../demo/", "")
    return {
      title: file,
      code: await load(),
      language: languageOf(file),
    } as const
  }),
).then((files) => files.toSorted((a, b) => rank(a.title) - rank(b.title) || a.title.localeCompare(b.title)))

/** Every file of the demo, as it is in the repository. */
export default function DemoSource() {
  return <CodeTabs aria-label="The demo's source" files={use(loading)} maxHeight="32rem" />
}
