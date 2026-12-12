import type { AgentActions } from "../lib/extract-agent-actions"
import type { ApiModule } from "../lib/extract-api"

type ItemDetails = {
  docs?: string
  dependencies: string[]
  registryDependencies: string[]
  /** The item's own source files, with what each exports. */
  modules: { path: string; api: ApiModule }[]
  /** What the item's own primitives offer agents, by primitive. */
  agentActions?: AgentActions[]
}

export type { ItemDetails }
