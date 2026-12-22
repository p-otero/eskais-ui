import { resolve } from "node:path"

import { rolldown } from "rolldown"
import { expect, test } from "vitest"

const src = resolve(import.meta.dirname, "..", "..", "src")
const entryId = "\0block-entry.tsx"
const external = /^(react|react-dom|@tanstack\/[\w-]+)(\/.*)?$/
const engine =
  /[\\/]src[\\/](app[\\/](define-app|app-describe)|action[\\/]action|approval[\\/]governed|rules[\\/][\w-]+|audit[\\/][\w-]+)\.ts$/

const blockWithoutActions = `
  import { DataLayer, useSession } from "@eskais/app-sdk/react"
  function Greeting() {
    const session = useSession()
    return session.user === null ? "Signed out" : "Signed in"
  }
  export const Page = ({ user }: { user: unknown }) => <DataLayer user={user}><Greeting /></DataLayer>
`

async function modulesOf(source: string): Promise<string[]> {
  const bundle = await rolldown({
    input: entryId,
    external,
    logLevel: "silent",
    resolve: { alias: { "@eskais/app-sdk/react": resolve(src, "react", "index.ts") } },
    transform: { jsx: "react-jsx" },
    plugins: [
      {
        name: "block-entry",
        resolveId: (id) => (id === entryId ? id : undefined),
        load: (id) => (id === entryId ? { code: source, moduleType: "tsx" } : undefined),
      },
    ],
  })
  try {
    const { output } = await bundle.generate({ format: "es" })
    return output.flatMap((chunk) =>
      chunk.type === "chunk"
        ? Object.entries(chunk.modules).flatMap(([id, info]) => (info.renderedLength > 0 ? [id] : []))
        : [],
    )
  } finally {
    await bundle.close()
  }
}

test("a block that mounts a DataLayer and checks or runs nothing loads none of the engine", async () => {
  const modules = await modulesOf(blockWithoutActions)
  expect(modules.some((id) => id.endsWith("data-layer.tsx"))).toBe(true)
  expect(modules.filter((id) => engine.test(id))).toEqual([])
}, 60_000)
