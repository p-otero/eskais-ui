"use client"

import type { NumberInputController } from "@ui-sdk/react/number-input"
import { useEffectEvent, useLayoutEffect } from "react"

import { isRecord } from "@/lib/narrow"

type NumberInputApi = { setValue: NumberInputController["setValue"] }

function isNumberInputApi(value: unknown): value is NumberInputApi {
  return isRecord(value) && typeof value.setValue === "function"
}

/**
 * Makes a number input's `setValue`, which agents and its controller call, set the number as given. `typeNumber` puts
 * it in the input as typed text and says whether the value changed; `undefined` without an input to type in.
 */
function useExactSetValue(
  controller: NumberInputController,
  exact: boolean,
  typeNumber: (value: number) => boolean | undefined,
) {
  const typeNow = useEffectEvent(typeNumber)
  useLayoutEffect(() => {
    if (!exact) return undefined
    // Workaround: UI SDK (0.1.0-beta.25) snaps inside `setValue`, before any callback hears the number, and has no
    // option against it. A controller runs each call on the input's own api, so `valueOf` gives that api.
    const api: unknown = controller.valueOf()
    if (!isNumberInputApi(api)) return undefined
    const snapping = api.setValue
    api.setValue = (value, options) => (value === null ? undefined : typeNow(value)) ?? snapping(value, options)
    return () => {
      api.setValue = snapping
    }
  }, [controller, exact])
}

export { useExactSetValue }
