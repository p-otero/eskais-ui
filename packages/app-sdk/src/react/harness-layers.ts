import type { QueryClient } from "@tanstack/query-core"

import type { ControllerScope } from "../controller/controller.ts"
import type { DialogQueue } from "../dialogs/dialogs.ts"

/** What `<AppTestHarness>` resets and waits for in one `DataLayer`. */
export type HarnessLayer = {
  readonly scope: ControllerScope
  readonly client: QueryClient
  readonly dialogs: DialogQueue
}

/** Every `DataLayer` mounted in the page, wherever it sits: the harness observes them all. */
export const mountedLayers = new Set<HarnessLayer>()
