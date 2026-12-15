"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"

import { shallowEqual, type Controller } from "../../controller/controller.ts"
import { isFunction } from "../../core/guards.ts"
import { useOptionalDataLayer } from "../data-layer.tsx"

export type ControllerFactory<State, Actions extends Record<string, unknown>> = (options: {
  autoStart: false
}) => Controller<State, Actions>

export type ControllerHookState<State, Actions extends Record<string, unknown>> = {
  state: State
  actions: Actions
  controller: Controller<State, Actions>
}

/**
 * Binds a `Controller` (or a lazy factory called once with `{ autoStart: false }`) to React via
 * `useSyncExternalStore`: safe for SSR (zero subscriptions on the server) and StrictMode (deactivates cleanly between
 * simulated unmounts).
 */
export function useController<State, Actions extends Record<string, unknown> = Record<string, never>>(
  source: Controller<State, Actions> | ControllerFactory<State, Actions>,
): ControllerHookState<State, Actions> {
  const layer = useOptionalDataLayer()
  const [created] = useState<Controller<State, Actions>>(() =>
    isFunction(source) ? source({ autoStart: false }) : source,
  )
  const controller = isFunction(source) ? created : source
  const scope = layer?.scope
  useEffect(() => scope?.register(controller), [scope, controller])
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getServerState)
  return { state, actions: controller.actions, controller }
}

type SelectedCache<Selected> = { has: false } | { has: true; value: Selected }

/**
 * Reads a derived slice of a `Controller`'s state and only re-renders when the selected value changes according to
 * `equal` (defaults to `shallowEqual`).
 */
export function useControllerSelector<State, Selected, Actions extends Record<string, unknown> = Record<string, never>>(
  controller: Controller<State, Actions>,
  select: (state: State) => Selected,
  equal: (a: Selected, b: Selected) => boolean = shallowEqual,
): Selected {
  const cache = useRef<SelectedCache<Selected>>({ has: false })
  const read = useCallback(
    (source: () => State): Selected => {
      const next = select(source())
      if (cache.current.has && equal(cache.current.value, next)) return cache.current.value
      cache.current = { has: true, value: next }
      return next
    },
    [select, equal],
  )
  const getSnapshot = useCallback(() => read(controller.getState), [controller, read])
  const getServerSnapshot = useCallback(() => read(controller.getServerState), [controller, read])
  return useSyncExternalStore(controller.subscribe, getSnapshot, getServerSnapshot)
}
