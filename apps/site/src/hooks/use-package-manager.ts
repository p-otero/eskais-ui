import { useSyncExternalStore } from "react"

import {
  defaultPackageManager,
  readPackageManager,
  subscribeToPackageManager,
  type PackageManagerName,
} from "../package-manager"

/** The package manager the reader chose, kept across pages; npm on the server and while the page hydrates. */
function usePackageManager(): PackageManagerName {
  return useSyncExternalStore(subscribeToPackageManager, readPackageManager, () => defaultPackageManager)
}

export { usePackageManager }
