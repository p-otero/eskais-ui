"use client"

import type { QueryClient } from "@tanstack/query-core"
import { useEffect } from "react"

import type { ControllerScope } from "../../controller/controller.ts"
import type { DialogQueue } from "../../dialogs/dialogs.ts"
import { mountedLayers } from "../harness-layers.ts"

/** Lists a mounted `DataLayer` for `<AppTestHarness>`, so it resets and waits for it wherever the two sit. */
export function useHarnessLayer(scope: ControllerScope, client: QueryClient, dialogs: DialogQueue): void {
  useEffect(() => {
    const layer = { scope, client, dialogs }
    mountedLayers.add(layer)
    return () => {
      mountedLayers.delete(layer)
    }
  }, [scope, client, dialogs])
}
