import type { ApiModule } from "../lib/extract-api"

type ItemDetails = {
  docs?: string
  dependencies: string[]
  registryDependencies: string[]
  /** The item's own source files, with what each exports. */
  modules: { path: string; api: ApiModule }[]
}

export type { ItemDetails }
