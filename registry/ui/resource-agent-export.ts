import type { Resource, Session } from "@eskais/app-sdk"
import type { Export } from "@eskais/app-sdk/files"

import type { ExporterOption } from "@/components/ui/resource-export"
import { permitted } from "@/components/ui/resource-kit"
import { LoadStart, lazyModule } from "@/components/ui/use-lazy-module"

// Perf: what builds an export over the table's columns loads when an agent first asks for one.
const exportPart = lazyModule(() => import("@/components/ui/resource-export"), {
  start: LoadStart.used,
})

type AgentExporter<T, Id, F> = () => Promise<{
  chosen: Export<T, Id, F> | undefined
  run: typeof import("@/components/ui/resource-export").agentExport
}>

/** What an agent's `export` writes with: the table's own, or CSV of the shown columns. Built on the first ask, then kept. */
function agentExporter<T, Id, F>(
  resource: Resource<T, Id, F>,
  exporter: ExporterOption<T, Id, F> | undefined,
  session: Session | undefined,
): AgentExporter<T, Id, F> {
  let chosen: ReturnType<AgentExporter<T, Id, F>> | undefined
  return async () => {
    chosen ??= exportPart.load().then(({ exporterOf, agentExport }) => ({
      chosen: exporterOf(
        resource,
        exporter === undefined || exporter === false ? true : exporter,
        permitted(resource.columns(), session).filter((column) => !column.hidden),
      ),
      run: agentExport,
    }))
    return chosen
  }
}

export { agentExporter }
export type { AgentExporter }
