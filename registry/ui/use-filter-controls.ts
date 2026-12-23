"use client"

import { useEffect, useEffectEvent } from "react"

import type { FilterSchema } from "@/lib/filter-schema"
import { whenIdle } from "@/lib/lazy-module"

/** Loads the controls of a schema's filters once the page is idle, so an editor a person opens is ready. */
function useFilterControls(load: (schema: FilterSchema) => void, schema: FilterSchema) {
  const loadOf = useEffectEvent(load)
  useEffect(() => {
    whenIdle(() => {
      loadOf(schema)
    })
  }, [schema])
}

/** Runs `load` once the page is idle, for a part the app declared that a person opens later. */
function useLoadWhenIdle(load: () => void) {
  const loadNow = useEffectEvent(load)
  useEffect(() => {
    whenIdle(() => {
      loadNow()
    })
  }, [])
}

export { useFilterControls, useLoadWhenIdle }
