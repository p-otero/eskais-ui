import { CodeTabs, type CodeTabsProps } from "@/components/ui/code-tabs"

import { usePackageManager } from "../hooks/use-package-manager"
import { isPackageManagerName, packageManagers, savePackageManager, type PackageManager } from "../package-manager"

type InstallTabsProps = Omit<CodeTabsProps, "files" | "aria-label" | "value" | "defaultValue" | "onValueChange"> & {
  /** The command, or the lines of commands, for one package manager. */
  command: (manager: PackageManager) => string
  "aria-label"?: string
}

/** Install commands for npm, pnpm and Bun; the tab the reader picks is the one every install command opens on. */
function InstallTabs({ command, "aria-label": label = "Package manager", ...props }: InstallTabsProps) {
  const current = usePackageManager()
  return (
    <CodeTabs
      aria-label={label}
      value={current}
      onValueChange={(next) => isPackageManagerName(next) && savePackageManager(next)}
      files={packageManagers.map((manager) => ({ title: manager.name, code: command(manager), language: "bash" }))}
      {...props}
    />
  )
}

export { InstallTabs }
