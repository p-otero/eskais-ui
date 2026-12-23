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
  /**
   * Everything `shadcn add` installs for the item, through every registry dependency: items, files, npm packages, and
   * the theme items among them, which add CSS to the project's stylesheet.
   */
  install?: { items: number; files: number; packages: string[]; themes?: string[] }
  /** What the item's example imports that installing the item doesn't bring. */
  exampleNeeds?: { items: string[]; packages: string[] }
}

export type { ItemDetails }
