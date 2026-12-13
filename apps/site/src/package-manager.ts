import { registryUrl } from "./release"

const packageManagers = [
  { name: "npm", dlx: "npx", install: "npm install", exec: "npx" },
  { name: "pnpm", dlx: "pnpm dlx", install: "pnpm add", exec: "pnpm exec" },
  { name: "bun", dlx: "bunx --bun", install: "bun add", exec: "bunx" },
] as const

type PackageManager = (typeof packageManagers)[number]
type PackageManagerName = PackageManager["name"]

const defaultPackageManager: PackageManagerName = "npm"
const storageKey = "eskais-site-package-manager"
const listeners = new Set<() => void>()

const isPackageManagerName = (value: unknown): value is PackageManagerName =>
  packageManagers.some((manager) => manager.name === value)

function readPackageManager(): PackageManagerName {
  try {
    const saved = localStorage.getItem(storageKey)
    return isPackageManagerName(saved) ? saved : defaultPackageManager
  } catch {
    return defaultPackageManager
  }
}

function savePackageManager(name: PackageManagerName) {
  try {
    localStorage.setItem(storageKey, name)
  } catch {
    // Spec: storage can be off (private mode, a blocked site); the choice then lasts until the next load.
  }
  for (const listener of listeners) listener()
}

function subscribeToPackageManager(listener: () => void) {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => event.key === storageKey && listener()
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", onStorage)
  }
}

const packageManagerOf = (name: PackageManagerName) =>
  packageManagers.find((manager) => manager.name === name) ?? packageManagers[0]

const shadcnAdd = (name: PackageManagerName, items: string) =>
  `${packageManagerOf(name).dlx} shadcn@latest add ${items}`

// Spec: items name their dependencies as @eskais/…, so a project needs the namespace before its first add; shadcn skips
// a registry that is already configured, so the step is safe to repeat.
const shadcnRegistryAdd = (name: PackageManagerName) =>
  `${packageManagerOf(name).dlx} shadcn@latest registry add "@eskais=${registryUrl}"`

const shadcnAddWithRegistry = (name: PackageManagerName, items: string) =>
  `${shadcnRegistryAdd(name)}\n${shadcnAdd(name, items)}`

export {
  defaultPackageManager,
  isPackageManagerName,
  packageManagerOf,
  packageManagers,
  readPackageManager,
  savePackageManager,
  shadcnAdd,
  shadcnAddWithRegistry,
  shadcnRegistryAdd,
  subscribeToPackageManager,
}
export type { PackageManager, PackageManagerName }
