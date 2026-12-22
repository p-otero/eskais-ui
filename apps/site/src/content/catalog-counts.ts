import { findItem } from "../registry"
import { categories } from "./categories"

const types = categories.flatMap((category) => category.items).map((name) => findItem(name)?.type)

const catalogCounts = {
  components: types.filter((type) => type === "registry:ui").length,
  blocks: types.filter((type) => type === "registry:block").length,
  modules: types.filter((type) => type === "registry:lib").length,
  total: types.length,
}

const catalogSummary = `${String(catalogCounts.components)} components, ${String(catalogCounts.blocks)} blocks and ${String(catalogCounts.modules)} modules`

export { catalogCounts, catalogSummary }
