/** The parts of `perf:ci` CI runs on a machine each, with the kinds of budget each measures. */
const perfParts = {
  keys: ["labels", "layers"],
  loads: ["firstScreens", "vitals"],
  sizes: ["bundles", "appSdkEntries"],
}

/** The parts with something to measure in a selection of budgets by kind, all of them without one. */
function partsOf(selection) {
  if (!selection) return Object.keys(perfParts)
  const measured = Object.values(perfParts).flat()
  const orphan = Object.keys(selection).find((kind) => !measured.includes(kind))
  if (orphan) throw new Error(`No part of perf:ci measures ${orphan}: add it to tooling/perf/parts.mjs`)
  return Object.keys(perfParts).filter((part) => perfParts[part].some((kind) => selection[kind]?.length > 0))
}

export { partsOf, perfParts }
