import { createSession, defineCommand } from "@eskais/app-sdk"
import type { CommandRunOptions } from "@eskais/app-sdk"

const session = createSession({ user: { id: 1 } })

export const reindex = defineCommand({ id: "reindex", label: "Reindex", keywords: ["search"], run: () => "done" })
export const words = reindex.options.keywords
export const shown = reindex.check({ session })
export const runOptions: CommandRunOptions = { session }
export const ran = reindex.execute(runOptions)
