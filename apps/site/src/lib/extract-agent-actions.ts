import { indexAfterClosingBracket } from "./source-scan.ts"

/** A primitive's name and the `agent.actions` an agent can call on it, in the order the source lists them. */
type AgentActions = { primitive: string; actions: string[] }

const primitiveStart = /definePrimitive\(\s*\{\s*name:\s*"([^"]+)"/g

/** Reads every `definePrimitive({ name, …, agent: { actions: [...] } })` in a source file. */
function extractAgentActions(source: string): AgentActions[] {
  const found: AgentActions[] = []
  for (const match of source.matchAll(primitiveStart)) {
    const open = source.indexOf("{", match.index)
    const body = source.slice(open, indexAfterClosingBracket(source, open))
    const agent = /\n {2}agent:\s*\{[\s\S]*?\bactions:\s*\[([^\]]*)\]/.exec(body)
    const actions = [...(agent?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((entry) => entry[1]!)
    if (actions.length > 0) found.push({ primitive: match[1]!, actions })
  }
  return found
}

export { extractAgentActions }
export type { AgentActions }
